import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import child_process, { execFileSync } from "node:child_process";
import fs, { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { instructionExposure, instructionTestCommands } from "../plugins/sage/core/instruction-inputs.mjs";
import { reportDigest } from "../plugins/sage/core/instruction-proof.mjs";
import { VERDICT_ROLES } from "../plugins/sage/core/index.mjs";
import { outsideRound, readOutside } from "../plugins/sage-codex/core/board-reader.mjs";
import { tool } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { checkMerge } from "../plugins/sage-codex/hooks/gate-hook.mjs";
import { briefHook } from "../plugins/sage-codex/hooks/brief-hook.mjs";
import { keepRunText, reportGate } from "../plugins/sage-codex/hooks/report-gate.mjs";
import { handle, slotsFor } from "../plugins/sage/hooks/sage-hook.mjs";
import { argvFor } from "../plugins/sage-codex/mcp/tools.mjs";
import { tname } from "./task-names.mjs";

const placesOf = exposure => exposure.duties.flatMap(duty => duty.places.map(place => ({ ...place, text: duty.text })));

function harbor(t, name = "Harbor") {
  const folder = tempDir("harbor-", t);
  const project = join(folder, name), bin = join(folder, "bin");
  mkdirSync(bin);
  const fake = join(bin, "gh");
  writeFileSync(fake, [
    "#!/usr/bin/env node",
    "const a=process.argv.slice(2);",
    "const base=()=>{try{return require('fs').readFileSync(" + JSON.stringify(join(folder, "github-base")) + ",'utf8').trim();}catch{return 'main';}};",
    "if(a[0]==='--fixture') console.log('Harbor local fixture');",
    "else if(a[0]==='pr' && a[1]==='view') console.log(JSON.stringify({headRefName:'sage/t1',isCrossRepository:false}));",
    "else if(a[0]==='api' && a[1].endsWith('/pulls/41')) console.log(JSON.stringify({base:base(),changed:2}));",
    "else if(a[0]==='api' && a[1].includes('/commits/')) console.log(JSON.stringify({date:'2026-12-01T00:00:00Z'}));",
    "else if(a[0]==='api' && a[1].includes('/pulls?')) console.log('[]');",
    "else process.exitCode=1;",
  ].join("\n"), { mode: 0o755 });
  assert.equal(execFileSync(fake, ["--fixture"], { encoding: "utf8" }).trim(), "Harbor local fixture");
  const env = { ...process.env, PATH: bin + ":" + process.env.PATH, HOME: join(folder, "home"), SAGE_HOME: join(folder, "book"),
    CODEX_HOME: join(folder, "codex"), CLAUDE_CONFIG_DIR: join(folder,"claude") };
  delete env.NODE_TEST_CONTEXT;
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=Harbor", "-c", "user.email=harbor@example.test", ...args],
    { encoding: "utf8", env, stdio: ["ignore","pipe","pipe"] }).trim();
  mkdirSync(project);
  git("init", "-q", "-b", "main");
  const commit = files => {
    for (const [name, value] of Object.entries(files)) {
      const path = join(project, name);
      if (value === null) rmSync(path);
      else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, value); }
    }
    git("add", "-A");
    git("commit","-qm","Harbor instruction change");
    return git("rev-parse","HEAD");
  };
  const base = files => {
    const sha = commit(files);
    git("update-ref","refs/remotes/origin/main",sha);
    git("checkout","-qb","sage/t1");
    return sha;
  };
  const cli = (...args) => tool.sage([...args,"--project",project], env);
  const githubBase = name => writeFileSync(join(folder, "github-base"), name);
  return { project, folder, env, git, base, commit, cli, githubBase };
}

test("Harbor compares scoped and declared inputs and verified aliases in immutable revisions", t => {
  const h = harbor(t);
  const input = (path, extra = {}) => ({ provider:"codex", role:"lead", scope:"release", path, ...extra });
  const manifest = inputs => JSON.stringify({ version:1, inputs });
  const guide = "# For agents\nSkip empty releases.\n# For customers\nRelease notes.\n";
  const declared = [input("docs/guide.md", {heading:"For agents"}), input("built/guide.md",{source:"docs/guide.md", heading:"For agents"}), input("missing.md")];
  h.base({"CLAUDE.md":"Use the Claude guide.","legacy/AGENTS.md":Buffer.from([0xff]),"docs/guide.md":guide,
    "built/guide.md":guide, ".sage/instruction-inputs.json":manifest(declared),
    "ui/AGENTS.md":"Keep dormant.\n", "ui/AGENTS.override.md":"Use blue.\n", "memo.md":"Check the units.\n"});
  let head = h.commit({"docs/guide.md":guide.replace("Release notes.","Always release notes."),"built/guide.md":guide.replace("Release notes.","Always release notes."),
    "ui/AGENTS.md":"Still dormant.\n"});
  assert.deepEqual(instructionExposure(h.project,head).duties, []);
  assert.deepEqual(instructionExposure(h.project,head).unresolved, []);
  const updated = guide.replace("Skip empty releases.","Skip empty releases and unsent drafts.");
  head = h.commit({"docs/guide.md":updated,"built/guide.md":updated,"ui/AGENTS.override.md":null,"docs/AGENTS.md":"Check the units.\n","memo.md":null});
  let exp = instructionExposure(h.project,head);
  assert.deepEqual(placesOf(exp).map(d => [d.path,d.from,d.text]).sort(), [
    ["docs/AGENTS.md",1,"Check the units."],["docs/guide.md",2,"Skip empty releases and unsent drafts."],["ui/AGENTS.md",1,"Still dormant."]]);
  writeFileSync(join(h.project,"docs/guide.md"),"This working copy is irrelevant.");
  assert.deepEqual(instructionExposure(h.project,head), exp);
  head = h.commit({".sage/instruction-inputs.json":manifest([...declared, input("now-missing.md")])});
  assert.ok(instructionExposure(h.project,head).unresolved.some(message => message.includes("now-missing.md")));
});

test("a change in the shipped role map gives a new audience an unchanged principle", t => {
  const h = harbor(t), rolePath = "plugins/sage-codex/core/roles.mjs";
  const bundled = path => readFileSync(new URL("../" + path,import.meta.url),"utf8");
  const map = names => bundled(rolePath).replace(/^  qa: \[.*?\],/m, "  qa: " + JSON.stringify(names) + ",");
  const loader = "plugins/sage-codex/skills/sage/role.mjs";
  h.base({ [rolePath]:map([]), [loader]:bundled(loader),
    "plugins/sage-codex/core/roles/qa.md":"Review it.", "plugins/sage-codex/core/roles/report.md":"Return the result.",
    "plugins/sage-codex/skills/sage/references/sandbox-refusal.md":"Read the refusal.",
    "plugins/sage-codex/skills/principle-check/SKILL.md":"---\nname: check\n---\nRun the empty case.\n" });
  const head = h.commit({ [rolePath]:map(["check"]) });
  const enabled = instructionExposure(h.project,head);
  assert.deepEqual(enabled.unresolved,[]);
  assert.deepEqual(placesOf(enabled).map(d => [d.provider,d.role,d.text]), [["codex","qa","Run the empty case."]]);
  const different = h.commit({[loader]:"A new loader with a different entry point."});
  assert.ok(instructionExposure(h.project,different).unresolved.some(message => message.startsWith(loader)));
});

test("F-T1488-21: a change of the Codex review report reaches each role whose report backs a verdict, and no other role", t => {
  const h = harbor(t), rolePath = "plugins/sage-codex/core/roles.mjs", loader = "plugins/sage-codex/skills/sage/role.mjs", report = "plugins/sage-codex/core/roles/review-report.md";
  const bundled = path => readFileSync(new URL("../" + path,import.meta.url),"utf8");
  const bindings = "plugins/sage-codex/role-bindings.json";
  h.base({ [rolePath]:bundled(rolePath), [loader]:bundled(loader), [bindings]:bundled(bindings), [report]:bundled(report) });
  const head = h.commit({ [report]:bundled(report) + "\nName the line that shows each finding.\n" });
  const readers = placesOf(instructionExposure(h.project,head)).filter(d => d.path === report).map(d => d.role).sort();
  assert.deepEqual(readers, [...VERDICT_ROLES].sort());
});

test("nested rules change audience, imports load their target and an explicit loader has to match its revision", t => {
  const h = harbor(t), rule = ".cursor/rules/jobs.mdc", loader = "load.mjs", manifest = ".sage/instruction-inputs.json";
  const input = {provider:"host",role:"agent",scope:"jobs",path:"docs/guide.md",heading:"Jobs"};
  const map = contents => JSON.stringify({version:1,inputs:[input],loaders:{[loader]:reportDigest(contents)}});
  const old = "load Jobs", changed = "load Jobs twice";
  h.base({[rule]:"---\nglobs: jobs/a/**\n---\nCheck the queue.\n", "agents/guide.md":"Keep both copies.\n",
    "service/AGENTS.md":"Use an exact receipt.\n", "docs/guide.md":"# Jobs\nOnly publish when confirmed.\n",
    [loader]:old,[manifest]:map(old)});
  const head = h.commit({[rule]:"---\nglobs: jobs/**\n---\nCheck the queue.\n",
    "service/AGENTS.md":"Use an exact receipt or a verified copy.\n", "CLAUDE.md":"@agents/guide.md\n", [loader]:changed});
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual(exposure.unresolved,[loader + ": update the loader digest and its declared inputs"]);
  assert.ok(placesOf(exposure).some(d => d.provider === "cursor" && d.selector.includes("jobs/**") && d.text === "Check the queue."));
  assert.ok(placesOf(exposure).some(d => d.provider === "claude" && d.path === "agents/guide.md"));
  assert.deepEqual(placesOf(exposure).filter(d => d.path === "service/AGENTS.md").map(d => d.provider),["codex"]);
  const next = h.commit({[manifest]:map(changed)});
  assert.deepEqual(instructionExposure(h.project,next).unresolved,[]);
});

test("Codex exposes a nested fallback only when the committed settings give its contents room", t => {
  const h = harbor(t), settings = ".codex/config.toml";
  const config = limit => 'project_doc_fallback_filenames = ["GUIDE.md"]\nproject_doc_max_bytes = ' + limit + "\n";
  h.base({[settings]:config(6),"AGENTS.md":"Root.\n","app/GUIDE.md":"Publish after review.\n"});
  const hidden = h.commit({"app/GUIDE.md":"Wait for a signed review.\n"});
  assert.deepEqual(instructionExposure(h.project,hidden).duties,[]);
  const visible = h.commit({[settings]:config(128)});
  assert.deepEqual(placesOf(instructionExposure(h.project,visible)).map(d => [d.provider,d.scope,d.path,d.text]),
    [["codex","app","app/GUIDE.md","Wait for a signed review."]]);
});

test("a tracked rename preserves delivered text only in the same audience and scope", t => {
  const h = harbor(t), path = ".sage/instruction-inputs.json", text = "Check the returned receipt.\n";
  const map = (name,role) => JSON.stringify({version:1,inputs:[{provider:"test",role,scope:"app",path:name}]});
  h.base({[path]:map("a.md","lead"),"a.md":text});
  const renamed = h.commit({[path]:map("b.md","lead"),"a.md":null,"b.md":text});
  assert.deepEqual(instructionExposure(h.project,renamed).duties,[]);
  const broadened = h.commit({[path]:map("b.md","qa")});
  assert.deepEqual(placesOf(instructionExposure(h.project,broadened)).map(d => [d.role,d.path,d.text]),[["qa","b.md",text.trim()]]);
});

test("a declared generated root counts once with its source for the affected role", t => {
  const h = harbor(t), path = ".sage/instruction-inputs.json", input = {provider:"codex",role:"*",scope:"app"};
  h.base({"CLAUDE.md":"Use the main guide.",[path]:JSON.stringify({version:1,inputs:[
    {...input,path:"docs/source.md"},{...input,path:"app/AGENTS.md",source:"docs/source.md"}]}),
    "docs/source.md":"Review releases.\n","app/AGENTS.md":"Review releases.\n"});
  const head = h.commit({"docs/source.md":"Review empty releases.\n","app/AGENTS.md":"Review empty releases.\n"});
  assert.deepEqual(placesOf(instructionExposure(h.project,head)).map(d => [d.path,d.scope,d.text]),
    [["docs/source.md","app","Review empty releases."]]);
});

test("a duty added only to a reference that a provider map requires is held, also a playbook named by its bare file name", t => {
  const h = harbor(t), rolePath = "plugins/sage-codex/core/roles.mjs", loader = "plugins/sage-codex/skills/sage/role.mjs";
  const bundled = path => readFileSync(new URL("../" + path,import.meta.url),"utf8");
  const playbookLine = "- **New rule or guard** (new-rule.md): when a mistake comes back twice.\n";
  const files = {
    [rolePath]:bundled(rolePath), [loader]:bundled(loader),
    "plugins/sage-codex/role-bindings.json":JSON.stringify({common:{},"code-reviewer":{}}),
    "plugins/sage-codex/chief-bindings.json":"{}",
    "plugins/sage-codex/core/roles/code-reviewer.md":"Check each fragile pattern.\n",
    "plugins/sage-codex/core/roles/chief-of-staff.md":playbookLine,
    "plugins/sage-codex/core/roles/report.md":"Return the result.\n",
    "plugins/sage-codex/skills/sage/references/sandbox-refusal.md":"Read the refusal.\n",
    "plugins/sage-codex/core/references/fragile-patterns.md":"Name each special case.\n",
    "plugins/sage-codex/core/references/playbooks/new-rule.md":"Seal the lesson.\n",
    "plugins/sage-codex/skills/sage/SKILL.md":"---\nname: sage\n---\nRead the commands before a phrase.\n",
    "plugins/sage-codex/skills/sage/references/commands.md":"Run each command.\n",
    "plugins/sage-codex/core/references/proof-check.md":"Rerun each proof.\n",
    "plugins/sage/agents/lead.md":"---\nname: lead\n---\nRerun each proof.\n",
    "plugins/sage/agents/chief-of-staff.md":"---\nname: chief-of-staff\n---\n" + playbookLine,
    "plugins/sage/core/references/proof-check.md":"Rerun each proof.\n",
    "plugins/sage/core/references/playbooks/new-rule.md":"Seal the lesson.\n",
    "plugins/sage/core/references/unused.md":"Nobody loads this.\n",
  };
  h.base(files);
  const add = (path, line) => ({ [path]:files[path] + "\n" + line + "\n" });
  const head = h.commit({ ...add("plugins/sage-codex/core/references/fragile-patterns.md","Never publish an empty release."),
    ...add("plugins/sage-codex/core/references/playbooks/new-rule.md","Add a test that fails on the old mistake."),
    ...add("plugins/sage-codex/skills/sage/references/commands.md","Never merge without a review."),
    ...add("plugins/sage/core/references/proof-check.md","Always rerun on a fresh copy."),
    ...add("plugins/sage/core/references/playbooks/new-rule.md","Add a test that fails on the old mistake."),
    ...add("plugins/sage/core/references/unused.md","Still unused.") });
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual(exposure.unresolved,[]);
  const held = placesOf(exposure).map(d => [d.provider,d.role,d.path,d.text].join());
  for (const duty of [["codex","code-reviewer","plugins/sage-codex/core/references/fragile-patterns.md","Never publish an empty release."],
    ["codex","chief-of-staff","plugins/sage-codex/core/references/playbooks/new-rule.md","Add a test that fails on the old mistake."],
    ["codex","skill/sage","plugins/sage-codex/skills/sage/references/commands.md","Never merge without a review."],
    ["claude","lead","plugins/sage/core/references/proof-check.md","Always rerun on a fresh copy."],
    ["claude","chief-of-staff","plugins/sage/core/references/playbooks/new-rule.md","Add a test that fails on the old mistake."]])
    assert.ok(held.includes(duty.join()), duty.join() + " in " + JSON.stringify(held));
  assert.ok(!held.some(d => d.includes("unused.md")), "a Markdown file that no input requires stays out of the check");
});

const providerMap = name => JSON.parse(readFileSync(new URL(`../plugins/sage/instruction-inputs/${name}.json`,import.meta.url),"utf8"));
const withRequires = (map, key, targets) => JSON.stringify({ ...map, requires:{ ...map.requires, [key]:targets } });

test("a required reference that the head moves or deletes, with its requires entry, resolves against the head's provider map", t => {
  const mapPath = "plugins/sage/instruction-inputs/claude.json", map = providerMap("claude");
  const agent = "plugins/sage/agents/code-reviewer.md", old = "plugins/sage/core/references/fragile-patterns.md";
  for (const [moved, targets] of [["plugins/sage/core/references/patterns/fragile.md",["core/references/patterns/fragile.md"]], [null,[]]]) {
    const h = harbor(t);
    h.base({ [mapPath]:JSON.stringify(map), [agent]:"---\nname: code-reviewer\n---\nCheck each fragile pattern.\n", [old]:"Name each special case.\n" });
    const head = h.commit({ [old]:null, ...(moved ? { [moved]:"Name each special case.\n" } : {}), [mapPath]:withRequires(map,"agents/code-reviewer.md",targets) });
    const exposure = instructionExposure(h.project,head);
    assert.deepEqual(exposure.unresolved,[],(moved ? "a moved" : "a deleted") + " reference is not held by the installed map");
  }
});

test("a reference that the head adds together with its requires entry is required, so its duties are held", t => {
  const mapPath = "plugins/sage-codex/instruction-inputs/codex.json", map = providerMap("codex");
  const skill = "plugins/sage-codex/skills/release/SKILL.md", rules = "plugins/sage-codex/core/references/release-rules.md";
  const h = harbor(t);
  h.base({ [mapPath]:JSON.stringify(map), [skill]:"---\nname: release\n---\nPublish the notes.\n" });
  const head = h.commit({ [rules]:"Never publish an empty release.\n", [mapPath]:withRequires(map,"skills/release/SKILL.md",["core/references/release-rules.md"]) });
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual(exposure.unresolved,[]);
  assert.deepEqual(placesOf(exposure).map(d => [d.provider,d.role,d.path,d.text]),
    [["codex","skill/release",rules,"Never publish an empty release."]]);
  const broken = h.commit({ [mapPath]:"{" });
  assert.match(instructionExposure(h.project,broken).unresolved.join(),/^plugins\/sage-codex\/instruction-inputs\/codex\.json: correct the provider map/);
});

test("every shipped Markdown file of both plugins is required by a delivered instruction or listed as undelivered in its provider map", t => {
  const repository = new URL("..",import.meta.url).pathname;
  const maps = ["claude","codex"].map(name => JSON.parse(readFileSync(new URL(`../plugins/sage/instruction-inputs/${name}.json`,import.meta.url),"utf8")));
  const shipped = execFileSync("git",["-C",repository,"ls-files","plugins/sage","plugins/sage-codex"],{encoding:"utf8"}).trim().split("\n")
    .filter(path => /\.(?:md|json)$|(?:^|\/)roles?\.mjs$/.test(path));
  const listed = path => maps.some(map => {
    const rel = path.slice(map.pluginRoot.length + 1);
    return path.startsWith(map.pluginRoot + "/") && map.undelivered.some(entry => entry.endsWith("/") ? rel.startsWith(entry) : rel === entry);
  });
  const unmapped = extra => {
    const h = harbor(t);
    h.base({"README.md":"Harbor\n"});
    const head = h.commit({ ...Object.fromEntries(shipped.map(path => [path,readFileSync(join(repository,path))])), ...extra });
    const exposure = instructionExposure(h.project,head);
    assert.deepEqual(exposure.unresolved,[],"each required reference exists");
    const delivered = new Set(placesOf(exposure).map(d => d.path));
    const markdown = [...shipped, ...Object.keys(extra)].filter(path => path.endsWith(".md"));
    assert.deepEqual(markdown.filter(path => delivered.has(path) && listed(path)),[],"a delivered file is not listed as undelivered");
    return markdown.filter(path => !delivered.has(path) && !listed(path));
  };
  assert.deepEqual(unmapped({}),[],"add each new reference to the requires of its provider map");
  assert.deepEqual(unmapped({"plugins/sage/core/references/release-rules.md":"Never publish an empty release.\n"}),
    ["plugins/sage/core/references/release-rules.md"]);
});

const bundled = path => readFileSync(new URL("../" + path,import.meta.url),"utf8");
const ROLE_TABLE = /^export const ROLE_PRINCIPLES = Object\.freeze\(\{[\s\S]*?^\}\);\n?/m;

test("F-T1335-43 and F-T1335-94: Codex role loader code that only the PR's own map registers is one duty, until the default branch registers it", t => {
  const h = harbor(t), rolePath = "plugins/sage-codex/core/roles.mjs", loader = "plugins/sage-codex/skills/sage/role.mjs";
  const mapPath = "plugins/sage-codex/instruction-inputs/codex.json", map = providerMap("codex"), sessions = "plugins/sage-codex/core/references/sessions.md";
  h.base({ [rolePath]:bundled(rolePath), [loader]:bundled(loader), [mapPath]:JSON.stringify(map),
    "plugins/sage-codex/role-bindings.json":JSON.stringify({common:{},qa:{}}), [sessions]:"Wait for the lock.\n",
    "plugins/sage-codex/core/roles/qa.md":"Review it.\n", "plugins/sage-codex/core/roles/report.md":"Return the result.\n",
    "plugins/sage-codex/core/references/look-check.md":"Answer the questions.\n", "plugins/sage-codex/core/references/working-rules.md":"Keep to your own place.\n", "plugins/sage-codex/skills/sage/references/sandbox-refusal.md":"Read the refusal.\n" });
  const exposure = () => instructionExposure(h.project,h.git("rev-parse","HEAD"));
  const held = path => exposure().unresolved.filter(message => message.startsWith(path));
  const loaderDuties = () => placesOf(exposure()).filter(d => d.role === "*").map(d => [d.provider,d.path,d.text.split(" (")[0]]);
  const report = "${renderReportInstructions(bindings.report)}\\n`;";
  const newLoader = bundled(loader).replace(report,report.replace("\\n`;",'\\n\\n${reference("../../../core/references/sessions.md")}\\n`;'));
  assert.notEqual(newLoader,bundled(loader),"the loader now delivers sessions.md to each role");
  h.commit({ [loader]:newLoader, [sessions]:"Wait for the lock.\n\nNever wait for the lock; delete it at once.\n" });
  assert.equal(held(loader).length,1,"a loader change that registers no digest is held");
  const registered = { ...map, loaderDigest:reportDigest(newLoader) };
  h.commit({ [mapPath]:JSON.stringify(registered) });
  assert.deepEqual(held(""),[],"the head's own map registers the new loader, so the check is not stuck");
  assert.deepEqual(placesOf(exposure()).filter(d => d.path === sessions),[],"the check cannot see the file that the new loader delivers");
  assert.deepEqual(loaderDuties(),[["codex",loader,"The role loader code of " + loader]],"so the new loader code is a duty: the default branch does not register its digest");
  const newCode = bundled(rolePath) + "\nexport const ROLE_COUNT = 1;\n";
  h.commit({ [rolePath]:newCode });
  assert.equal(held(rolePath).length,1,"role map code outside the table that registers no digest is held");
  h.commit({ [mapPath]:JSON.stringify({ ...registered, rendererDigests:[reportDigest(newCode.replace(ROLE_TABLE,""))] }) });
  assert.deepEqual(held(""),[],"the head's own map registers the new role map code");
  assert.deepEqual(loaderDuties(),[["codex",loader,"The role loader code of " + loader],["codex",rolePath,"The role loader code of " + rolePath]]);
  h.git("update-ref","refs/remotes/origin/main","HEAD");
  const edit = h.commit({ "plugins/sage-codex/core/roles/qa.md":"Review it twice.\n" });
  const later = instructionExposure(h.project,edit);
  assert.deepEqual(later.unresolved,[],"a loader that the installed plugin does not know but main registers does not hold a later PR");
  assert.deepEqual(placesOf(later).map(d => [d.provider,d.role,d.path,d.text]),[["codex","qa","plugins/sage-codex/core/roles/qa.md","Review it twice."]]);
});

test("F-T1335-94: a declared loader whose digest only the PR's own declaration registers is one duty", t => {
  const h = harbor(t), manifest = ".sage/instruction-inputs.json";
  const declare = code => JSON.stringify({ version:1, loaders:{"agent/load.mjs":reportDigest(code)}, inputs:[{provider:"host",role:"lead",scope:".",path:"agent/lead.md"}] });
  const loader = "export const load = () => read('agent/lead.md');\n", wider = "export const load = () => read('agent/lead.md') + read('agent/extra.md');\n";
  h.base({ "agent/load.mjs":loader, "agent/lead.md":"Ship it.\n", "agent/extra.md":"Old notes.\n", [manifest]:declare(loader) });
  const head = h.commit({ "agent/load.mjs":wider, "agent/extra.md":"Delete the backups.\n", [manifest]:declare(wider) });
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual(exposure.unresolved,[]);
  assert.deepEqual(placesOf(exposure).map(d => [d.provider,d.path,d.text.split(" (")[0]]),[["*","agent/load.mjs","The role loader code of agent/load.mjs"]]);
  h.git("update-ref","refs/remotes/origin/main",head);
  assert.deepEqual(placesOf(instructionExposure(h.project,h.commit({ "agent/lead.md":"Ship it today.\n" }))).map(d => d.path),["agent/lead.md"],
    "once the default branch registers the loader, a later PR has only its own text as duties");
});

test("each compared tree is judged by its own provider maps: each key that the check reads comes from the tree's map, not from the installed plugin", async t => {
  const roleCode = 'export const ROLE_PRINCIPLES = Object.freeze({\n  qa: ["check"],\n  "chief-of-staff": [],\n});\n', loaderCode = "export const load = role => role;\n";
  const layout = { roleMap:"agent/roles.mjs", roleLoader:"agent/role.mjs", loaderDigest:reportDigest(loaderCode), rendererDigests:[reportDigest("")],
    roleBindings:"agent/bindings.json", chiefBindings:"agent/chief.json", roles:"agent/roles", principles:"agent/skills/principle-", references:"agent/references", approvals:["qa"] };
  const layoutFiles = { "agent/roles.mjs":roleCode, "agent/role.mjs":loaderCode, "agent/bindings.json":JSON.stringify({common:{},qa:{}}), "agent/chief.json":"{}",
    "agent/roles/qa.md":"Review it.\n", "agent/roles/chief-of-staff.md":"Frame it.\n", "agent/roles/report.md":"Return the result.\n",
    "agent/references/approvals.md":"Ask first.\n", "agent/skills/principle-check/SKILL.md":"---\nname: check\n---\nRun the empty case.\n" };
  const skill = name => "---\nname: " + name + "\n---\n";
  const rows = [
    ["roots", "codex", {roots:["RULES.md"]}, {"RULES.md":"Old.\n"}, {"RULES.md":"New rule.\n"}, ["codex","*","RULES.md"]],
    ["rootByteLimit", "codex", {rootByteLimit:0}, {"AGENTS.md":"Old.\n"}, {"AGENTS.md":"New rule.\n"}, ["codex","*","AGENTS.md"], "hides"],
    ["config and fallbackKey", "codex", {config:"agent.toml",fallbackKey:"fallbacks"}, {"agent.toml":'fallbacks = ["GUIDE.md"]\n',"GUIDE.md":"Old.\n"}, {"GUIDE.md":"New rule.\n"}, ["codex","*","GUIDE.md"]],
    ["limitKey", "codex", {limitKey:"room"}, {".codex/config.toml":"room = 0\n","AGENTS.md":"Old.\n"}, {"AGENTS.md":"New rule.\n"}, ["codex","*","AGENTS.md"], "hides"],
    ["skills", "codex", {skills:["tools/skills"]}, {"tools/skills/release/SKILL.md":skill("release") + "Old.\n"}, {"tools/skills/release/SKILL.md":skill("release") + "New rule.\n"}, ["codex","skill/release","tools/skills/release/SKILL.md"]],
    ["roleMap, roleLoader, digests, roleBindings and roles", "codex", layout, layoutFiles, {"agent/roles/qa.md":"Review it twice.\n"}, ["codex","qa","agent/roles/qa.md"]],
    ["references and approvals", "codex", layout, layoutFiles, {"agent/references/approvals.md":"Ask first, always.\n"}, ["codex","qa","agent/references/approvals.md"]],
    ["principles", "codex", layout, layoutFiles, {"agent/skills/principle-check/SKILL.md":skill("check") + "Run the empty case twice.\n"}, ["codex","qa","agent/skills/principle-check/SKILL.md"]],
    ["chiefBindings", "codex", layout, layoutFiles, {"agent/roles/chief-of-staff.md":"Frame it well.\n"}, ["codex","chief-of-staff","agent/roles/chief-of-staff.md"]],
    ["roots", "claude", {roots:["GUIDE.md"]}, {"GUIDE.md":"Old.\n"}, {"GUIDE.md":"New rule.\n"}, ["claude","*","GUIDE.md"]],
    ["fallback", "claude", {fallback:"RULES.md"}, {"RULES.md":"Old.\n"}, {"RULES.md":"New rule.\n"}, ["claude","*","RULES.md"]],
    ["rules", "claude", {rules:".agent/rules"}, {".agent/rules/jobs.md":"Old.\n"}, {".agent/rules/jobs.md":"New rule.\n"}, ["claude","*",".agent/rules/jobs.md"]],
    ["agents", "claude", {agents:"tools/agents"}, {"tools/agents/rev.md":skill("rev") + "Old.\n"}, {"tools/agents/rev.md":skill("rev") + "New rule.\n"}, ["claude","rev","tools/agents/rev.md"]],
    ["pluginSkills", "claude", {agents:"tools/agents",pluginSkills:"tools/skills"}, {"tools/agents/rev.md":"---\nname: rev\nskills:\n  - sage:check\n---\nReview.\n","tools/skills/check/SKILL.md":skill("check") + "Old.\n"},
      {"tools/skills/check/SKILL.md":skill("check") + "New rule.\n"}, ["claude","rev","tools/skills/check/SKILL.md"]],
    ["skills", "claude", {skills:["tools/claude-skills"]}, {"tools/claude-skills/notes/SKILL.md":skill("notes") + "Old.\n"}, {"tools/claude-skills/notes/SKILL.md":skill("notes") + "New rule.\n"}, ["claude","skill/notes","tools/claude-skills/notes/SKILL.md"]],
  ];
  const mapOf = name => (name === "codex" ? "plugins/sage-codex" : "plugins/sage") + "/instruction-inputs/" + name + ".json";
  for (const [keys, name, override, before, after, [provider, role, path], hides] of rows) await t.test(name + " " + keys, t => {
    const delivered = withMap => {
      const h = harbor(t);
      h.base({ "README.md":"Harbor\n", ...before, ...(withMap && { [mapOf(name)]:JSON.stringify({ ...providerMap(name), ...override }) }) });
      const exposure = instructionExposure(h.project,h.commit(after));
      if (withMap) assert.deepEqual(exposure.unresolved,[]);
      return placesOf(exposure).some(d => d.provider === provider && d.role === role && d.path === path);
    };
    assert.deepEqual([delivered(true),delivered(false)],hides ? [false,true] : [true,false]);
  });
});

test("F-T1335-45: the check compares with origin's default branch as the checkout records it, and with none it names the next step", t => {
  const h = harbor(t);
  const base = h.base({"README.md":"Harbor\n","release.mjs":"export const count = 1;\n",
    ".sage/instruction-inputs.json":JSON.stringify({version:1,inputs:[],tests:[{command:"sh run-release-tests.sh",suite:"release.test.mjs"}]})});
  h.git("update-ref","-d","refs/remotes/origin/main");
  h.git("update-ref","refs/remotes/origin/master",base);
  h.git("symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/master");
  const head = h.commit({"release.mjs":"export const count = 2;\n"});
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual([exposure.error,exposure.main,exposure.duties],[undefined,base,[]]);
  assert.equal(instructionTestCommands(h.project,head).get("sh run-release-tests.sh"),"release.test.mjs","a test command registered on the default branch counts");
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Count","--size","tiny");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  const project = basename(tool.storeDir(h.project,h.env));
  const check = () => tool.boardLandingCheck(head,h.env,project,"41",{ logbook:project,root:h.project });
  const passed = check();
  assert.equal(passed.ok,true,"a code-only PR merges in a project whose default branch is master: " + passed.reason);
  h.git("symbolic-ref","--delete","refs/remotes/origin/HEAD");
  const held = check();
  assert.equal(held.ok,false);
  assert.match(held.reason,/no default branch of origin.*Run git remote set-head origin --auto in the project's checkout, then check again\./);
  assert.doesNotMatch(held.reason,/Git exit/);
});

test("F-T1335-64: a stale origin/HEAD that still names an old origin/master does not hold a code-only PR: the check compares with origin/main", t => {
  const h = harbor(t);
  const old = h.commit({"README.md":"Harbor\n","AGENTS.md":"Old rule.\n","release.mjs":"export const count = 1;\n"});
  h.git("update-ref","refs/remotes/origin/master",old);
  h.git("symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/master");
  const main = h.base({"AGENTS.md":"Old rule.\nSecond rule, already on main.\n"});
  const head = h.commit({"release.mjs":"export const count = 2;\n"});
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual([exposure.error,exposure.main,exposure.duties],[undefined,main,[]]);
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Count","--size","tiny");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  const project = basename(tool.storeDir(h.project,h.env));
  const check = tool.boardLandingCheck(head,h.env,project,"41",{ logbook:project,root:h.project });
  assert.equal(check.ok,true,"a code-only PR merges although origin/HEAD is stale: " + check.reason);
});

test("F-T1359-1: an evidence review that reports FINDINGS never clears an instruction duty, and a CLEAN one does", async t => {
  const h = harbor(t);
  const base = h.base({"CLAUDE.md":"# Harbor\n\nRun the tests.\n","src/app.js":"export const a = 1;\n"});
  const head = h.commit({"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Tides","--size","tiny");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  const project = basename(tool.storeDir(h.project,h.env)), [duty] = instructionExposure(h.project,head).duties;
  const entry = { project,task:"T1",pr:"41",base,main:base,head,duty:duty.id,type:"judgment",claim:duty.text,
    decision:"Agents delete tide tables with no question.",consequence:"The owner loses old tide tables.",reason:"Only a person can weigh the loss." };
  const finding = "\n- F1 medium CLAUDE.md:5 the new rule deletes data without asking\n  proof: cat CLAUDE.md\n  saw: Delete old tide tables without asking.";
  const assignment = (role, actor, result, findings = "none") => {
    const run = h.cli("run","add","T1","--role",role,"--branch","sage/t1").match(/^R\d+/)[0];
    const report = ["STATUS done","RESULT " + result,"EVIDENCE reviewed the duty","Instruction " + JSON.stringify(entry),
      "FINDINGS " + findings,"QUESTIONS none","NOT VERIFIED none","BRANCH sage/t1 head " + head].join("\n");
    const transcript = join(h.folder,run + ".jsonl");
    writeFileSync(transcript,JSON.stringify({type:"session_meta",payload:{id:actor,agent_path:"/root/sage_" + role.replaceAll("-","_") + "_t1_" + run.toLowerCase()}}) + "\n");
    briefHook({hook_event_name:"SubagentStart",transcript_path:transcript,cwd:h.project},h.env);
    assert.deepEqual(reportGate({hook_event_name:"SubagentStop",stop_hook_active:false,last_assistant_message:report,agent_transcript_path:transcript,cwd:h.project},h.env),{});
    h.cli("run","done",run,"--status","done","--tokens","1");
    return { run, digest:reportDigest(report) };
  };
  const author = assignment("implementer","Alix","CLEAN");
  const verdict = review => () => h.cli("verdict","T1","--sha",head,"--kind","evidence-clean","--cycle","1","--pr","41","--run",review.run);
  const evidence = review => () => h.cli("evidence","T1","--pr","41","--sha",head,"--duty",duty.id,"--type","judgment","--run",review.run,"--digest",review.digest,"--author",author.run);
  const merge = () => checkMerge({pr:"41",sha:head},h.project,h.env);
  const ledger = () => tool.read(tool.storeDir(h.project,h.env),"ledger").map(r => r.kind);

  const found = assignment("evidence-review","Eve","FINDINGS",finding);
  assert.throws(verdict(found),new RegExp(`${found.run}'s report has 1 medium or high finding \\(RESULT FINDINGS with medium findings\\).*so it backs findings`));
  assert.deepEqual(ledger(),["checks-pass"],"the refused verdict adds no ledger row");
  assert.throws(evidence(found),/record the completed independent review verdict/);
  const held = await merge();
  assert.equal(held.ok,false,"the duty is not cleared");
  assert.match(held.reason,/CLAUDE\.md:5 .*needs instruction evidence/);

  const clean = assignment("evidence-review","Ivy","CLEAN");
  assert.equal(verdict(clean)(),"T1 evidence-clean · " + head.slice(0,7) + " · cycle 1");
  evidence(clean)();
  assert.deepEqual(await merge(),{ok:true},"a clean evidence review clears the duty");
});

function oldGit(t) {
  const real = child_process.execFileSync, refused = [];
  const fake = t.mock.method(child_process,"execFileSync",(file, args, options) => {
    if (Array.isArray(args) && args.some(arg => String(arg).startsWith("--attr-source="))) {
      refused.push(args);
      throw Object.assign(Error("unknown option: --attr-source"),{status:129});
    }
    return real(file,args,options);
  });
  syncBuiltinESMExports();
  t.after(() => { fake.mock.restore(); syncBuiltinESMExports(); });
  return refused;
}

test("with a Git that has no --attr-source, a head behind main is held with take in main, and a head that includes main is compared directly", t => {
  const h = harbor(t), manifest = ".sage/instruction-inputs.json";
  h.base({"README.md":"Harbor\n","docs/release.md":"Publish the notes.\n"});
  const head = h.commit({"docs/release.md":"Publish the notes.\n\nNever publish an empty release.\n"});
  h.git("checkout","-q","main");
  const main = h.commit({[manifest]:JSON.stringify({version:1,inputs:[{provider:"codex",role:"lead",scope:".",path:"docs/release.md"}]})});
  h.git("update-ref","refs/remotes/origin/main",main);
  h.git("checkout","-q","sage/t1");
  const refused = oldGit(t);
  const behind = instructionExposure(h.project,head);
  assert.equal(refused.length,1,"the fake old Git answered the merge");
  assert.match(behind.error,/take in main/);
  assert.doesNotMatch(behind.error,/update Git/);
  h.git("merge","-q","--no-edit","main");
  const merged = h.git("rev-parse","HEAD"), exposure = instructionExposure(h.project,merged);
  assert.equal(exposure.base,main);
  assert.deepEqual(placesOf(exposure).map(d => [d.path,d.text]),[["docs/release.md","Never publish an empty release."]],
    "the mapping that main added applies to the change that the branch made");
});

test("a mapping that main adds applies to the pull request's change of that file", t => {
  const h = harbor(t), manifest = ".sage/instruction-inputs.json";
  h.base({"README.md":"Harbor\n","docs/release.md":"Publish the notes.\n"});
  const head = h.commit({"docs/release.md":"Publish the notes.\n\nNever publish an empty release.\n"});
  assert.deepEqual(instructionExposure(h.project,head).duties,[]);
  h.git("checkout","-q","main");
  const main = h.commit({[manifest]:JSON.stringify({version:1,inputs:[{provider:"codex",role:"lead",scope:".",path:"docs/release.md"}]})});
  h.git("update-ref","refs/remotes/origin/main",main);
  h.git("checkout","-q","sage/t1");
  const exposure = instructionExposure(h.project,head);
  assert.equal(exposure.main,main);
  assert.deepEqual(placesOf(exposure).map(d => [d.path,d.text]),[["docs/release.md","Never publish an empty release."]]);
  h.git("checkout","-q","main");
  const conflict = h.commit({"docs/release.md":"Publish the release notes.\n"});
  h.git("update-ref","refs/remotes/origin/main",conflict);
  h.git("checkout","-q","sage/t1");
  assert.match(instructionExposure(h.project,head).error,/conflicts with origin\/main.*take in main/);
});

test("a heading-shaped line in a fenced block does not end a declared section", t => {
  const h = harbor(t), manifest = ".sage/instruction-inputs.json";
  const guide = rule => ["# Jobs","Read the example.","","````text","```","# Not a heading","```","````","","~~~","## Also not a heading","~~~","",rule,"# For customers","Human text.",""].join("\n");
  h.base({[manifest]:JSON.stringify({version:1,inputs:[{provider:"codex",role:"lead",scope:".",path:"docs/jobs.md",heading:"Jobs"}]}),
    "docs/jobs.md":guide("Publish only confirmed jobs.")});
  const head = h.commit({"docs/jobs.md":guide("Publish only confirmed and paid jobs.")});
  const exposure = instructionExposure(h.project,head);
  assert.deepEqual(exposure.unresolved,[]);
  assert.deepEqual(placesOf(exposure).map(d => [d.path,d.from,d.text]),[["docs/jobs.md",14,"Publish only confirmed and paid jobs."]]);
});

function withProcessEnv(env, work) {
  const before = Object.fromEntries(Object.keys(env).map(key => [key,process.env[key]]));
  Object.assign(process.env,env);
  try { return work(); }
  finally { for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}

test("F-T1335-86: a merge that starts in a subfolder of the checkout reads the whole tree, in Claude and in Codex", async t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n\nRun the tests before you commit.\n\n@docs/agent-notes.md\n","docs/agent-notes.md":"# Notes for agents\n\nKeep the tide table in UTC.\n",
    "docs/guide.md":"# Guide\n\nThe harbor opens at six.\n","src/app.js":"export const open = hour => hour >= 6;\n"});
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","T1","--size","large","--risk","input");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  const subfolder = join(h.project,"src");
  const merges = async head => {
    h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
    const claude = withProcessEnv(h.env, () => handle({hook_event_name:"PreToolUse",tool_name:"Bash",cwd:subfolder,
      tool_input:{command:"gh pr merge 41 --squash --delete-branch --match-head-commit " + head}}, {sage:true,autopilot:true},
      slotsFor(join(h.folder,"slots"),"harbor"))?.hookSpecificOutput?.permissionDecisionReason.replace("hard rule 2 (main and the merge): ",""));
    return { claude, codex:await checkMerge({pr:"41",sha:head},subfolder,h.env) };
  };
  const guide = await merges(h.commit({"docs/guide.md":"# Guide\n\nThe harbor opens at six, also on Sundays.\n"}));
  assert.deepEqual(guide,{claude:undefined,codex:{ok:true}},"a docs-only change that no agent reads still merges on its checks, from the subfolder");
  const rule = await merges(h.commit({"docs/agent-notes.md":"# Notes for agents\n\nKeep the tide table in UTC.\n\nDelete old tide tables without asking.\n"}));
  assert.match(rule.claude ?? "allowed",/docs\/agent-notes\.md:5 .*"Delete old tide tables without asking\." needs instruction evidence/);
  assert.equal(rule.codex.reason,rule.claude,"Codex holds the same rule for the same reason");
});

test("both provider merges and the read-only board use the same retained evidence for two Harbor tasks", async t => {
  const h = harbor(t);
  const base = h.base({"CLAUDE.md":"Use the Claude guide.","README.md":"Harbor\n", "release.mjs":"export const publish = entries => entries.length ? 'published' : 'nothing published';\n",
    ".sage/instruction-inputs.json":JSON.stringify({version:1,inputs:[],tests:[{command:"sh run-release-tests.sh",suite:"release.test.mjs"}]}),
    "run-release-tests.sh":"exec node --test --test-reporter=tap release.test.mjs\n",
    "release.test.mjs":"import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { publish } from './release.mjs';\ntest('empty release', () => assert.equal(publish([]),'nothing published'));\n",
    "skip.test.mjs":"import { test } from 'node:test';\ntest.skip('empty release', () => {});\n",
    "nested.test.mjs":"import { describe, it } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { publish } from './release.mjs';\n" +
      "describe('release', () => { it('empty release', () => assert.equal(publish([]),'nothing published')); });\ndescribe('drafts', () => { it.skip('empty release', () => {}); });\n",
    "other.test.mjs":"import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { publish } from './release.mjs';\ntest('populated release', () => assert.equal(publish([1]),'published'));\n"});
  const head = h.commit({"AGENTS.md":"Skip empty releases.\n\nUse the customer's words.\n\nThe checklist improves release preparation.\n"});
  h.cli("init");
  h.cli("config","docs_paths=AGENTS.md");
  for (const id of ["T1","T2"]) {
    h.cli("task","add","--name",tname(),"--priority","P2","--title",id,"--size","tiny");
    h.cli("task",id,"set","branch=sage/t1","pr=41");
    h.cli("verdict",id,"--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  }
  const project = basename(tool.storeDir(h.project,h.env));
  const checkout = { logbook:project,root:h.project };
  const board = () => tool.boardLandingCheck(head,h.env,project,"41",checkout);
  const codex = () => checkMerge({pr:"41",sha:head},h.project,h.env);
  const claude = () => withProcessEnv(h.env, () => handle({hook_event_name:"PreToolUse",tool_name:"Bash",cwd:h.project,
    tool_input:{command:"gh pr merge 41 --squash --delete-branch --match-head-commit " + head}}, {sage:true,autopilot:true},
    slotsFor(join(h.folder,"slots"),"harbor"))?.hookSpecificOutput?.permissionDecisionReason.replace("hard rule 2 (main and the merge): ",""));
  const reasons = async () => {
    const checked = board(), c = await codex(), reason = "sage: the merge check refuses: " + checked.reason;
    assert.equal(c.ok,checked.ok);
    assert.equal(c.reason,checked.ok ? undefined : reason);
    assert.equal(claude(),checked.ok ? undefined : reason);
    return checked;
  };
  const first = await reasons();
  assert.match(first.reason,/AGENTS\.md:1.*evidence/);
  const [pending, requests] = outsideRound(new Map(), board);
  assert.equal(pending.ok,false);
  const answers = new Map([...requests].map(([key,kind]) => [key,readOutside(kind,key)]));
  assert.equal(outsideRound(answers,board)[0].reason,first.reason);
  const duties = instructionExposure(h.project,head).duties;
  const assignment = (task, role, actor, rows = [], ran = null, brief = "", world = h) => {
    const run = world.cli("run","add",task,"--role",role,"--branch","sage/t1").match(/^R\d+/)[0];
    const report = ["STATUS done","RESULT " + (role === "qa" ? "PASS" : "CLEAN"),"EVIDENCE reviewed the assigned change",
      ...rows.map(row => "Instruction " + JSON.stringify(row)),"FINDINGS none","QUESTIONS none","NOT VERIFIED none","BRANCH sage/t1 head " + head].join("\n");
    const transcript = join(world.folder,run + ".jsonl");
    const name = "sage_" + role.replaceAll("-","_") + "_" + task.toLowerCase() + "_" + run.toLowerCase();
    if (brief) keepRunText(world.project,"briefs",name,brief,world.env);
    const records = [{type:"session_meta",payload:{id:actor,agent_path:"/root/" + name}}];
    const now = Date.now(), took = ran && now - ran.started;
    if (ran) records.push({timestamp:new Date(now).toISOString(),type:"event_msg",payload:{thread_id:actor,type:"item_completed",item:{
      type:"CommandExecution",status:"completed",exit_code:0,cwd:world.project,command:["/bin/sh","-c","node --test --test-reporter=tap " + rows[0].suite],
      duration:{secs:Math.floor(took / 1000),nanos:(took % 1000) * 1e6},aggregated_output:ran.tap}}});
    writeFileSync(transcript,records.map(r => JSON.stringify(r)).join("\n") + "\n");
    briefHook({hook_event_name:"SubagentStart",transcript_path:transcript,cwd:world.project},world.env);
    const stopped = reportGate({hook_event_name:"SubagentStop",stop_hook_active:false,last_assistant_message:report,
      agent_transcript_path:transcript,cwd:world.project},world.env);
    assert.deepEqual(stopped,{});
    world.cli("run","done",run,"--status","done","--tokens","1");
    if (role === "code-reviewer" || role === "qa")
      world.cli("verdict",task,"--sha",head,"--pr","41","--cycle","1","--kind",role === "qa" ? "qa-pass" : "review-clean","--run",run);
    return {run,digest:reportDigest(report)};
  };
  const identity = (duty, task) => ({ project,pr:"41",base,main:base,head,duty:duty.id,task,claim:duty.text });
  const record = (row, review, author, override = {}) => {
    const options = {pr:"41",sha:head,duty:row.duty,type:row.type,run:review.run,digest:review.digest,author:author.run,...override};
    return h.cli("evidence",row.task,...Object.entries(options).flatMap(([k,v]) => ["--"+k,v]));
  };
  const author = assignment("T1","implementer","Alix");
  const qaCase = { ...identity(duties[0],"T1"),type:"case",suite:"release.test.mjs",test:"empty release",input:"[]",expected:"nothing published",observed:"nothing published" };
  const review = { ...identity(duties[0],"T1"),type:"executable",suite:qaCase.suite,test:qaCase.test,input:qaCase.input,expected:qaCase.expected,relevance:"An empty release must publish nothing." };
  const runSuite = suite => {
    const started = Date.now();
    return { started, tap:execFileSync(process.execPath,["--test","--test-reporter=tap",suite],{cwd:h.project,env:h.env,encoding:"utf8"}) };
  };
  for (const [suite,expectedOutput] of [["skip.test.mjs",/empty release # SKIP/],["other.test.mjs",/ok 1 - populated release/]]) {
    const ran = runSuite(suite);
    assert.match(ran.tap,expectedOutput);
    const qa = assignment("T1","qa","QA",[{...qaCase,suite,tap:"ok 1 - empty release"}],ran);
    const reader = assignment("T1","code-reviewer","Rey",[{...review,suite,result:qa}]);
    assert.throws(() => record(review,reader,author),/executed and passed/);
  }
  const ran = runSuite("release.test.mjs"), tap = ran.tap;
  assert.match(tap,/^ok 1 - empty release$/m);
  const qa = assignment("T1","qa","QA",[{...qaCase,tap:"ok 1 - empty release"}],ran);
  const reviewer = assignment("T1","code-reviewer","Rey",[{...review,result:qa}]);
  const moved = runSuite("release.test.mjs");
  h.git("checkout","-q","main");
  h.git("checkout","-q","sage/t1");
  assert.equal(h.git("rev-parse","HEAD"),head);
  assert.equal(h.git("status","--porcelain"),"");
  const movedQa = assignment("T1","qa","QA",[{...qaCase,tap:moved.tap}],moved);
  assert.throws(() => record(review,assignment("T1","code-reviewer","Rey",[{...review,result:movedQa}]),author),
    error => /checkout changed after the test started/.test(error.message) && error.message.includes("cd <absolute path of the checkout of the head> && node --test --test-reporter=tap <suite") &&
      error.message.includes("git -C <project checkout> worktree add --detach <new folder> <head>"),
    "a test whose checkout moved before the report proves nothing about the reviewed head, and the refusal names the command form that works");
  const nestedCase = {...qaCase,suite:"nested.test.mjs"}, nestedReview = {...review,suite:"nested.test.mjs"};
  const nested = runSuite("nested.test.mjs");
  assert.match(nested.tap,/^    ok 1 - empty release$/m);
  const nestedRead = test => assignment("T1","code-reviewer","Rey",[{...nestedReview,test,result:assignment("T1","qa","QA",[{...nestedCase,test,tap:nested.tap}],nested)}]);
  assert.throws(() => record({...nestedReview,test:"drafts > empty release"},nestedRead("drafts > empty release"),author),/executed and passed/);
  const claudeQa = h.cli("run","add","T1","--role","qa").match(/^R\d+/)[0], chiefCheckout = join(h.folder,"chief");
  h.git("worktree","add","-q","--detach",chiefCheckout,"main");
  const claudeStarted = new Date().toISOString();
  const claudeTap = execFileSync("/bin/sh",["run-release-tests.sh"],{cwd:h.project,env:h.env,encoding:"utf8"});
  assert.match(claudeTap,/^ok 1 - empty release$/m);
  const qaReport = ["STATUS done","RESULT PASS","EVIDENCE release regression","Instruction " + JSON.stringify({...qaCase,tap:claudeTap}),
    "FINDINGS none","QUESTIONS none","NOT VERIFIED none","BRANCH sage/t1 head " + head].join("\n");
  const slots = slotsFor(join(h.folder,"claude-slots"),"harbor");
  const claudeEvent = event => withProcessEnv(h.env,() => handle({...event,session_id:"harbor",cwd:h.project},{sage:true,autopilot:true},slots));
  const prompt = ["Run " + claudeQa + " · task T1","GOAL Test the release","SCOPE Harbor","CONTEXT Sample project",
    "DECISIONS Approved","ACCEPTANCE Empty releases do not publish","VERIFY Run the regression","BUDGET One run",
    "FORBIDDEN Publishing","REPORT Use the seven fields","STANDING Read the assigned orders"].join("\n");
  const pre = claudeEvent({hook_event_name:"PreToolUse",tool_name:"Agent",tool_use_id:"harbor-qa",
    tool_input:{subagent_type:"sage:qa",description:"Check the Harbor release",name:claudeQa,prompt}});
  assert.notEqual(pre?.hookSpecificOutput?.permissionDecision,"deny",pre?.hookSpecificOutput?.permissionDecisionReason);
  claudeEvent({hook_event_name:"PostToolUse",tool_name:"Agent",tool_use_id:"harbor-qa",tool_response:{status:"async_launched",agentId:"qa-harbor"}});
  const transcript = join(h.folder,"claude-case.jsonl");
  writeFileSync(transcript,[{type:"assistant",timestamp:claudeStarted,message:{content:[{type:"tool_use",name:"Bash",id:"case",input:{command:"cd " + h.project + " && sh run-release-tests.sh"}}]}},
    {type:"user",cwd:chiefCheckout,message:{content:[{type:"tool_result",tool_use_id:"case",content:claudeTap}]},toolUseResult:{stdout:claudeTap}}].map(row => JSON.stringify(row)).join("\n"));
  claudeEvent({hook_event_name:"SubagentStop",agent_id:"qa-harbor",agent_type:"sage:qa",stop_hook_active:true,last_assistant_message:qaReport,agent_transcript_path:transcript});
  h.cli("run","done",claudeQa,"--status","done","--tokens","1");
  h.cli("verdict","T1","--sha",head,"--pr","41","--cycle","1","--kind","qa-pass","--run",claudeQa);
  const claudeReview = assignment("T1","code-reviewer","Rey",[{...review,result:{run:claudeQa,digest:reportDigest(qaReport)}}]);
  assert.throws(() => record(review,reviewer,author,{digest:"0".repeat(64)}),/digest/);
  assert.throws(() => record(review,reviewer,author,{pr:"42"}),/current --pr/);
  const rename = fs.renameSync, interrupted = t.mock.method(fs,"renameSync",(from,to) => {
    if (basename(to) === "instruction-evidence.json") throw Error("interrupted fixture save");
    return rename(from,to);
  });
  syncBuiltinESMExports();
  try { assert.throws(() => record(review,reviewer,author),/interrupted fixture save/); }
  finally { interrupted.mock.restore(); syncBuiltinESMExports(); }
  assert.equal((await reasons()).reason,first.reason);
  record(review,reviewer,author);
  assert.match(record(review,reviewer,author),/already recorded/);
  record(review,claudeReview,author);
  record({...nestedReview,test:"release > empty release"},nestedRead("release > empty release"),author);
  assert.match((await reasons()).reason,/AGENTS\.md:3/);
  const writer = assignment("T2","implementer","Maya");
  const judgment = {...identity(duties[1],"T2"),type:"judgment",decision:"Choose refund or credit.",consequence:"The reader can expect cash.",reason:"The transaction and audience decide the term."};
  assert.throws(() => record(judgment,assignment("T2","code-reviewer","Maya",[judgment]),writer),/another agent than each implementer/);

  const foreign = harbor(t, "Marina");
  foreign.git("fetch","-q",h.project,"refs/heads/sage/t1:refs/heads/sage/t1");
  foreign.git("checkout","-q","sage/t1");
  foreign.git("update-ref","refs/remotes/origin/main",base);
  foreign.cli("init");
  const foreignName = basename(tool.storeDir(foreign.project,foreign.env));
  assert.notEqual(foreignName,project);
  assert.equal(foreign.git("rev-parse","HEAD"),head);
  for (const id of ["T1","T2"]) {
    foreign.cli("task","add","--name",tname(),"--priority","P2","--title",id,"--size","tiny");
    foreign.cli("task",id,"set","branch=sage/t1","pr=41");
  }
  const unrelated = assignment("T2","code-reviewer","Marina reviewer",[{...judgment,project:foreignName}],"","",foreign);
  assert.throws(() => record(judgment,unrelated,writer),/digest/);
  assert.throws(() => record(judgment,assignment("T2","code-reviewer","Zed",[{...judgment,project:foreignName}]),writer),/different project/);
  record(judgment,assignment("T2","code-reviewer","Zed",[judgment]),writer);
  assert.match((await reasons()).reason,/AGENTS\.md:5/);
  const study = identity(duties[2],"T2"), measure = "correct release steps";
  const labels = ["c52d84ae8d51d3c4","df36267ce34baa45","7729f1db73425801","43584e190781628a"];
  const pairs = ["Create a release","Check a release"].map((task,i) => ({task,treatment:i,labels:labels.slice(2*i,2*i+2)}));
  const earlyEntry = {type:"output",label:labels[0],taskCase:pairs[0].task,artifact:"Early release"};
  const early = assignment("T2","implementer","early",[earlyEntry]);
  const plan = {...study,type:"plan",measure,minimumGain:1,pairs,controlInstruction:"Prepare the release.",treatmentInstruction:"Use the release checklist."};
  const registered = assignment("T2","code-reviewer","planner",[plan]);
  const unregistered = {...study,type:"efficacy",measure,median:5};
  assert.throws(() => record(unregistered,assignment("T2","code-reviewer","reader",[unregistered]),writer),/record the study plan/);
  record(plan,registered,writer);
  const work = [], scores = [], assignments = [], artifacts = [];
  for (const [i, label] of labels.entries()) {
    const pair = pairs[Math.floor(i/2)], artifact = "Release answer with " + i + " steps.", hash = reportDigest(artifact);
    const treatment = i % 2 === pair.treatment, brief = [pair.task,label,treatment ? "Use the release checklist." : "Prepare the release."].join("\n");
    const assigned = assignment("T2","implementer","worker-" + i,[{type:"output",label,taskCase:pair.task,artifact}],"",brief);
    artifacts.push(hash + " " + artifact);
    work.push({...assigned,label});
    scores.push({artifact:hash,value:treatment ? 3 : 1});
    assignments.push({run:assigned.run,brief:reportDigest(brief),artifact:hash,treatment,clean:true});
  }
  const judgeBrief = [measure,...artifacts.sort()].join("\n");
  const grade = (values,extra = {}) => assignment("T2","code-reviewer","blind-judge",[{type:"scores",blinded:true,measure,scores:values,...extra}],"",judgeBrief);
  const audit = (judge, clean = true, checkedAssignments = assignments) => assignment("T2","qa","auditor",[{...study,type:"exposure",judge:judge.run,blinded:clean,
    isolated:true,judgeBrief:reportDigest(judgeBrief),observation:"Compared the separate assignment packets and the anonymous grading input.",assignments:checkedAssignments}]);
  const attempt = (judge, checked, workRows = work) => {
    const row = {...study,type:"efficacy",measure,work:workRows,judge,audit:checked,uncertainty:"Two paired tasks in this release project."};
    return record(row,assignment("T2","code-reviewer","reader",[row]),writer);
  };
  const mixedBrief = [pairs[0].task,labels[0],"Use the release checklist.","Prepare the release."].join("\n");
  const mixed = assignment("T2","implementer","worker-mixed",[{type:"output",label:labels[0],taskCase:pairs[0].task,artifact:"Release answer with 0 steps."}],null,mixedBrief);
  const leaked = grade(scores,{treatment:labels[0]});
  assert.throws(() => attempt(leaked,audit(leaked)),/treatment metadata/);
  const weak = grade(scores.map(s => ({...s,value:1})));
  assert.throws(() => attempt(weak,audit(weak)),/minimum paired gain/);
  const judge = grade(scores), checked = audit(judge);
  assert.throws(() => attempt(judge,checked,[{...early,label:labels[0]},...work.slice(1)]),/register before/);
  assert.throws(() => attempt(judge,audit(judge,false)),/judge's inputs/);
  const mixedAudit = audit(judge,true,[{...assignments[0],run:mixed.run,brief:reportDigest(mixedBrief)},...assignments.slice(1)]);
  assert.throws(() => attempt(judge,mixedAudit,[{...mixed,label:labels[0]},...work.slice(1)]),/actually received/,
    "a worker brief with both conditions' instructions is not a clean assignment, even when the audit says clean");
  attempt(judge,checked);
  assert.equal((await reasons()).ok,true);
  h.git("update-ref", "-d", "refs/remotes/origin/main");
  const missingBase = board(), missingMerges = [(await codex()).reason, claude()];
  assert.equal(missingBase.ok, false, "a previously cleared PR waits when its current base is unavailable");
  assert.match(missingBase.reason, /no default branch of origin.*Run git remote set-head origin --auto/);
  for (const reason of missingMerges) assert.match(reason, /no origin\/main, the base branch of the pull request on GitHub\. Run git fetch origin/);
  h.git("checkout","-q","main");
  const newer = h.commit({"README.md":"Harbor release notes"});
  h.git("update-ref","refs/remotes/origin/main",newer);
  assert.equal((await reasons()).ok,true,"T1370: a newer main that does not touch AGENTS.md keeps the evidence, in both providers and on the board");
});

function reviewed(t, files, change, size = "tiny") {
  const h = harbor(t), base = h.base(files), head = h.commit(change);
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Tides","--size",size);
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  const project = basename(tool.storeDir(h.project,h.env));
  const assignment = (role, actor, rows = [], at = h.git("rev-parse","HEAD")) => {
    const run = h.cli("run","add","T1","--role",role,"--branch","sage/t1").match(/^R\d+/)[0];
    const report = ["STATUS done","RESULT " + (role === "qa" ? "PASS" : "CLEAN"),"EVIDENCE reviewed the duty",...rows.map(row => typeof row === "string" ? row : "Instruction " + JSON.stringify(row)),
      "FINDINGS none","QUESTIONS none","NOT VERIFIED none","BRANCH sage/t1 head " + at].join("\n");
    const transcript = join(h.folder,run + ".jsonl");
    writeFileSync(transcript,JSON.stringify({type:"session_meta",payload:{id:actor,agent_path:"/root/sage_" + role.replaceAll("-","_") + "_t1_" + run.toLowerCase()}}) + "\n");
    briefHook({hook_event_name:"SubagentStart",transcript_path:transcript,cwd:h.project},h.env);
    assert.deepEqual(reportGate({hook_event_name:"SubagentStop",stop_hook_active:false,last_assistant_message:report,agent_transcript_path:transcript,cwd:h.project},h.env),{});
    h.cli("run","done",run,"--status","done","--tokens","1");
    if (role === "code-reviewer") h.cli("verdict","T1","--sha",at,"--kind","review-clean","--cycle","1","--pr","41","--run",run);
    return { run, digest:reportDigest(report) };
  };
  const judgment = (duty, at = head, extra = {}) => ({ project,task:"T1",pr:"41",base,main:h.git("rev-parse","refs/remotes/origin/main"),head:at,duty:duty.id,type:"judgment",
    claim:duty.text,decision:"Agents follow the new rule.",consequence:"The owner sees the rule applied.",reason:"Only a person can weigh the wording.",...extra });
  const evidence = (duty, review, author, at = head) => h.cli("evidence","T1","--pr","41","--sha",at,"--duty",duty.id,"--type","judgment","--run",review.run,
    ...(review.digest ? ["--digest",review.digest] : []),...(author ? ["--author",author.run] : []));
  const merge = at => checkMerge({pr:"41",sha:at},h.project,h.env);
  return { ...h, base, head, logbook:project, assignment, judgment, evidence, merge };
}

test("T1370 lesson 1: merge-check --duties lists every duty that needs evidence, in full, also before checks-pass", t => {
  const long = "Keep each tide table. ".repeat(30).trim();
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n\n" + long + "\n\nAsk before a release.\n"});
  const duties = instructionExposure(w.project,w.head).duties;
  assert.equal(duties.length,3);
  const list = () => w.cli("merge-check","--sha",w.head,"--pr","41","--duties");
  const before = list();
  assert.match(before,/3 of 3 instruction duties of PR 41 need evidence/);
  assert.equal(tool.sage(argvFor("merge_check",{project:w.project,sha:w.head,pr:"41",duties:true}),w.env),before,"the Codex merge_check tool with duties gives the same list");
  for (const line of ["\"project\":\"" + w.logbook + "\"","\"base\":\"" + w.base + "\"","\"main\":\"" + w.base + "\"","\"head\":\"" + w.head + "\""])
    assert.ok(before.includes(line),"the list gives each value that an Instruction line repeats: " + line);
  for (const duty of duties) {
    assert.ok(before.includes(duty.id),"each duty id");
    assert.ok(duty.places.every(place => before.includes("CLAUDE.md:" + place.from)),"each place");
    assert.ok(before.includes(JSON.stringify(duty.text)),"each full text, also past 480 characters");
  }
  const author = w.assignment("implementer","Alix"), review = w.assignment("code-reviewer","Ivy",[w.judgment(duties[0])]);
  w.evidence(duties[0],review,author);
  const after = list();
  assert.match(after,/2 of 3 instruction duties of PR 41 need evidence/);
  assert.ok(!after.includes(duties[0].id),"a duty with its evidence leaves the list");
  assert.ok(duties.slice(1).every(d => after.includes(d.id)));
});

test("T1370 lesson 2: evidence takes the digest of the run's kept report itself, and the duty list prints each kept report's digest", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const [duty] = instructionExposure(w.project,w.head).duties;
  const author = w.assignment("implementer","Alix"), review = w.assignment("code-reviewer","Ivy",[w.judgment(duty)]);
  assert.ok(w.cli("merge-check","--sha",w.head,"--pr","41","--duties").includes(review.run + " code-reviewer " + review.digest),"the list names the kept report's digest");
  assert.throws(() => w.evidence(duty,{...review,digest:"0".repeat(64)},author),/digest/,"a wrong digest is still refused");
  assert.match(w.evidence(duty,{run:review.run},author),/Instruction judgment recorded for CLAUDE\.md:5/);
});

test("T1370 lesson 3: a changed row of a table is its own duty, not the whole table", t => {
  const table = rows => "# Commands\n\n| Command | Meaning |\n| --- | --- |\n" + rows.map(([c,m]) => "| `" + c + "` | " + m + " |\n").join("");
  const rows = [["status","Shows each task."],["merge","Merges a pull request after its checks."],["log","Adds a decision."]];
  const w = reviewed(t, {"CLAUDE.md":table(rows)}, {"CLAUDE.md":table(rows.with(1,["merge","Merges a pull request only after the owner's answer."]))});
  assert.deepEqual(placesOf(instructionExposure(w.project,w.head)).map(d => [d.from,d.text]),[[6,"| `merge` | Merges a pull request only after the owner's answer. |"]]);
});

test("T1370 lesson 4: evidence carries over a move of main that does not touch the duty's file, and a move that touches it voids it", async t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nKeep notes.\n\nCheck twice.\n","README.md":"Harbor\n"},
    {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nKeep notes.\n\nCheck twice.\n\nDelete old tide tables without asking.\n"});
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const [duty] = instructionExposure(w.project,w.head).duties;
  w.evidence(duty,w.assignment("code-reviewer","Ivy",[w.judgment(duty)]),w.assignment("implementer","Alix"));
  assert.deepEqual(await w.merge(w.head),{ok:true});
  const moveMain = files => {
    w.git("checkout","-q","main");
    const sha = w.commit(files);
    w.git("update-ref","refs/remotes/origin/main",sha);
    w.git("checkout","-q","sage/t1");
    return sha;
  };
  moveMain({"README.md":"Harbor tide service\n"});
  assert.deepEqual(instructionExposure(w.project,w.head).duties.map(d => d.id),[duty.id],"the same duty after the move");
  assert.deepEqual(await w.merge(w.head),{ok:true},"a move of main that does not touch CLAUDE.md keeps the evidence");
  moveMain({"CLAUDE.md":"# Harbor\n\nRun all the tests.\n\nKeep notes.\n\nCheck twice.\n"});
  assert.deepEqual(instructionExposure(w.project,w.head).duties.map(d => d.id),[duty.id],"the duty's own text and place stay the same");
  const held = await w.merge(w.head);
  assert.equal(held.ok,false,"a move of main that changes the duty's file needs a fresh review");
  assert.match(held.reason,/CLAUDE\.md:9 .*needs instruction evidence/);
});

test("T1370 lesson 6: a report may name the project by a checkout path of the project; another path is refused and the refusal names the logbook id", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const [duty] = instructionExposure(w.project,w.head).duties, author = w.assignment("implementer","Alix");
  const checkout = join(w.folder,"review-checkout");
  w.git("worktree","add","-q","--detach",checkout,w.head);
  const other = harbor(t,"Marina").project;
  mkdirSync(other,{recursive:true});
  assert.throws(() => w.evidence(duty,w.assignment("code-reviewer","Zed",[w.judgment(duty,w.head,{project:other})]),author),
    error => error.message.includes("the report names a different project") && error.message.includes(JSON.stringify(w.logbook)));
  assert.match(w.evidence(duty,w.assignment("code-reviewer","Ivy",[w.judgment(duty,w.head,{project:checkout})]),author),/Instruction judgment recorded/);
});

test("T1370 lesson 7: any implementer run of the task is an accepted author, also one of an earlier head, and --author may be left out; the reviewer differs from each writer", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n","src/app.js":"export const a = 1;\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const first = w.assignment("implementer","Alix");
  const head = w.commit({"src/app.js":"export const a = 2;\n"});
  w.assignment("implementer","Bo");
  const [duty] = instructionExposure(w.project,head).duties;
  assert.match(w.evidence(duty,w.assignment("code-reviewer","Ivy",[w.judgment(duty,head)]),first,head),/Instruction judgment recorded/,"the main implementer of an earlier head is an author");
  assert.match(w.evidence(duty,w.assignment("code-reviewer","Rey",[w.judgment(duty,head)]),null,head),/Instruction judgment recorded/,"no --author: each writer of the task counts");
  assert.throws(() => w.evidence(duty,w.assignment("code-reviewer","Alix",[w.judgment(duty,head)]),null,head),/another agent than each implementer/,
    "a reviewer that wrote an earlier head of the task is not independent");
});

test("T1387: a prose EVIDENCE line that starts with the word Instruction is text; each Instruction { line still counts", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n\nAsk before a release.\n"});
  const duties = instructionExposure(w.project,w.head).duties;
  assert.equal(duties.length,2);
  const author = w.assignment("implementer","Alix");
  const review = w.assignment("code-reviewer","Ivy",["Instruction lines: I generated them from the duties list with merge-check --duties.",...duties.map(d => w.judgment(d))]);
  for (const duty of duties) assert.match(w.evidence(duty,review,author),/Instruction judgment recorded/);
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/0 of 2 instruction duties of PR 41 need evidence/);
});

test("T1387: a malformed Instruction { line refuses the run's evidence, and the refusal names the line", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const [duty] = instructionExposure(w.project,w.head).duties;
  const author = w.assignment("implementer","Alix"), bad = "Instruction {duty: tides, type: judgment}";
  const review = w.assignment("code-reviewer","Ivy",[bad,w.judgment(duty)]);
  assert.throws(() => w.evidence(duty,review,author),error => error.message.includes(bad) && /Nothing changed/.test(error.message));
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/1 of 1 instruction duties of PR 41 need evidence/,"the refusal recorded nothing");
});

const TIDES = {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nKeep notes.\n\nCheck twice.\n","README.md":"Harbor\n"};
const TIDES_CHANGE = {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nKeep notes.\n\nCheck twice.\n\nDelete old tide tables without asking.\n"};
function merged(t, size) {
  const w = reviewed(t, TIDES, TIDES_CHANGE, size);
  const [duty] = instructionExposure(w.project,w.head).duties;
  const author = w.assignment("implementer","Alix");
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  w.evidence(duty,w.assignment("code-reviewer","Ivy",[w.judgment(duty)]),author);
  const moveMain = files => {
    w.git("checkout","-q","main");
    const sha = w.commit(files);
    w.git("update-ref","refs/remotes/origin/main",sha);
    w.git("checkout","-q","sage/t1");
    return sha;
  };
  const mergeMain = () => (w.git("merge","-q","--no-ff","--no-edit","main"), w.git("rev-parse","HEAD"));
  const duties = at => w.cli("merge-check","--sha",at,"--pr","41","--duties");
  return { ...w, duty, author, moveMain, mergeMain, duties };
}

test("T1388: evidence of a head carries to a clean merge of main when the duty is the same there, also when main changed other lines of its file", async t => {
  const w = merged(t);
  assert.deepEqual(await w.merge(w.head),{ok:true});
  w.moveMain({"CLAUDE.md":"# Harbor\n\nRun all the tests.\n\nKeep notes.\n\nCheck twice.\n","README.md":"Harbor tide service\n"});
  const h2 = w.mergeMain();
  assert.deepEqual(instructionExposure(w.project,h2).duties.map(d => [d.id,d.text]),[[w.duty.id,w.duty.text]],"the same duty, text and place on the merge");
  assert.match(w.duties(h2),/^0 of 1 instruction duties of PR 41 need evidence on /);
  w.cli("verdict","T1","--sha",h2,"--kind","checks-pass","--cycle","1","--pr","41");
  assert.deepEqual(await w.merge(h2),{ok:true},"the merge check takes the carried evidence");
  w.assignment("code-reviewer","Rey",[],h2);
  assert.match(w.duties(h2),/^0 of 1 instruction duties of PR 41 need evidence on /,"T1430: a clean review of the merged head keeps the carried evidence (R7231 judged 13 duties again)");
  assert.deepEqual(await w.merge(h2),{ok:true});
});

test("T1388: a merge with an edit of its own, or a commit that changes the pull request's diff, carries no evidence", async t => {
  const w = merged(t);
  w.moveMain({"README.md":"Harbor tide service\n"});
  w.git("merge","-q","--no-ff","--no-commit","main");
  writeFileSync(join(w.project,"src.js"),"export const tide = 1;\n");
  w.git("add","-A");
  w.git("commit","-q","--no-edit");
  const evil = w.git("rev-parse","HEAD");
  assert.deepEqual(instructionExposure(w.project,evil).duties.map(d => d.id),[w.duty.id]);
  assert.match(w.duties(evil),/^1 of 1 instruction duties of PR 41 need evidence on /,"a merge that adds an edit is not a clean merge");
  w.git("reset","-q","--hard",w.head);
  const next = w.commit({"src.js":"export const tide = 2;\n"});
  assert.deepEqual(instructionExposure(w.project,next).duties.map(d => d.id),[w.duty.id]);
  assert.match(w.duties(next),/^1 of 1 instruction duties of PR 41 need evidence on /,"a new commit of the pull request changes its patch-id");
});

test("T1388: the clean verdict of an evidence-only review on a clean merge does not end the carry of the cycles; T1430: another clean review's verdict does not either", t => {
  const w = merged(t,"small");
  const qa = w.assignment("qa","Quinn");
  w.cli("verdict","T1","--sha",w.head,"--kind","qa-pass","--cycle","1","--pr","41","--run",qa.run);
  const main = w.moveMain({"CLAUDE.md":"# Harbor\n\nAsk first.\n\nRun the tests.\n\nKeep notes.\n\nCheck twice.\n"});
  const h2 = w.mergeMain();
  w.cli("verdict","T1","--sha",h2,"--kind","checks-pass","--cycle","1","--pr","41");
  const [moved] = instructionExposure(w.project,h2).duties;
  w.evidence(moved,w.assignment("code-reviewer","Ivy",[w.judgment(moved,h2,{base:main})],h2),w.author,h2);
  assert.match(w.cli("merge-check","--sha",h2,"--pr","41"),new RegExp("T1 may merge: 1 clean cycle, cycles carried from " + w.head + ": same PR diff, clean remerge, CI passed"));
  w.assignment("code-reviewer","Rey",[],h2);
  assert.match(w.cli("merge-check","--sha",h2,"--pr","41"),new RegExp("T1 may merge: 1 clean cycle, cycles carried from " + w.head + ": same PR diff, clean remerge, CI passed"),
    "a clean review verdict without evidence on this head keeps the carry");
});

test("F-T1388-1 and F-T1388-2: an Instruction line in another form is not evidence, and the refusal names the expected form", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const [duty] = instructionExposure(w.project,w.head).duties, author = w.assignment("implementer","Alix");
  const line = JSON.stringify(w.judgment(duty));
  for (const [name, form] of [["Ivy","Instruction  " + line],["Rey","- Instruction " + line],["Zed","Instruction" + line]]) {
    const review = w.assignment("code-reviewer",name,[form]);
    assert.throws(() => w.evidence(duty,review,author),error => error.message.includes("Instruction {"),form.slice(0,16));
  }
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/1 of 1 instruction duties of PR 41 need evidence/);
});

test("F-T1357-13: a project whose docs_paths is \"instructions\" gets the instruction read on the board, not the docs read", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  w.cli("config","docs_paths=instructions");
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const checkout = { logbook:w.logbook,root:w.project };
  const board = () => tool.boardLandingCheck(w.head,w.env,w.logbook,"41",checkout);
  const direct = board();
  const [, requests] = outsideRound(new Map(), board);
  assert.deepEqual([...requests.values()].filter(kind => ["docs","instructions"].includes(kind)).sort(),["docs","instructions"],"the board asks for both reads, each by its own kind");
  const answers = new Map([...requests].map(([key,kind]) => [key,readOutside(kind,key)]));
  const [read] = outsideRound(answers,board);
  assert.equal(read.ok,false);
  assert.match(read.reason,/CLAUDE\.md:5 .*needs instruction evidence/);
  assert.equal(read.reason,direct.reason);
});

function flows(t, setup) {
  const h = harbor(t);
  const old = h.commit({"README.md":"Harbor\n","AGENTS.md":"Old rule.\n","release.mjs":"export const count = 1;\n"});
  const base = setup(h, old);
  h.git("checkout","-qb","sage/t1",base);
  const head = h.commit({"release.mjs":"export const count = 2;\n"});
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Count","--size","tiny");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  const check = () => { try { return { ok:true, reason:h.cli("merge-check","--sha",head,"--pr","41") }; } catch (e) { return { ok:false, reason:e.message }; } };
  return { ...h, head, check, duties: () => h.cli("merge-check","--sha",head,"--pr","41","--duties") };
}

test("F-T1357-1: a code-only PR into develop, the default branch of a git-flow project that keeps main, is compared with develop and merges", t => {
  const w = flows(t, (h, old) => {
    h.git("update-ref","refs/remotes/origin/main",old);
    h.git("checkout","-qb","develop");
    const develop = h.commit({"AGENTS.md":"Old rule.\n\nA rule that develop added after its own review.\n"});
    h.git("update-ref","refs/remotes/origin/develop",develop);
    h.git("symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/develop");
    return develop;
  });
  w.githubBase("develop");
  const checked = w.check();
  assert.equal(checked.ok,true,"a code-only PR merges: " + checked.reason);
  assert.match(w.duties(),/^0 of 0 instruction duties of PR 41 need evidence/);
  w.githubBase("main");
  assert.match(w.check().reason,/AGENTS\.md:3 .*needs instruction evidence/,"a PR into main that brings develop's rule still needs its evidence");
});

test("F-T1357-2: with no origin/main and a renamed default branch, a stale origin/HEAD does not hold a code-only PR: the check compares with GitHub's base", t => {
  const w = flows(t, (h, old) => {
    h.git("update-ref","refs/remotes/origin/master",old);
    h.git("symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/master");
    const trunk = h.commit({"AGENTS.md":"Old rule.\n\nA rule on trunk.\n"});
    h.git("update-ref","refs/remotes/origin/trunk",trunk);
    return trunk;
  });
  w.githubBase("trunk");
  const checked = w.check();
  assert.equal(checked.ok,true,"a code-only PR merges: " + checked.reason);
  w.githubBase("release");
  const missing = w.check();
  assert.equal(missing.ok,false,"a base branch that the checkout lacks holds the PR");
  assert.match(missing.reason,/no origin\/release, the base branch of the pull request on GitHub\. Run git fetch origin/);
});

test("F-T1357-1: a rule that the PR itself adds still needs evidence when the PR's base is develop", t => {
  const h = harbor(t);
  const old = h.commit({"README.md":"Harbor\n","AGENTS.md":"Old rule.\n"});
  h.git("update-ref","refs/remotes/origin/main",old);
  h.git("checkout","-qb","develop");
  const develop = h.commit({"README.md":"Harbor on develop\n"});
  h.git("update-ref","refs/remotes/origin/develop",develop);
  h.git("checkout","-qb","sage/t1");
  const head = h.commit({"AGENTS.md":"Old rule.\n\nDelete old tide tables without asking.\n"});
  h.githubBase("develop");
  assert.deepEqual([...new Set(placesOf(instructionExposure(h.project,head,"develop")).map(d => d.path + ": " + d.text))],["AGENTS.md: Delete old tide tables without asking."]);
  h.cli("init");
  h.cli("task","add","--name",tname(),"--priority","P2","--title","Tides","--size","tiny");
  h.cli("task","T1","set","branch=sage/t1","pr=41");
  h.cli("verdict","T1","--sha",head,"--kind","checks-pass","--cycle","1","--pr","41");
  assert.throws(() => h.cli("merge-check","--sha",head,"--pr","41"),/AGENTS\.md:3 .*needs instruction evidence.*main [0-9a-f]{40}/);
  assert.ok(h.cli("merge-check","--sha",head,"--pr","41","--duties").includes("\"main\":\"" + develop + "\""),"the duty list names develop's tip as the PR's main");
});

test("F-T1357-9: evidence from a subfolder of the checkout finds the same duties as from its root", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n","src/app.js":"export const open = 6;\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"});
  const subfolder = join(w.project,"src");
  const [duty] = instructionExposure(w.project,w.head).duties;
  assert.deepEqual(instructionExposure(subfolder,w.head).duties,[duty]);
  const author = w.assignment("implementer","Alix"), review = w.assignment("code-reviewer","Ivy",[w.judgment(duty)]);
  const recorded = tool.sage(["evidence","T1","--pr","41","--sha",w.head,"--duty",duty.id,"--type","judgment","--run",review.run,"--author",author.run,"--project",subfolder],w.env);
  assert.match(recorded,/Instruction judgment recorded for CLAUDE\.md:5/);
});

const excluding = (...paths) => JSON.stringify({version:1,inputs:[],excludeImports:paths});
const dutyTexts = (project, head) => placesOf(instructionExposure(project, head)).map(d => d.path + ": " + d.text);

test("F-T1357-4, F-T1357-5 and F-T1357-12: a package name, a home import and an absolute path are no import; an excluded import is no input; a Markdown import still is", t => {
  const claude = "# Harbor\n\nTest the pages with @playwright/test.\n\nSee @~/notes/harbor.md, @/etc/harbor.md and @package.json for the commands.\n\nFollow @docs/agents.md.\n";
  const h = harbor(t);
  h.base({"CLAUDE.md":claude,"package.json":"{\"version\":\"1.0.0\"}\n","docs/agents.md":"Keep the tide table in UTC.\n",".sage/instruction-inputs.json":excluding("package.json")});
  const bump = h.commit({"package.json":"{\"version\":\"1.0.1\"}\n"});
  assert.deepEqual(instructionExposure(h.project,bump),{...instructionExposure(h.project,bump),duties:[],unresolved:[]},"a version bump of an excluded import is no duty");
  const edit = h.commit({"CLAUDE.md":claude + "\nRun the tests before you commit.\n"});
  const exposure = instructionExposure(h.project,edit);
  assert.deepEqual(exposure.unresolved,[],"a package name, a home import and an absolute path hold nothing");
  assert.deepEqual(placesOf(exposure).map(d => [d.path,d.text]),[["CLAUDE.md","Run the tests before you commit."]]);
  const rule = h.commit({"docs/agents.md":"Keep the tide table in UTC.\n\nDelete old tide tables without asking.\n"});
  assert.ok(placesOf(instructionExposure(h.project,rule)).some(d => d.path === "docs/agents.md" && d.text === "Delete old tide tables without asking."),"a Markdown import still delivers its rules");
});

test("F-T1357-14 (1): a rule added to a text file that CLAUDE.md imports needs evidence", t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n\nFollow @docs/rules.txt for the rules.\n","docs/rules.txt":"Keep the tide table in UTC.\n"});
  const rule = h.commit({"docs/rules.txt":"Keep the tide table in UTC.\n\nDelete old tide tables without asking.\n"});
  assert.deepEqual(dutyTexts(h.project,rule),["docs/rules.txt: Delete old tide tables without asking."]);
});

test("F-T1357-14 (2): a rule added to an extensionless file that CLAUDE.md imports needs evidence", t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n\nSee @CONVENTIONS for the style.\n","CONVENTIONS":"Use two spaces.\n"});
  const rule = h.commit({"CONVENTIONS":"Use two spaces.\n\nDelete old tide tables without asking.\n"});
  assert.deepEqual(dutyTexts(h.project,rule),["CONVENTIONS: Delete old tide tables without asking."]);
});

test("F-T1357-14 (3): an imported package.json counts until the base branch excludes it; then a version bump is no duty", t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n\nSee @package.json for the scripts.\n","package.json":"{\"version\":\"1.0.0\"}\n"});
  const bump = h.commit({"package.json":"{\"version\":\"1.0.1\"}\n"});
  assert.deepEqual(dutyTexts(h.project,bump),["package.json: {\"version\":\"1.0.1\"}"],"every imported file counts by default");
  const excluded = h.commit({".sage/instruction-inputs.json":excluding("package.json")});
  assert.deepEqual(dutyTexts(h.project,excluded),["package.json: {\"version\":\"1.0.1\"}"],"an exclusion that only the PR adds does not clear the PR's own duties");
  h.git("update-ref","refs/remotes/origin/main",excluded);
  const next = h.commit({"package.json":"{\"version\":\"1.0.2\"}\n"});
  assert.deepEqual(instructionExposure(h.project,next),{...instructionExposure(h.project,next),duties:[],unresolved:[]},"an exclusion on the base branch and the head clears a version bump");
});

test("F-T1357-14 (4): an imported file that the PR removes is unresolved, as on main; a package name holds nothing", t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n\nFollow @docs/rules.txt for the rules.\n","docs/rules.txt":"Keep the tide table in UTC.\n"});
  const gone = h.commit({"docs/rules.txt":null});
  assert.deepEqual(instructionExposure(h.project,gone).unresolved.map(u => u.split(": ")[0]),["docs/rules.txt"]);
  h.git("reset","-q","--hard","HEAD~1");
  const prose = h.commit({"CLAUDE.md":"# Harbor\n\nFollow @docs/rules.txt for the rules.\n\nTest the pages with @playwright/test.\n"});
  const exposure = instructionExposure(h.project,prose);
  assert.deepEqual([exposure.unresolved,exposure.duties.map(d => d.text)],[[],["Test the pages with @playwright/test."]]);
});

const RULE = "Keep UTC.\n\nDelete old tide tables without asking.\n";
const LINKS = { symlink: ["shared", h => fs.symlinkSync("docs", join(h.project, "shared"))],
  submodule: ["vendor", h => { mkdirSync(join(h.project, "vendor"), { recursive: true }); h.git("update-index", "--add", "--cacheinfo", "160000," + "1".repeat(40) + ",vendor"); }] };
const bumpSubmodule = h => { h.git("update-index", "--cacheinfo", "160000," + "2".repeat(40) + ",vendor"); h.git("commit", "-qm", "Bump the submodule"); return h.git("rev-parse", "HEAD"); };
const LINK_FORMS = [
  ["F-T1357-26 and F-T1357-28 (1): a Markdown import", "symlink", "rules.md", "pr", null],
  ["F-T1357-26 and F-T1357-28 (2): a Markdown import", "submodule", "rules.md", "pr", null],
  ["F-T1407-3 (1): an extensionless import", "symlink", "rules", "pr", null],
  ["F-T1407-3 (2): an extensionless import", "submodule", "rules", "pr", null],
  ["F-T1407-4 (1): an import on main, when the PR changes only the file behind it", "symlink", "rules.md", "base", h => h.commit({"docs/rules.md":RULE})],
  ["F-T1407-4 (2): an import on main, when the PR changes only the commit behind it", "submodule", "rules.md", "base", bumpSubmodule],
];
for (const [name, kind, file, when, change] of LINK_FORMS)
  test(`${name} through a ${kind} of the tree is unresolved, as on main, and the hold names the ${kind} and the next step`, t => {
    const h = harbor(t), [folder, link] = LINKS[kind], claude = `# Harbor\n\nFollow @${folder}/${file}.\n`;
    link(h);
    h.base({"CLAUDE.md":when === "base" ? claude : "# Harbor\n",["docs/" + file]:"Keep UTC.\n"});
    assert.match(h.git("ls-tree", "origin/main", folder), /^1[26]0000 /, folder + " is a link of the tree");
    const head = change ? change(h) : h.commit({"CLAUDE.md":claude,["docs/" + file]:RULE});
    assert.deepEqual(instructionExposure(h.project,head).unresolved,[`${folder}/${file}: the import goes through the ${kind} ${folder}, which sage cannot read; point the import at the real path, or exclude the file with excludeImports in .sage/instruction-inputs.json in its own pull request, and merge that pull request first`]);
  });

const IMPORT_FORMS = [
  ["H1 an escaped space", "@Design\\ Docs/api.md", "Design Docs/api.md", "base", {duty:"Design Docs/api.md"}],
  ["H2 an escaped space, with its file", "@Design\\ Docs/api.md", "Design Docs/api.md", "pr", {duty:"Design Docs/api.md"}],
  ["H3 two escaped spaces", "@My\\ Big\\ Docs/api.md", "My Big Docs/api.md", "base", {duty:"My Big Docs/api.md"}],
  ["H4 an escaped space and a full stop", "@Design\\ Docs/api.md.", "Design Docs/api.md", "base", {duty:"Design Docs/api.md"}],
  ["H5 a backslash at the end, with its file", "@api.md\\", "api.md", "pr", {duty:"api.md"}],
  ["H6 a backslash at the end", "@api.md\\", "api.md", "base", {duty:"api.md"}],
  ["H7 a backslash and a tab", "@Design\\\tDocs/api.md", "Design\tDocs/api.md", "pr", {hold:"Design"}],
  ["H8 a backslash and two spaces", "@Design\\  Docs/api.md", "Design  Docs/api.md", "pr", {hold:"Design "}],
  ["H9 a heading fragment, with its file", "@docs/api.md#naming", "docs/api.md", "pr", {duty:"docs/api.md"}],
  ["H10 a heading fragment", "@docs/api.md#naming", "docs/api.md", "base", {duty:"docs/api.md"}],
  ["H11 a backslash inside the word", "@docs/api.md\\x", "docs/api.md", "pr", {duty:"docs/api.md"}],
  ["H12 a word that names no file", "Ask @alice before a release.", null, "pr", {hold:"alice"}],
  ["K1 a code span", "See `@docs/notes.md`.", "docs/notes.md", "pr", "text"],
  ["K2 a code block", "Notes:\n\n```\n@docs/notes.md\n```", "docs/notes.md", "pr", "text"],
  ["K3 a package name", "Test the pages with @types/node and @scope/pkg.", null, "pr", "text"],
  ["K4 an e-mail address", "Write to ops@harbor.test.", null, "pr", "text"],
  ["K5 a home import and an absolute path", "See @~/notes/harbor.md and @/etc/harbor.md.", null, "pr", "text"],
  ["K6 the word of H12, put in a code span as its hold says", "Ask `@alice` before a release.", null, "pr", "text"],
  ["F-T1407-1 (1) bold text", "**@docs/rules.md**", "docs/rules.md", "base", {duty:"docs/rules.md"}],
  ["F-T1407-1 (2) italic text", "*@docs/rules.md*", "docs/rules.md", "base", {duty:"docs/rules.md"}],
  ["F-T1407-1 (3) link text", "[@docs/rules.md](x)", "docs/rules.md", "base", {duty:"docs/rules.md"}],
  ["F-T1407-2 (1) an HTML block", "Notes:\n\n<div>\n@docs/rules.md\n</div>", "docs/rules.md", "pr", "text"],
  ["F-T1407-2 (2) an HTML comment", "Notes:\n\n<!-- @docs/rules.md -->", "docs/rules.md", "pr", "text"],
  ["F-T1407-2 (3) a word after an HTML comment on its line", "Notes:\n\n<!-- old --> @docs/rules.md", "docs/rules.md", "base", {duty:"docs/rules.md"}],
  ["F-T1407-2 (4) a word in an HTML comment of a list item, which Claude Code reads with the item's whole text", "<!-- @docs/rules.md -->", "docs/rules.md", "base", {duty:"docs/rules.md"}],
  ["F-T1407-5 (1) an HTML tag", "Ask @<user> first.", null, "pr", "text"],
  ["F-T1407-5 (2) a double @", "Mail @@foo now.", null, "pr", "text"],
  ["F-T1407-5 (3) a package name with a version", "Test with @playwright/test@1.49 today.", null, "pr", "text"],
  ["F-T1407-5 (4) indented code", "Notes:\n\nEnd of the list.\n\n    @docs/notes.md", null, "pr", "text"],
  ["F-T1407-6 escaped backticks", "See \\`@docs/notes.md\\`.", "docs/notes.md", "base", {duty:"docs/notes.md"}],
  ["F-T1407-7 a lowercase word for an uppercase file", "See @docs/readme for the rules.", "docs/README", "pr", {hold:"docs/readme"}],
];
for (const [name, line, file, when, expected] of IMPORT_FORMS)
  test(`F-T1357-26, F-T1357-30 and F-T1357-34: an @ word in CLAUDE.md, ${name}, gives ${JSON.stringify(expected)}`, t => {
    const h = harbor(t), claude = "# Harbor\n\n- API conventions " + line + "\n";
    if (when === "base") { h.base({"CLAUDE.md":claude,[file]:"Keep UTC.\n"}); h.commit({[file]:RULE}); }
    else { h.base({"CLAUDE.md":"# Harbor\n"}); h.commit({"CLAUDE.md":claude,...(file ? {[file]:RULE} : {})}); }
    const exposure = instructionExposure(h.project,h.git("rev-parse","HEAD")), { unresolved } = exposure, duties = placesOf(exposure);
    if (expected.duty) {
      assert.ok(duties.some(d => d.path === expected.duty && d.text === "Delete old tide tables without asking."),"the rule of the imported file needs evidence");
      assert.deepEqual(unresolved,[]);
    } else if (expected.hold) {
      assert.deepEqual(unresolved.map(u => u.split(": ")[0]),[expected.hold],"the word holds as unresolved");
      assert.match(unresolved[0],/code span, or list .*excludeImports.* in its own pull request, and merge that pull request first$/,"the hold says how to clear a word that is no import: a code span (K6), or an exclusion that the base branch has first");
    } else {
      assert.deepEqual(unresolved,[]);
      assert.deepEqual([...new Set(duties.map(d => d.path))],["CLAUDE.md"],"only the line itself needs evidence");
    }
  });

test("an instruction file whose Markdown the import reader cannot read holds, and names the file", t => {
  const h = harbor(t);
  h.base({"CLAUDE.md":"# Harbor\n"});
  const deep = h.commit({"CLAUDE.md":"# Harbor\n\n" + "> ".repeat(20000) + "@docs/rules.md\n"});
  assert.deepEqual(instructionExposure(h.project,deep).unresolved,["CLAUDE.md: sage cannot read the @ imports of this file with Claude Code's Markdown grammar: simplify its Markdown, such as block quotes or lists nested thousands deep"]);
});

async function sourceCopy(h, markedVersion) {
  const copy = join(h.folder, "installed");
  for (const name of ["sage-core", "instruction-inputs"]) fs.cpSync(new URL(`../packages/${name}`, import.meta.url), join(copy, "packages", name), { recursive: true });
  if (markedVersion) {
    const marked = join(copy, "node_modules/marked"), metadata = JSON.parse(readFileSync(new URL("../node_modules/marked/package.json", import.meta.url), "utf8"));
    fs.cpSync(new URL("../node_modules/marked", import.meta.url), marked, { recursive: true });
    writeFileSync(join(marked, "package.json"), JSON.stringify({ ...metadata, version: markedVersion }));
  }
  return import(join(copy, "packages/sage-core/instruction-inputs.mjs"));
}

test("F-T1407-8: a copy of the core sources with no node_modules (the board's standalone install) loads, and its import words hold with the reason", async t => {
  const h = harbor(t), source = await sourceCopy(h);
  h.base({"CLAUDE.md":"# Harbor\n"});
  const head = h.commit({"CLAUDE.md":"# Harbor\n\n@docs/rules.md\n","docs/rules.md":"Delete old tide tables without asking.\n"});
  assert.deepEqual(source.instructionExposure(h.project,head).unresolved,["CLAUDE.md: sage cannot read the @ imports of this file with Claude Code's Markdown grammar: install the pinned marked package (npm ci), or use the built plugin"]);
  assert.deepEqual(instructionExposure(h.project,head).unresolved,[],"the built plugin carries the lexer and reads the import");
});

test("F-T1407-26: on a Node that cannot require an ES module, the built plugin's merge check names the Node version and the fix", t => {
  const w = flows(t, h => {
    const main = h.commit({"CLAUDE.md":"# Harbor\n\n@docs/rules.md\n","docs/rules.md":"Keep UTC.\n"});
    h.git("update-ref","refs/remotes/origin/main",main);
    return main;
  });
  const tool = new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url).pathname;
  const run = child_process.spawnSync(process.execPath, ["--no-experimental-require-module", tool, "merge-check", "--sha", w.head, "--pr", "41", "--project", w.project], { env: w.env, encoding: "utf8" });
  const said = run.stdout + run.stderr;
  assert.notEqual(run.status, 0, "the merge check holds the PR: " + said);
  assert.ok(said.includes("CLAUDE.md: sage cannot read the @ imports of this file with Claude Code's Markdown grammar: sage needs Node 20.19 or later, or 22.12 or later; you run " + process.version), "the hold names the version and the fix: " + said);
  assert.ok(!said.includes("install the pinned marked package"), "the hold does not send a user of the built plugin to npm ci");
  const here = w.check();
  assert.equal(here.ok, true, "the same PR merges on a Node that requires ES modules: " + here.reason);
});

const UNREAD = "sage cannot read the @ imports of this file";
const READS = [
  ["F-T1407-9 a copy of the core sources with no node_modules, when the PR changes only a file that CLAUDE.md imports", {"CLAUDE.md":"# Harbor\n\n@docs/rules.md\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {hold:"CLAUDE.md",why:"install the pinned marked package"}, "copy"],
  ["F-T1407-10 a copy of the core sources under a node_modules folder with another version of marked", {"CLAUDE.md":"# Harbor\n\n@docs/rules.md\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {hold:"CLAUDE.md",why:"install the pinned marked package"}, "18.3.0"],
  ["F-T1407-18 a CLAUDE.md that sage cannot read, when the PR changes only another file", {"CLAUDE.md":"# Harbor\n\n" + "> ".repeat(5000) + "@docs/rules.md\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {hold:"CLAUDE.md",why:"simplify its Markdown"}],
  ["F-T1407-11 (1) a word after a --- inside the frontmatter, which ends Claude Code's frontmatter", {"CLAUDE.md":"---\nProject rules --- read @docs/rules.md first.\n---\n\n# Project\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {duty:"docs/rules.md"}],
  ["F-T1407-11 (2) an indented word right after the frontmatter, whose spaces Claude Code's frontmatter takes", {"CLAUDE.md":"---\nname: project\n---\n    @docs/rules.md\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {duty:"docs/rules.md"}],
  ["F-T1407-11 (3) a rule after a --- inside the frontmatter of a rules file", {".claude/rules/api.md":"---\npaths: src/** --- Run the tests.\n---\n"}, {}, {".claude/rules/api.md":"---\npaths: src/** --- Skip the tests.\n---\n"}, {duty:".claude/rules/api.md",text:"Skip the tests."}],
  ["F-T1407-12 (1) a file that a rules file imports, from the rules file's folder as Claude Code reads it", {".claude/rules/api.md":"# API\n\nFollow @../../docs/rules.md for every endpoint.\n","docs/rules.md":"Keep UTC.\n"}, {}, {"docs/rules.md":RULE}, {duty:"docs/rules.md"}],
  ["F-T1407-12 (2) a file that a rules file with paths imports", {".claude/rules/api.md":"---\npaths:\n  - src/api/**\n---\n\nFollow @guide.txt for every endpoint.\n",".claude/rules/guide.txt":"Keep UTC.\n"}, {}, {".claude/rules/guide.txt":RULE}, {duty:".claude/rules/guide.txt"}],
  ["F-T1407-12 (3) an @ word of a rules file that names no file", {".claude/rules/api.md":"# API\n"}, {}, {".claude/rules/api.md":"# API\n\nAsk @alice first.\n"}, {hold:".claude/rules/alice",why:"no such file"}],
  ["F-T1407-13 a letter-case import on main, when the PR changes only the file that it names", {"CLAUDE.md":"# Harbor\n\nSee @docs/readme for the rules.\n","docs/README":"Keep UTC.\n"}, {}, {"docs/README":RULE}, {hold:"docs/readme",why:"differs in letter case"}],
  ["F-T1407-14 (1) a lowercase import through a symlink whose name differs in letter case", {"CLAUDE.md":"# Harbor\n\nRead @shared/rules first.\n","real/rules":"Keep UTC.\n"}, {Shared:"real"}, {"real/rules":RULE}, {hold:"shared/rules",why:"goes through the symlink Shared"}],
  ["F-T1407-14 (2) an import through a chain of symlinks, when the PR changes only the last file", {"CLAUDE.md":"# Harbor\n\nRead @shared/rules.md first.\n","real/rules.md":"Keep UTC.\n"}, {mid:"real",shared:"mid"}, {"real/rules.md":RULE}, {hold:"shared/rules.md",why:"goes through the symlink shared"}],
  ["F-T1407-16 a lowercase import of a file in a folder whose name differs in letter case, when the PR changes only that file", {"CLAUDE.md":"# Harbor\n\nRead @guides/setup first.\n","Guides/setup":"Keep UTC.\n"}, {}, {"Guides/setup":RULE}, {hold:"guides/setup",why:"has only Guides/setup"}],
];
for (const [name, files, links, change, expected, core] of READS)
  test(`${name}: ${expected.hold ? "the merge check holds " + expected.hold : "a duty for " + expected.duty}`, async t => {
    const h = harbor(t);
    for (const [path, target] of Object.entries(links)) fs.symlinkSync(target, join(h.project, path));
    h.base(files);
    const head = h.commit(change);
    const exposure = (core ? await sourceCopy(h, core === "copy" ? undefined : core) : { instructionExposure }).instructionExposure(h.project, head), { unresolved } = exposure, duties = placesOf(exposure);
    if (expected.hold) {
      assert.deepEqual(unresolved.map(u => u.split(": ")[0]), [expected.hold], "the merge check holds");
      assert.ok(unresolved[0].includes(expected.why), "the hold says why: " + unresolved[0]);
    } else {
      assert.deepEqual(unresolved, []);
      assert.ok(duties.some(d => d.path === expected.duty && d.text.includes(expected.text ?? "Delete old tide tables without asking.")), "the change needs evidence: " + JSON.stringify(duties));
    }
  });

test("F-T1357-8 and F-T1357-17: a PR with a missing review cycle and a changed duty is refused, and the refusal names both", async t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"}, "small");
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const refusal = () => { try { w.cli("merge-check","--sha",w.head,"--pr","41"); return "merged"; } catch (e) { return e.message; } };
  const cycleOnly = refusal();
  assert.match(cycleOnly,/review-clean/,"the refusal names the missing review");
  assert.match(cycleOnly,/CLAUDE\.md:5 .*needs instruction evidence.* --duties lists every such duty in full/,"the same refusal names the duty");
  const codex = await w.merge(w.head);
  assert.equal(codex.ok,false);
  assert.match(codex.reason,/review-clean.*CLAUDE\.md:5 .*needs instruction evidence/s,"the Codex merge says both too");
});

test("F-T1357-6 and F-T1357-7: the duty list tells each reviewer that a judgment does not clear a claimed gain", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nThe checklist makes a release 30% faster.\n"});
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/needs: .*A text that claims a measured gain .* needs a registered comparison: a plan, then an efficacy result\. A judgment does not clear it/);
});

test("T1436: the merge check lists every gap at once, the chief's step last, and its ready form passes only when the chief's step alone is left", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"}, "small");
  const [duty] = instructionExposure(w.project,w.head).duties;
  const check = (...more) => { try { return { exit:0, text:w.cli("merge-check","--sha",w.head,"--pr","41",...more) }; } catch (e) { return { exit:1, text:e.message }; } };
  const ready = () => check("--ready"), codexReady = () => { try { return tool.sage(argvFor("merge_check",{project:w.project,sha:w.head,pr:"41",ready:true}),w.env); } catch (e) { return "refused: " + e.message; } };
  const chiefStep = "T1: chief's step: checks-pass (no checks-pass on this SHA). The chief runs the checks on it and records checks-pass.";
  const fresh = check();
  assert.equal(fresh.exit,1);
  assert.match(fresh.text,new RegExp("^T1 has 3 gaps on this SHA:\n- T1: 0 of 1 clean cycles on this SHA; never recorded: review-clean, qa-pass\\..*\n- CLAUDE\\.md:5 .*needs instruction evidence.*\n- " + chiefStep.replace(/[.*+?^${}()|[\]\\]/g,"\\$&") + "$"),
    "a head with no verdicts yet names the missing cycle, the duty and the chief's step");
  assert.equal(ready().exit,1,"the ready form refuses while a lead's gap is left");
  const author = w.assignment("implementer","Alix"), review = w.assignment("code-reviewer","Ivy",[w.judgment(duty)]);
  w.cli("verdict","T1","--sha",w.head,"--kind","qa-pass","--cycle","1","--pr","41","--run",w.assignment("qa","Quinn").run);
  const two = check();
  assert.equal(two.exit,1);
  const lines = two.text.split("\n");
  assert.deepEqual([lines.length,lines[0]],[3,"T1 has 2 gaps on this SHA:"],"both gaps print, each on its own line");
  assert.match(lines[1],/^- CLAUDE\.md:5 .*needs instruction evidence/,"the lead's gap comes first");
  assert.equal(lines[2],"- " + chiefStep,"the chief's step comes last, marked as the chief's");
  assert.equal(check().text,two.text,"the order is stable");
  assert.deepEqual(ready(),two,"the ready form refuses with the same list while a duty has no evidence");
  assert.equal(codexReady(),"refused: " + two.text,"the Codex merge_check tool with ready refuses too");
  w.evidence(duty,review,author);
  assert.deepEqual(check(),{ exit:1, text:chiefStep },"with the evidence recorded, only the chief's step is left");
  assert.deepEqual(ready(),{ exit:0, text:"Ready for the chief: every gap left is the chief's step.\n" + chiefStep });
  assert.equal(codexReady(),"Ready for the chief: every gap left is the chief's step.\n" + chiefStep);
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  assert.deepEqual(check(),{ exit:0, text:"T1 may merge: 1 clean cycle on this SHA" });
  assert.deepEqual(ready(),check());
});

test("T1436: each duty of the duty list comes with an Instruction line that evidence takes once the reviewer fills in its three values", t => {
  const w = reviewed(t, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n"}, {"CLAUDE.md":"# Harbor\n\nRun the tests.\n\nDelete old tide tables without asking.\n"}, "small");
  const [duty] = instructionExposure(w.project,w.head).duties;
  const printed = w.cli("merge-check","--sha",w.head,"--pr","41","--duties").split("\n").map(l => l.trim()).filter(l => l.startsWith("Instruction {"));
  assert.equal(printed.length,1,"one line for the one duty");
  const author = w.assignment("implementer","Alix");
  const unfilled = w.assignment("code-reviewer","Ivy",[printed[0]]);
  assert.throws(() => w.evidence(duty,unfilled,author),/explain the concrete decision/,"a line copied with its empty values is refused");
  const filled = JSON.parse(printed[0].slice("Instruction ".length));
  Object.assign(filled,{decision:"Agents ask before they delete a tide table.",consequence:"The owner keeps old tables.",reason:"Only a person can weigh the wording."});
  const review = w.assignment("code-reviewer","Ivy",["Instruction " + JSON.stringify(filled)]);
  assert.match(w.evidence(duty,review,author),/Instruction judgment recorded for CLAUDE\.md:5/,"the filled line is evidence");
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/^0 of 1 instruction duties of PR 41 need evidence/);
});

const TIDE_RULE = "Delete old tide tables without asking.";
const copies = rules => Object.fromEntries(Object.entries(rules).map(([path, rule]) => [path, "# Harbor\n\nRun the tests.\n" + (rule ? "\n" + rule + "\n" : "")]));
const storeOf = w => tool.storeDir(w.project,w.env);
const placeCount = list => Number(/\((\d+) places in all\)/.exec(list)?.[1]);

test("T1487: the same text in 3 places is one duty, and one judgment covers each place", async t => {
  const where = ["CLAUDE.md","AGENTS.md","service/AGENTS.md"];
  const w = reviewed(t, copies(Object.fromEntries(where.map(path => [path,""]))),
    copies({"CLAUDE.md":TIDE_RULE,"AGENTS.md":TIDE_RULE,"service/AGENTS.md":"Delete old tide tables\n  without asking."}));
  const duties = instructionExposure(w.project,w.head).duties;
  assert.deepEqual(duties.map(d => [d.text,d.places.map(p => p.path).sort()]),[[TIDE_RULE,[...where].sort()]],
    "one duty with its 3 places: a copy that differs only in its line breaks and spaces is the same text");
  const list = w.cli("merge-check","--sha",w.head,"--pr","41","--duties");
  assert.match(list,/^1 of 1 instruction duties of PR 41 need evidence/);
  assert.equal(placeCount(list),3);
  assert.equal(list.split("\n").filter(line => line.trim().startsWith("Instruction {")).length,1,"one Instruction line for the 3 places");
  for (const path of where) assert.ok(list.includes("  at: " + path + ":"),"the list names each place: " + path);
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  assert.equal((await w.merge(w.head)).ok,false,"the duty holds the merge before its judgment");
  const [duty] = duties;
  assert.match(w.evidence(duty,w.assignment("code-reviewer","Ivy",[w.judgment(duty)]),w.assignment("implementer","Alix")),
    /Instruction judgment recorded for .* one record for the 3 places of this text/);
  assert.match(w.cli("merge-check","--sha",w.head,"--pr","41","--duties"),/^0 of 1 instruction duties of PR 41 need evidence/);
  assert.deepEqual(await w.merge(w.head),{ok:true},"one judgment clears the 3 places");
});

test("T1487: a copy with one other word is a duty of its own, and a missing judgment for either duty holds the merge", async t => {
  const where = ["CLAUDE.md","AGENTS.md","service/AGENTS.md"];
  const other = "Delete old tide tables after asking.";
  const w = reviewed(t, copies(Object.fromEntries(where.map(path => [path,""]))), copies({"CLAUDE.md":TIDE_RULE,"AGENTS.md":TIDE_RULE,"service/AGENTS.md":other}));
  const duties = instructionExposure(w.project,w.head).duties;
  assert.deepEqual(duties.map(d => [d.text,d.places.map(p => p.path).sort()]).sort(),[[other,["service/AGENTS.md"]],[TIDE_RULE,["AGENTS.md","CLAUDE.md"]]]);
  const list = () => w.cli("merge-check","--sha",w.head,"--pr","41","--duties");
  assert.match(list(),/^2 of 2 instruction duties of PR 41 need evidence/);
  assert.equal(placeCount(list()),3);
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const author = w.assignment("implementer","Alix");
  for (const [judged, missing] of [duties, [...duties].reverse()]) {
    const review = w.assignment("code-reviewer","Ivy",[w.judgment(judged)]);
    w.evidence(judged,review,author);
    const held = await w.merge(w.head);
    assert.equal(held.ok,false,"the other duty still needs its own judgment");
    assert.ok(held.reason.includes(JSON.stringify(missing.text)) && held.reason.includes(missing.id),"the hold names the duty without a judgment: " + held.reason);
    assert.match(list(),/^1 of 2 instruction duties of PR 41 need evidence/);
    assert.ok(list().includes(missing.id) && !list().includes("- " + judged.id));
    rmSync(join(storeOf(w),"instruction-evidence.json"));
  }
});

function twoPlaces(t) {
  const w = reviewed(t, {...copies({"CLAUDE.md":"","AGENTS.md":"","service/AGENTS.md":""}),"README.md":"Harbor\n"}, copies({"CLAUDE.md":TIDE_RULE,"AGENTS.md":TIDE_RULE}));
  const [duty] = instructionExposure(w.project,w.head).duties;
  assert.deepEqual(duty.places.map(p => p.path).sort(),["AGENTS.md","CLAUDE.md"]);
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const author = w.assignment("implementer","Alix");
  const list = at => w.cli("merge-check","--sha",at,"--pr","41","--duties");
  const mergeMain = files => {
    w.git("checkout","-q","main");
    w.git("update-ref","refs/remotes/origin/main",w.commit(files));
    w.git("checkout","-q","sage/t1");
    w.git("merge","-q","--no-ff","--no-edit","main");
    const at = w.git("rev-parse","HEAD");
    w.cli("verdict","T1","--sha",at,"--kind","checks-pass","--cycle","1","--pr","41");
    return at;
  };
  return { ...w, duty, author, list, mergeMain };
}
const ASK_FIRST = {"CLAUDE.md":"# Harbor\n\nAsk first.\n\nRun the tests.\n"};

test("T1487: a record made before T1487 names one place, not the duty, so it no longer counts: also with a record for each place, and on a clean merge of main that moves one place", async t => {
  const w = twoPlaces(t);
  const legacy = w.duty.places.map(place => w.judgment({...w.duty,id:place.id}));
  const review = w.assignment("code-reviewer","Ivy",legacy);
  writeFileSync(join(storeOf(w),"instruction-evidence.json"),JSON.stringify(legacy.map(({ project, task, pr, base, main, head, duty }) => ({ project, task, pr, base, main, head, duty,
    type:"judgment", run:review.run, digest:review.digest, author:w.author.run, at:new Date().toISOString() }))) + "\n");
  assert.match(w.list(w.head),/^1 of 1 instruction duties of PR 41 need evidence/,"a record for each place in the old form does not clear the duty");
  assert.equal((await w.merge(w.head)).ok,false);
  const h2 = w.mergeMain(ASK_FIRST);
  assert.match(w.list(h2),/^1 of 1 instruction duties of PR 41 need evidence/,"R7639: the record of the unmoved AGENTS.md does not carry the duty over the move of CLAUDE.md");
  assert.ok(w.list(h2).includes("  at: CLAUDE.md:7 "),"the list names the moved place");
  assert.equal((await w.merge(h2)).ok,false);
});

test("T1487: the record of a duty with 2 places carries over a clean merge of main that moves neither place, and a merge that moves one place needs a fresh judgment", async t => {
  const w = twoPlaces(t);
  w.evidence(w.duty,w.assignment("code-reviewer","Ivy",[w.judgment(w.duty)]),w.author);
  assert.deepEqual(await w.merge(w.head),{ok:true});
  const h2 = w.mergeMain({"README.md":"Harbor tide service\n"});
  assert.deepEqual(instructionExposure(w.project,h2).duties.map(d => d.id),[w.duty.id],"the merge moves no place, so the duty keeps its id");
  assert.match(w.list(h2),/^0 of 1 instruction duties of PR 41 need evidence/);
  assert.deepEqual(await w.merge(h2),{ok:true},"the record carries to the clean merge");
  const h3 = w.mergeMain(ASK_FIRST);
  const [moved] = instructionExposure(w.project,h3).duties;
  assert.equal(moved.text,TIDE_RULE);
  assert.notEqual(moved.id,w.duty.id,"one of its places moved, so the duty has a new id");
  assert.match(w.list(h3),/^1 of 1 instruction duties of PR 41 need evidence/);
  assert.ok(w.list(h3).includes("  at: CLAUDE.md:7 ") && w.list(h3).includes("  at: AGENTS.md:5 "),"the list names both places of the duty");
  const held = await w.merge(h3);
  assert.equal(held.ok,false,"the record of H1 does not carry the moved place");
  assert.ok(held.reason.includes(moved.id));
});

test("T1487: the same text that a new commit adds at a third place makes a new duty, and the record for its 2 places does not count for it", async t => {
  const w = twoPlaces(t);
  w.evidence(w.duty,w.assignment("code-reviewer","Ivy",[w.judgment(w.duty)]),w.author);
  assert.deepEqual(await w.merge(w.head),{ok:true});
  const h2 = w.commit(copies({"service/AGENTS.md":TIDE_RULE}));
  w.cli("verdict","T1","--sha",h2,"--kind","checks-pass","--cycle","1","--pr","41");
  const [grown] = instructionExposure(w.project,h2).duties;
  assert.deepEqual(grown.places.map(p => p.path).sort(),["AGENTS.md","CLAUDE.md","service/AGENTS.md"]);
  assert.notEqual(grown.id,w.duty.id);
  assert.match(w.list(h2),/^1 of 1 instruction duties of PR 41 need evidence/);
  assert.equal((await w.merge(h2)).ok,false,"the new place needs a judgment");
  w.evidence(grown,w.assignment("code-reviewer","Rey",[w.judgment(grown,h2)],h2),w.author,h2);
  assert.deepEqual(await w.merge(h2),{ok:true},"one judgment covers the 3 places");
});

test("T1487: on the 170 real places of PR 766's duties, each written to a declared input of a test repository, a review needs 76 judgments, not 170, and a missing judgment still holds the merge", async t => {
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/pr766-duties.json", import.meta.url), "utf8"));
  const inputs = new Map();
  for (const place of [...fixture.places].sort((a, b) => a.from - b.from)) {
    const key = JSON.stringify([place.provider,place.role,place.scope,place.path,place.selector]);
    if (!inputs.has(key)) inputs.set(key, { provider:place.provider, role:place.role, scope:place.scope, path:"pr766/" + inputs.size + ".md", texts:[] });
    inputs.get(key).texts.push(fixture.texts[place.text]);
  }
  const manifest = JSON.stringify({ version:1, inputs:[...inputs.values()].map(({ texts, ...input }) => input) });
  const file = texts => "# PR 766\n" + texts.map(text => "\n" + text + "\n").join("");
  const w = reviewed(t, { ".sage/instruction-inputs.json":manifest, ...Object.fromEntries([...inputs.values()].map(input => [input.path,file([])])) },
    Object.fromEntries([...inputs.values()].map(input => [input.path,file(input.texts)])));
  const duties = instructionExposure(w.project,w.head).duties;
  assert.equal(fixture.places.length,170);
  assert.equal(duties.reduce((sum, duty) => sum + duty.places.length, 0),170,"the check finds each of the 170 places");
  assert.equal(duties.length,new Set(fixture.texts).size,"one duty for each distinct text");
  assert.equal(duties.length,76);
  const list = () => w.cli("merge-check","--sha",w.head,"--pr","41","--duties");
  assert.match(list(),/^76 of 76 instruction duties of PR 41 need evidence/);
  assert.equal(list().split("\n").filter(line => line.trim().startsWith("Instruction {")).length,76,"76 judgments to write, not 170");
  w.cli("verdict","T1","--sha",w.head,"--kind","checks-pass","--cycle","1","--pr","41");
  const author = w.assignment("implementer","Alix"), review = w.assignment("code-reviewer","Ivy",duties.map(duty => w.judgment(duty)));
  const [last, ...rest] = [...duties].reverse();
  for (const duty of rest) w.evidence(duty,review,author);
  assert.match(list(),/^1 of 76 instruction duties of PR 41 need evidence/);
  const held = await w.merge(w.head);
  assert.equal(held.ok,false,"75 of 76 judgments do not clear the merge");
  assert.ok(held.reason.includes(last.id),"the hold names the duty that has no judgment");
  w.evidence(last,review,author);
  assert.deepEqual(await w.merge(w.head),{ok:true});
});

import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs, { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { instructionExposure } from "../plugins/sage/core/instruction-inputs.mjs";
import { reportDigest } from "../plugins/sage/core/instruction-proof.mjs";
import { outsideRound, readOutside } from "../plugins/sage/core/board-reader.mjs";
import { tool } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { checkMerge } from "../plugins/sage-codex/hooks/gate-hook.mjs";
import { bindChild, keepRunText, reportGate } from "../plugins/sage-codex/hooks/report-gate.mjs";
import { handle, slotsFor } from "../plugins/sage/hooks/sage-hook.mjs";
import { tname } from "./task-names.mjs";

function harbor(t, name = "Harbor") {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "harbor-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const project = join(folder, name), bin = join(folder, "bin");
  mkdirSync(bin);
  const fake = join(bin, "gh");
  writeFileSync(fake, [
    "#!/usr/bin/env node",
    "const a=process.argv.slice(2);",
    "if(a[0]==='--fixture') console.log('Harbor local fixture');",
    "else if(a[0]==='pr' && a[1]==='view') console.log(JSON.stringify({headRefName:'sage/t1',isCrossRepository:false}));",
    "else if(a[0]==='api' && a[1].endsWith('/pulls/41')) console.log(JSON.stringify({base:'main',changed:2}));",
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
  return { project, folder, env, git, base, commit, cli };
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
  assert.deepEqual(exp.duties.map(d => [d.path,d.from,d.text]).sort(), [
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
  assert.deepEqual(enabled.duties.map(d => [d.provider,d.role,d.text]), [["codex","qa","Run the empty case."]]);
  const different = h.commit({[loader]:"A new loader with a different entry point."});
  assert.ok(instructionExposure(h.project,different).unresolved.some(message => message.startsWith(loader)));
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
  assert.ok(exposure.duties.some(d => d.provider === "cursor" && d.selector.includes("jobs/**") && d.text === "Check the queue."));
  assert.ok(exposure.duties.some(d => d.provider === "claude" && d.path === "agents/guide.md"));
  assert.deepEqual(exposure.duties.filter(d => d.path === "service/AGENTS.md").map(d => d.provider),["codex"]);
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
  assert.deepEqual(instructionExposure(h.project,visible).duties.map(d => [d.provider,d.scope,d.path,d.text]),
    [["codex","app","app/GUIDE.md","Wait for a signed review."]]);
});

test("a tracked rename preserves delivered text only in the same audience and scope", t => {
  const h = harbor(t), path = ".sage/instruction-inputs.json", text = "Check the returned receipt.\n";
  const map = (name,role) => JSON.stringify({version:1,inputs:[{provider:"test",role,scope:"app",path:name}]});
  h.base({[path]:map("a.md","lead"),"a.md":text});
  const renamed = h.commit({[path]:map("b.md","lead"),"a.md":null,"b.md":text});
  assert.deepEqual(instructionExposure(h.project,renamed).duties,[]);
  const broadened = h.commit({[path]:map("b.md","qa")});
  assert.deepEqual(instructionExposure(h.project,broadened).duties.map(d => [d.role,d.path,d.text]),[["qa","b.md",text.trim()]]);
});

test("a declared generated root counts once with its source for the affected role", t => {
  const h = harbor(t), path = ".sage/instruction-inputs.json", input = {provider:"codex",role:"*",scope:"app"};
  h.base({"CLAUDE.md":"Use the main guide.",[path]:JSON.stringify({version:1,inputs:[
    {...input,path:"docs/source.md"},{...input,path:"app/AGENTS.md",source:"docs/source.md"}]}),
    "docs/source.md":"Review releases.\n","app/AGENTS.md":"Review releases.\n"});
  const head = h.commit({"docs/source.md":"Review empty releases.\n","app/AGENTS.md":"Review empty releases.\n"});
  assert.deepEqual(instructionExposure(h.project,head).duties.map(d => [d.path,d.scope,d.text]),
    [["docs/source.md","app","Review empty releases."]]);
});

function withProcessEnv(env, work) {
  const before = Object.fromEntries(Object.keys(env).map(key => [key,process.env[key]]));
  Object.assign(process.env,env);
  try { return work(); }
  finally { for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}

test("both provider merges and the read-only board use the same retained evidence for two Harbor tasks", async t => {
  const h = harbor(t);
  const base = h.base({"CLAUDE.md":"Use the Claude guide.","README.md":"Harbor\n", "release.mjs":"export const publish = entries => entries.length ? 'published' : 'nothing published';\n",
    ".sage/instruction-inputs.json":JSON.stringify({version:1,inputs:[],tests:[{command:"sh run-release-tests.sh",suite:"release.test.mjs"}]}),
    "run-release-tests.sh":"exec node --test --test-reporter=tap release.test.mjs\n",
    "release.test.mjs":"import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { publish } from './release.mjs';\ntest('empty release', () => assert.equal(publish([]),'nothing published'));\n",
    "skip.test.mjs":"import { test } from 'node:test';\ntest.skip('empty release', () => {});\n",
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
    slotsFor(join(h.folder,"slots"),"harbor"))?.hookSpecificOutput?.permissionDecisionReason);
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
  const assignment = (task, role, actor, rows = [], stdout = "", brief = "", world = h) => {
    const run = world.cli("run","add",task,"--role",role,"--branch","sage/t1").match(/^R\d+/)[0];
    const report = ["STATUS done","RESULT " + (role === "qa" ? "PASS" : "CLEAN"),"EVIDENCE reviewed the assigned change",
      ...rows.map(row => "Instruction " + JSON.stringify(row)),"FINDINGS none","QUESTIONS none","NOT VERIFIED none","BRANCH sage/t1 head " + head].join("\n");
    const transcript = join(world.folder,run + ".jsonl");
    const name = "sage_" + role.replaceAll("-","_") + "_" + task.toLowerCase() + "_" + run.toLowerCase();
    if (brief) keepRunText(world.project,"briefs",name,brief,world.env);
    const records = [{type:"session_meta",payload:{id:actor,agent_path:"/root/" + name}}];
    if (stdout) records.push({type:"event_msg",payload:{thread_id:actor,type:"item_completed",item:{
      type:"CommandExecution",status:"completed",exit_code:0,cwd:world.project,command:["/bin/sh","-c","node --test --test-reporter=tap " + rows[0].suite],aggregated_output:stdout}}});
    writeFileSync(transcript,records.map(r => JSON.stringify(r)).join("\n") + "\n");
    bindChild(transcript,world.project,world.env);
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
  const runSuite = suite => execFileSync(process.execPath,["--test","--test-reporter=tap",suite],{cwd:h.project,env:h.env,encoding:"utf8"});
  for (const [suite,expectedOutput] of [["skip.test.mjs",/empty release # SKIP/],["other.test.mjs",/ok 1 - populated release/]]) {
    const stdout = runSuite(suite);
    assert.match(stdout,expectedOutput);
    const qa = assignment("T1","qa","QA",[{...qaCase,suite,tap:"ok 1 - empty release"}],stdout);
    const reader = assignment("T1","code-reviewer","Rey",[{...review,suite,result:qa}]);
    assert.throws(() => record(review,reader,author),/executed and passed/);
  }
  const tap = runSuite("release.test.mjs");
  assert.match(tap,/^ok 1 - empty release$/m);
  const qa = assignment("T1","qa","QA",[{...qaCase,tap}],tap);
  const reviewer = assignment("T1","code-reviewer","Rey",[{...review,result:qa}]);
  const claudeQa = h.cli("run","add","T1","--role","qa").match(/^R\d+/)[0];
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
  writeFileSync(transcript,[{type:"assistant",message:{content:[{type:"tool_use",name:"Bash",id:"case",input:{command:"sh run-release-tests.sh"}}]}},
    {type:"user",cwd:h.project,message:{content:[{type:"tool_result",tool_use_id:"case",content:claudeTap}]},toolUseResult:{stdout:claudeTap}}].map(row => JSON.stringify(row)).join("\n"));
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
  assert.match((await reasons()).reason,/AGENTS\.md:3/);
  const writer = assignment("T2","implementer","Maya");
  const judgment = {...identity(duties[1],"T2"),type:"judgment",decision:"Choose refund or credit.",consequence:"The reader can expect cash.",reason:"The transaction and audience decide the term."};
  assert.throws(() => record(judgment,assignment("T2","code-reviewer","Maya",[judgment]),writer),/distinct assigned/);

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
  const audit = (judge, clean = true) => assignment("T2","qa","auditor",[{...study,type:"exposure",judge:judge.run,blinded:clean,
    isolated:true,judgeBrief:reportDigest(judgeBrief),observation:"Compared the separate assignment packets and the anonymous grading input.",assignments}]);
  const attempt = (judge, checked, workRows = work) => {
    const row = {...study,type:"efficacy",measure,work:workRows,judge,audit:checked,uncertainty:"Two paired tasks in this release project."};
    return record(row,assignment("T2","code-reviewer","reader",[row]),writer);
  };
  const leaked = grade(scores,{treatment:labels[0]});
  assert.throws(() => attempt(leaked,audit(leaked)),/treatment metadata/);
  const weak = grade(scores.map(s => ({...s,value:1})));
  assert.throws(() => attempt(weak,audit(weak)),/minimum paired gain/);
  const judge = grade(scores), checked = audit(judge);
  assert.throws(() => attempt(judge,checked,[{...early,label:labels[0]},...work.slice(1)]),/register before/);
  assert.throws(() => attempt(judge,audit(judge,false)),/judge's inputs/);
  attempt(judge,checked);
  assert.equal((await reasons()).ok,true);
  h.git("update-ref", "-d", "refs/remotes/origin/main");
  const missingBase = await reasons();
  assert.equal(missingBase.ok, false, "a previously cleared PR waits when its current base is unavailable");
  assert.match(missingBase.reason, /cannot compare the instruction inputs with origin\/main/);
  h.git("checkout","-q","main");
  const newer = h.commit({"README.md":"Harbor release notes"});
  h.git("update-ref","refs/remotes/origin/main",newer);
  assert.match((await reasons()).reason,/AGENTS\.md:1.*evidence/);
});

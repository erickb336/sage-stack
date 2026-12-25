import { tempDir } from "./test-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./build.mjs";
import { START_LIMITS, startText } from "./start-text.mjs";

const copyPlugin = (folder, plugin = "sage") => {
  cpSync(join(ROOT, "plugins", plugin), folder, { recursive: true });
  return folder;
};

test("T1109: the start text sizes are the same at a short and a very long checkout path", async (t) => {
  const dir = tempDir("sage-start-", t);
  const short = copyPlugin(join(dir, "s"));
  const long = copyPlugin(join(dir, ...Array.from({ length: 12 }, (_, i) => `a-very-long-checkout-folder-${i}`), "plugins", "sage"));
  assert.ok(long.length > 200, `the long path has ${long.length} characters`);

  const { chiefText } = await import(pathToFileURL(join(long, "hooks/sage-hook.mjs")).href);
  assert.equal(chiefText().split(long).length - 1, 2, "the hook's own chief text still names the long plugin folder, twice");

  for (const role of Object.keys(START_LIMITS)) {
    assert.equal((await startText(role, long)).bytes, (await startText(role, short)).bytes, `${role}: the same size at both paths`);
  }

  appendFileSync(join(long, "skills/sage/SKILL.md"), "x".repeat(100));
  assert.equal((await startText("chief-of-staff", long)).bytes, (await startText("chief-of-staff", short)).bytes + 100, "the measure reads the plugin copy that it is given");
});

test("T1616: a chief whose start text is cut still sees the order to read all of it", async (t) => {
  const dir = tempDir("sage-cut-", t);
  const deep = join(dir, ...Array.from({ length: 4 }, (_, i) => `${i}-${"long-folder-".repeat(15)}`));
  const order = "When this text is cut, read all of it from the file that the app names, before any other work.";
  for (const [plugin, hook] of [["sage", "sage-hook.mjs"], ["sage-codex", "sage-codex-hook.mjs"]]) {
    const folder = copyPlugin(join(deep, plugin), plugin);
    const text = (await import(pathToFileURL(join(folder, "hooks", hook)).href)).chiefText();
    const start = text.indexOf(order), end = start + order.length, path = text.indexOf(folder);
    assert.ok(path > 0 && folder.length > 700, `${plugin}: the text names its long folder`);
    assert.ok(start >= 0 && end <= 2000, `${plugin}: the order is whole in the 2,000 characters of the preview, not at ${start}`);
    assert.ok(end < path, `${plugin}: the order stands before the first path, which can be any length`);
  }
});

test("T1195: each helper role starts without the tools that it never uses, and keeps its skills", async () => {
  const { readFileSync, readdirSync, existsSync } = await import("node:fs");
  const agents = join(ROOT, "plugins/sage/agents");
  const roles = readdirSync(agents).map((file) => file.replace(/\.md$/, "")).filter((role) => !["chief-of-staff", "lead"].includes(role));
  assert.equal(roles.length, 10, "ten helper roles");
  const walkers = [];
  for (const role of roles) {
    const [head, body] = readFileSync(join(agents, `${role}.md`), "utf8").split("\n---\n");
    const denied = (/^disallowedTools: (.*)$/m.exec(head)?.[1] ?? "").split(/,\s*/);
    for (const tool of ["Agent", "SendMessage"]) assert.ok(denied.includes(tool), `${role} starts without ${tool}: only a lead starts an agent, and no helper sends a message`);
    const walksSimulator = /\bsimulator\b/i.test(body);
    if (walksSimulator) walkers.push(role);
    assert.equal(denied.includes("mcp__*"), !walksSimulator, `${role}: MCP tools are denied exactly when the role text does not ask for the simulator, which only a host MCP tool can tap`);
    assert.equal(denied.includes("Skill"), denied.includes("Edit"), `${role}: a read-only role has its principles preloaded, so Skill and its long skill list are denied exactly when the role is read-only`);
    assert.ok(!denied.includes("Bash") && !denied.includes("Read"), `${role} keeps Bash and Read`);
    for (const skill of head.match(/^ {2}- sage:(.+)$/gm) ?? []) {
      assert.ok(existsSync(join(ROOT, "plugins/sage/skills", skill.replace(/^ {2}- sage:/, ""), "SKILL.md")), `${role}: its skill ${skill.trim()} is in the plugin`);
    }
  }
  assert.deepEqual(walkers.sort(), ["qa", "ux-reviewer"], "qa and the ux review walk screens in the simulator");
});


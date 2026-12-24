import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";

const SETUP = join(ROOT, "packages/sage-core/references/cloud-access-aws.sh");
const FAKE = join(ROOT, "scripts/fixtures/fake-aws/aws.mjs");
const NAME = "sample-shop-read", RUN = ["sample-shop", "us-east-1"], CHANGES = /^iam (create|put|delete)/;
const READS = ["logs:DescribeLogGroups", "logs:DescribeLogStreams", "logs:GetLogGroupFields", "logs:GetLogRecord", "logs:GetLogEvents", "logs:FilterLogEvents", "logs:StartQuery", "logs:StopQuery", "logs:GetQueryResults",
  "cloudwatch:DescribeAlarms", "cloudwatch:DescribeAlarmHistory", "cloudwatch:ListMetrics", "cloudwatch:GetMetricData", "cloudwatch:GetMetricStatistics"];

function world(t, cloud = {}, local = {}) {
  const dir = tempDir("sage-cloud-access-", t), bin = join(dir, "bin"), home = join(dir, "home");
  for (const d of [bin, home]) mkdirSync(d);
  writeFileSync(join(bin, "aws"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(bin, "sleep"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(dir, "cloud.json"), JSON.stringify({ account: "111122223333", user: null, policy: null, keys: [], made: 0, ...cloud }));
  writeFileSync(join(dir, "local.json"), JSON.stringify(local));
  const json = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const start = (extra, options = {}) => spawn("/bin/bash", [SETUP, ...(options.args ?? RUN)], {
    cwd: dir, detached: true, stdio: ["pipe", "pipe", "pipe"],
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: dir, FAKE_AWS: dir, AWS_PROFILE: "another-project", AWS_ACCESS_KEY_ID: "AKIAOTHER", ...extra },
  });
  async function run({ answer = "yes\n", env = {}, args, stopAt, signal = "SIGINT" } = {}) {
    for (const f of ["calls.jsonl", "hangs"]) rmSync(join(dir, f), { force: true });
    const child = start({ ...env, ...(stopAt && stopAt !== "question" ? { FAKE_AWS_HANG: stopAt } : {}) }, { args });
    let out = "", stopped = false;
    const stop = () => { if (!stopped) { stopped = true; process.kill(-child.pid, signal); } };
    const watch = stopAt && setInterval(() => { if (stopAt === "question" ? out.includes("Type yes") : existsSync(join(dir, "hangs"))) stop(); }, 10);
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
    child.stdin.on("error", () => {});
    if (stopAt !== "question") child.stdin.end(answer);
    const code = await new Promise((done) => child.on("close", done));
    clearInterval(watch);
    const calls = existsSync(join(dir, "calls.jsonl")) ? readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    return { code, out, calls, steps: calls.map((c) => c.step), stopped, cloud: json("cloud.json"), local: json("local.json") };
  }
  return { run };
}

function assertClean(r, what) {
  const temp = r.calls.find((c) => c.temp)?.temp;
  assert.ok(temp, `${what}: the sign-in used a temporary folder`);
  assert.equal(existsSync(temp), false, `${what}: the temporary folder is gone`);
  assert.equal(r.steps.at(-1), "logout", `${what}: the last call signs out`);
  assert.ok(!r.out.includes("SECRET-"), `${what}: the output shows no secret`);
  assert.ok(!JSON.stringify(r.calls.map((c) => c.args)).includes("SECRET-"), `${what}: no argument holds the secret`);
  assert.ok(r.calls.every((c) => !c.secretInEnv), `${what}: no environment holds the secret`);
  assert.ok(r.calls.every((c) => !/^(iam|sts|login|logout)/.test(c.step) || c.temp === temp), `${what}: the owner's sign-in stays in the temporary folder`);
}
const works = (r) => assert.deepEqual([r.cloud.user, r.cloud.keys.length, r.local[NAME].id, r.local[NAME].region], [NAME, 1, r.cloud.keys[0], "us-east-1"]);
const endOf = (r) => r.cloud.policy.Statement[0].Condition.DateLessThan["aws:CurrentTime"];

test("the first run makes the user, the rights and one key; the second run only moves the end date", async (t) => {
  const inDays = () => new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10), w = world(t), early = inDays(), first = await w.run();
  assert.equal(first.code, 0, first.out);
  works(first);
  assertClean(first, "first run");
  assert.equal(first.local[NAME].secret, `SECRET-${first.cloud.keys[0]}/+x`);
  assert.ok([early, inDays()].map((day) => `${day}T00:00:00Z`).includes(endOf(first)), `180 days from today, not ${endOf(first)}`);

  const second = await w.run();
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(second.steps.filter((s) => CHANGES.test(s)), ["iam put-user-policy"]);
  assert.deepEqual([second.cloud.keys, second.local], [first.cloud.keys, first.local]);
  assertClean(second, "second run");
});

test("the policy holds only the read actions, in one Region, with an end date", async (t) => {
  const { cloud } = await world(t).run();
  assert.equal(cloud.policy.Statement.length, 1);
  assert.deepEqual(cloud.policy.Statement[0], { Effect: "Allow", Action: READS, Resource: "*", Condition: { StringEquals: { "aws:RequestedRegion": "us-east-1" }, DateLessThan: { "aws:CurrentTime": endOf({ cloud }) } } });
});

test("without a yes nothing changes, and the text says first what the file makes and how to end it", async (t) => {
  for (const answer of ["", "no\n", "y\n"]) {
    const r = await world(t).run({ answer });
    assert.equal(r.code, 1);
    assert.deepEqual([r.cloud.user, r.cloud.keys, r.local], [null, [], {}]);
    assert.deepEqual(r.steps.filter((s) => CHANGES.test(s) || /^configure (save|set)/.test(s)), []);
    assertClean(r, `answer ${JSON.stringify(answer)}`);
    const before = r.out.slice(0, r.out.indexOf("Type yes"));
    for (const part of [/A new user, sample-shop-read/, /account 111122223333, Region us-east-1/, /One new key/, /data of people/, /To end the access/, /until \d{4}-\d\d-\d\d/]) assert.match(before, part);
  }
});

const STEPS = ["login", "sts get-caller-identity", "iam list-access-keys", "iam create-user", "iam wait", "iam put-user-policy", "iam simulate-principal-policy", "iam create-access-key", "configure save", "configure set"];

for (const step of STEPS) {
  test(`a failure of "${step}" and a stop during it leave no sign-in and no lost key, and the next run finishes`, async (t) => {
    await Promise.all([{ env: { FAKE_AWS_FAIL: step } }, { stopAt: step }].map(async (how) => {
      const w = world(t), what = `${step} ${JSON.stringify(how)}`, r = await w.run(how);
      assert.notEqual(r.code, 0, what);
      assertClean(r, what);
      if (how.stopAt) assert.ok(r.stopped, what);
      assert.deepEqual(r.cloud.keys, step === "configure set" ? [r.local[NAME].id] : [], `${what}: ${r.out}`);
      const next = await w.run(/run: .*--new-key/.test(r.out) ? { args: [...RUN, "--new-key"] } : {});
      assert.equal(next.code, 0, `${what}, next run: ${next.out}`);
      works(next);
    }));
  });
}

test("a closed terminal and a kill during the new key are a stop too", async (t) => {
  for (const signal of ["SIGHUP", "SIGTERM"]) {
    const r = await world(t).run({ stopAt: "iam create-access-key", signal });
    assert.notEqual(r.code, 0);
    assert.deepEqual(r.cloud.keys, []);
    assertClean(r, signal);
  }
});

test("a stop at the question changes nothing", async (t) => {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const r = await world(t).run({ stopAt: "question", signal });
    assert.notEqual(r.code, 0);
    assert.deepEqual([r.cloud.user, r.cloud.keys], [null, []]);
    assertClean(r, signal);
  }
});

test("a key that could not be saved and not be deleted gives the next step", async (t) => {
  const w = world(t), fake = { FAKE_AWS_FAIL: "iam delete-access-key", FAKE_AWS_HANG: "iam create-access-key" };
  const r = await w.run({ env: fake, stopAt: "iam create-access-key" });
  assertClean(r, "lost key");
  assert.equal(r.cloud.keys.length, 1);
  assert.match(r.out, /may still be in AWS[^]*--new-key/);
  const next = await w.run({ args: [...RUN, "--new-key"] });
  assert.equal(next.code, 0, next.out);
  works(next);
});

test("on a new computer the file stops with the next step, and --new-key replaces the key", async (t) => {
  const w = world(t, { user: NAME, keys: ["AKIAOLD"] }), r = await w.run();
  assert.equal(r.code, 1);
  assert.match(r.out, /AWS has a key for sample-shop-read, but this computer does not[^]*--new-key/);
  assert.deepEqual(r.cloud.keys, ["AKIAOLD"]);
  assertClean(r, "new computer");
  const next = await w.run({ args: [...RUN, "--new-key"] });
  assert.equal(next.code, 0, next.out);
  assert.match(next.out, /old key is deleted/);
  works(next);
  assert.notEqual(next.cloud.keys[0], "AKIAOLD");
});

test("a profile of the same name with another key or another sign-in stops the file before a change", async (t) => {
  for (const [cloud, mine] of [[{}, { id: "AKIAELSE" }], [{ user: NAME, keys: ["AKIAOLD"] }, { id: "AKIAELSE" }], [{}, { login: "owner" }]]) {
    const r = await world(t, cloud, { [NAME]: mine }).run();
    assert.equal(r.code, 1);
    assert.match(r.out, /its key is not in the AWS project that you chose/);
    assert.deepEqual([r.steps.filter((s) => CHANGES.test(s)), r.local[NAME]], [[], mine]);
    assertClean(r, "another project");
  }
});

test("a user that can do more than read gets no key", async (t) => {
  const r = await world(t, { wide: true }).run();
  assert.equal(r.code, 1);
  assert.match(r.out, /test of the rights failed/);
  assert.deepEqual(r.cloud.keys, []);
  assertClean(r, "wide rights");
});

test("a first read that does not work yet keeps the key and says what to do", async (t) => {
  const r = await world(t).run({ env: { FAKE_AWS_FAIL: "logs describe-log-groups" } });
  assert.equal(r.code, 0);
  assert.match(r.out, /did not work yet/);
  works(r);
  assertClean(r, "first read");
});

test("a missing or wrong project name or Region shows how to use the file, and calls nothing", async (t) => {
  for (const args of [[], ["sample-shop"], ["Sample Shop", "us-east-1"], ["sample-shop", "virginia"], [...RUN, "--force"]]) {
    const r = await world(t).run({ args });
    assert.equal(r.code, 2);
    assert.match(r.out, /Use: bash /);
    assert.deepEqual(r.calls, []);
  }
});

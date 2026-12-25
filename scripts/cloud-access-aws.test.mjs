import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  const start = (extra, options = {}) => spawn("/bin/bash", [options.file ?? SETUP, ...(options.args ?? RUN)], {
    cwd: dir, detached: true, stdio: ["pipe", "pipe", "pipe"],
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: dir, FAKE_AWS: dir, AWS_PROFILE: "another-project", AWS_ACCESS_KEY_ID: "AKIAOTHER", AWS_REGION: "eu-west-1", AWS_DEFAULT_REGION: "eu-west-1", ...extra },
  });
  async function run({ answer = "yes\n", env = {}, args, file, stopAt, signal = "SIGINT" } = {}) {
    for (const f of ["calls.jsonl", "hangs"]) rmSync(join(dir, f), { force: true });
    const child = start({ ...env, ...(stopAt && stopAt !== "question" ? { FAKE_AWS_HANG: stopAt } : {}) }, { args, file });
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
  return { run, dir };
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
const changes = (r) => r.steps.filter((s) => CHANGES.test(s) || /^configure (save|set)/.test(s));
const MADE = { user: NAME, policy: { Statement: [{ Action: READS }] } };
const works = (r) => assert.deepEqual([r.cloud.user, r.cloud.keys.length, r.local[NAME].id, r.local[NAME].region], [NAME, 1, r.cloud.keys[0], "us-east-1"]);
const endOf = (r) => r.cloud.policy.Statement[0].Condition.DateLessThan["aws:CurrentTime"];

test("the first run makes the user, the rights and one key; the second run only moves the end date", async (t) => {
  const inDays = () => new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10), w = world(t), early = inDays(), first = await w.run();
  assert.equal(first.code, 0, first.out);
  works(first);
  assertClean(first, "first run");
  assert.ok(first.calls.every((c) => c.region === null), "the owner's shell chooses no Region");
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
    assert.deepEqual(changes(r), []);
    assertClean(r, `answer ${JSON.stringify(answer)}`);
    const before = r.out.slice(0, r.out.indexOf("Type yes"));
    for (const part of [/A new user, sample-shop-read/, /all logs, metrics and alarms of this AWS account in us-east-1, also those of other apps/, /account 111122223333, Region us-east-1/, /One new key/, /data of people/, /To end the access/, /until \d{4}-\d\d-\d\d/]) assert.match(before, part);
  }
});

const STEPS = ["login", "sts get-caller-identity", "iam list-access-keys", "iam create-user", "iam wait", "iam put-user-policy", "iam simulate-principal-policy", "iam create-access-key", "configure save", "configure set"];

const NEXT = /Stopped\.\n(To go on, run the same command again\.|[^]*\nTo make a new \w+, run: )/;

for (const step of STEPS) {
  test(`a failure of "${step}" and a stop during it leave no sign-in and no lost key, and the next run finishes`, async (t) => {
    await Promise.all([{ env: { FAKE_AWS_FAIL: step } }, { stopAt: step }].map(async (how) => {
      const w = world(t), what = `${step} ${JSON.stringify(how)}`, r = await w.run(how);
      assert.notEqual(r.code, 0, what);
      assertClean(r, what);
      if (how.stopAt) { assert.ok(r.stopped, what); assert.match(r.out, NEXT, what); }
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
  const w = world(t, { ...MADE, keys: ["AKIAOLD"] }), r = await w.run();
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

test("a stop or a failure while the old key is deleted says that it may be gone, and the printed command finishes", async (t) => {
  for (const how of [{ stopAt: "iam delete-access-key" }, { env: { FAKE_AWS_FAIL: "iam delete-access-key" } }]) {
    const w = world(t);
    await w.run();
    const r = await w.run({ ...how, args: FULL });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /The old key of sample-shop-read may be deleted in AWS now\.[^]*To make a new key, run: .* sample-shop us-east-1 --new-key\n/);
    assert.doesNotMatch(r.out, /same command again/);
    assertClean(r, "old key");
    const next = await w.run({ args: FULL });
    assert.equal(next.code, 0, next.out);
    works(next);
  }
});

test("a stop at the new key says that the old one is deleted", async (t) => {
  const r = await world(t, { ...MADE, keys: ["AKIAOLD"] }).run({ stopAt: "iam create-access-key", args: FULL });
  assert.match(r.out, /The old key of sample-shop-read is deleted in AWS\.[^]*new key was not saved here, so it was deleted[^]*--new-key/);
  assert.deepEqual(r.cloud.keys, []);
  assertClean(r, "new key");
});

test("an answer without a key is not a saved key", async (t) => {
  for (const answer of ["", "None", "None\tNone"]) {
    const r = await world(t, { answer }).run();
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /AWS did not give the new key\.[^]*To make a new key, run: .*--new-key/);
    assert.deepEqual([r.cloud.keys, r.local], [[], {}]);
    assertClean(r, "no key");
  }
});

test("a command to run now can be pasted with a space in the path", async (t) => {
  const w = world(t, { ...MADE, keys: ["AKIAOLD"] }), file = join(w.dir, "two words.sh");
  copyFileSync(SETUP, file);
  const r = await w.run({ file });
  assert.ok(r.out.includes(`make a new one:  bash ${w.dir}/two\\ words.sh sample-shop us-east-1 --new-key\n`), r.out);
});

test("the last line is still true after an update of sage: it names no path", async (t) => {
  const { out } = await world(t).run(), last = out.slice(out.indexOf("Agents can read until"));
  assert.match(last, /To add 180 days, ask your agent for the line that does it for sample-shop in us-east-1\./);
  assert.doesNotMatch(last, /\.sh/);
});

const FULL = [...RUN, "--new-key"], both = (check) => Promise.all([RUN, FULL].map(check));

test("a user of that name that this file did not make stays as it is, also with --new-key", async (t) => {
  const others = { "an attached policy": { attached: ["AmazonSESFullAccess"] }, "a second inline policy": { inline: ["send-mail"] }, "a group": { groups: ["admins"] },
    "only its own inline policy": { policy: null, inline: ["send-mail"], keys: [] }, "a key and no policy": { policy: null }, "a group and nothing else": { policy: null, groups: ["admins"], keys: [] } };
  for (const [what, other] of Object.entries(others)) await both(async (args) => {
    const r = await world(t, { ...MADE, keys: ["AKIALIVE"], ...other }).run({ args });
    assert.equal(r.code, 1, what);
    assert.match(r.out, /not as this file makes it[^]*Nothing was changed\.[^]*another project name/, what);
    assert.deepEqual([changes(r), r.cloud.keys, r.local], [[], other.keys ?? ["AKIALIVE"], {}], what);
    assertClean(r, what);
  });
});

test("a user of this file that a first run left half made goes on", async (t) => {
  for (const half of [{ user: NAME }, MADE]) await both(async (args) => {
    const r = await world(t, half).run({ args });
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.steps.includes("iam create-user"));
    works(r);
  });
});

test("a failure and a stop at each look at the user or at the local key change nothing", async (t) => {
  const mine = { [NAME]: { id: "AKIAELSE" } };
  for (const step of ["iam list-user-policies", "iam list-attached-user-policies", "iam list-groups-for-user", "sts get-access-key-info"]) {
    await Promise.all([{ env: { FAKE_AWS_FAIL: step } }, { stopAt: step }].map(async (how) => {
      const r = await world(t, { ...MADE, keys: ["AKIAOLD"] }, mine).run(how);
      assert.notEqual(r.code, 0, step);
      assert.ok(r.steps.includes(step));
      assert.deepEqual([changes(r), r.cloud.keys, r.local], [[], ["AKIAOLD"], mine], step);
      assertClean(r, step);
    }));
  }
});

test("a key of another AWS account, or another sign-in, under the same name is never replaced", async (t) => {
  const cases = [[{ elsewhere: { AKIAELSE: "999988887777" } }, { id: "AKIAELSE", secret: "SECRET-mine" }, /from another AWS account, 999988887777\. You chose account 111122223333[^]*wrong AWS project in the browser/],
    [{}, { login: "owner" }, /no key in it, so it can be another sign-in/]];
  for (const [cloud, mine, says] of cases) for (const user of [{}, { ...MADE, keys: ["AKIAOLD"] }]) await both(async (args) => {
    const r = await world(t, { ...user, ...cloud }, { [NAME]: mine }).run({ args });
    assert.equal(r.code, 1);
    assert.match(r.out, says);
    assert.deepEqual([changes(r), r.cloud.keys, r.local[NAME]], [[], user.keys ?? [], mine]);
    assertClean(r, "another account");
  });
});

test("a local key that AWS does not have for this user is replaced only with --new-key, and the text says so before the yes", async (t) => {
  for (const [cloud, says] of [[{}, /now for sample-shop-read is replaced here, and this computer cannot get it back\.[^]*from this account/], [{ unknown: ["AKIAELSE"] }, /now for sample-shop-read is replaced here[^]*AWS did not say which account it is from/]]) {
    const w = world(t, { ...MADE, keys: ["AKIAOLD"], ...cloud }, { [NAME]: { id: "AKIAELSE" } }), r = await w.run();
    assert.equal(r.code, 1);
    assert.match(r.out, /does not have it\. Nothing was changed\.[^]*--new-key/);
    assert.deepEqual(changes(r), []);
    const next = await w.run({ args: FULL });
    assert.equal(next.code, 0, next.out);
    assert.match(next.out.slice(0, next.out.indexOf("Type yes")), says);
    works(next);
  }
  const w = world(t);
  await w.run();
  const again = await w.run({ args: FULL });
  assert.match(again.out.slice(0, again.out.indexOf("Type yes")), /is that old key: it is replaced here/);
  works(again);
});

test("the settings of the owner's shell do not show the new key", async (t) => {
  const r = await world(t).run({ env: { SHELLOPTS: "allexport:xtrace", PAIR: "x", KEY_ID: "x" } });
  assert.equal(r.code, 0, r.out);
  works(r);
  assertClean(r, "xtrace and allexport");
});

test("a user that can do more than read gets no key", async (t) => {
  const r = await world(t, { wide: true }).run();
  assert.equal(r.code, 1);
  assert.match(r.out, /test of the rights failed/);
  assert.deepEqual(r.cloud.keys, []);
  assertClean(r, "wide rights");
});

test("a stop at the first read keeps the key and says what to do", async (t) => {
  const r = await world(t).run({ stopAt: "logs describe-log-groups" });
  assert.match(r.out, NEXT);
  works(r);
  assertClean(r, "stop at the first read");
});

test("a first read that does not work yet keeps the key and says what to do", async (t) => {
  const r = await world(t).run({ env: { FAKE_AWS_FAIL: "logs describe-log-groups" } });
  assert.equal(r.code, 0);
  assert.match(r.out, /did not work yet/);
  works(r);
  assertClean(r, "first read");
});

test("a missing or wrong project name, Region or third word says which one, and calls nothing", async (t) => {
  const name = /^The first word must be the project name/, region = /^The second word must be the Region's code, such as us-east-1/;
  for (const [args, says] of [[[], name], [["Sample Shop", "us-east-1"], name], [["sample-shop"], region], [["sample-shop", "virginia"], region], [[...RUN, "--force"], /^The third word can only be --new-key/]]) {
    const r = await world(t).run({ args });
    assert.equal(r.code, 2);
    assert.match(r.out, says);
    assert.match(r.out, /Use: bash /);
    assert.deepEqual(r.calls, []);
  }
});

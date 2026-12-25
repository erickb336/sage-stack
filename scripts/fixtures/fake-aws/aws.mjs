import { existsSync, fstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";

const args = process.argv.slice(2), env = process.env, world = env.FAKE_AWS;
const at = (name) => { const k = args.indexOf(name); return k < 0 ? undefined : args[k + 1]; };
const step = args[0] === "configure" ? `configure ${args[1].startsWith("--") ? "save" : args[1]}` : args[0].startsWith("--") || ["login", "logout"].includes(args[0]) ? args[0] : `${args[0]} ${args[1]}`;
const profile = at("--profile"), stateFile = join(world, "cloud.json"), localFile = join(world, "local.json");
const cloud = JSON.parse(readFileSync(stateFile, "utf8")), local = existsSync(localFile) ? JSON.parse(readFileSync(localFile, "utf8")) : {};
const save = () => { writeFileSync(stateFile, JSON.stringify(cloud)); writeFileSync(localFile, JSON.stringify(local)); };
const fail = (message, code = 254) => { console.error(message); process.exit(code); };
const say = (text) => process.stdout.write(`${text}\n`);

appendFileSync(join(world, "calls.jsonl"), `${JSON.stringify({ step, args, temp: env.AWS_CONFIG_FILE ? dirname(env.AWS_CONFIG_FILE) : null, secretInEnv: Object.values(env).some((v) => v.includes("SECRET-")), region: env.AWS_REGION ?? env.AWS_DEFAULT_REGION ?? null })}\n`);

const signedIn = () => existsSync(env.AWS_LOGIN_CACHE_DIRECTORY ?? "/nowhere") && readdirSync(env.AWS_LOGIN_CACHE_DIRECTORY).length > 0;
const noUser = (what) => fail(`An error occurred (NoSuchEntity) when calling the ${what} operation: The user with name ${at("--user-name")} cannot be found.`);
const actions = () => { const from = args.indexOf("--action-names") + 1, rest = args.slice(from); return rest.slice(0, rest.findIndex((a) => a.startsWith("--"))); };

const STEPS = {
  "--version": () => say("aws-cli/stand-in"),
  login: () => { if (!fstatSync(0).isCharacterDevice()) fail("aws login asks its own questions when it has a terminal"); mkdirSync(env.AWS_LOGIN_CACHE_DIRECTORY, { recursive: true }); writeFileSync(join(env.AWS_LOGIN_CACHE_DIRECTORY, "session.json"), "owner"); writeFileSync(env.AWS_CONFIG_FILE, "[profile setup]\n"); },
  logout: () => rmSync(join(env.AWS_LOGIN_CACHE_DIRECTORY, "session.json"), { force: true }),
  "sts get-caller-identity": () => say(cloud.account),
  "sts get-access-key-info": () => { const id = at("--access-key-id"); if (cloud.unknown?.includes(id)) fail("An error occurred (ValidationError) when calling the GetAccessKeyInfo operation"); say(cloud.elsewhere?.[id] ?? cloud.account); },
  "iam list-user-policies": () => cloud.user ? say([...(cloud.policy ? [cloud.policyName ?? "read-logs-and-metrics"] : []), ...(cloud.inline ?? [])].join("\t")) : noUser("ListUserPolicies"),
  "iam list-attached-user-policies": () => cloud.user ? say((cloud.attached ?? []).join("\t")) : noUser("ListAttachedUserPolicies"),
  "iam list-groups-for-user": () => cloud.user ? say((cloud.groups ?? []).join("\t")) : noUser("ListGroupsForUser"),
  "iam list-access-keys": () => cloud.user ? say(cloud.keys.join("\t")) : noUser("ListAccessKeys"),
  "iam create-user": () => { cloud.user = at("--user-name"); return () => say(`{"User": {"UserName": "${cloud.user}"}}`); },
  "iam wait": () => cloud.user || fail("Waiter UserExists failed", 255),
  "iam put-user-policy": () => { if (!cloud.user) noUser("PutUserPolicy"); cloud.policy = JSON.parse(at("--policy-document")); cloud.policyName = at("--policy-name"); },
  "iam simulate-principal-policy": () => say(actions().map((a) => cloud.wide || cloud.policy.Statement[0].Action.includes(a) ? "allowed" : "implicitDeny").join("\t")),
  "iam delete-access-key": () => { cloud.keys = cloud.keys.filter((k) => k !== at("--access-key-id")); },
  "iam create-access-key": () => { if (cloud.answer !== undefined) return say(cloud.answer); const id = `AKIA${++cloud.made}`; cloud.keys.push(id); return () => say(`${id}\tSECRET-${id}/+x`); },
  "logs describe-log-groups": () => cloud.keys.includes(local[profile]?.id) || fail("UnrecognizedClientException"),
  "configure list-profiles": () => say(Object.keys(local).join("\n")),
  "configure get": () => local[profile]?.id ? say(local[profile].id) : process.exit(1),
  "configure set": () => { local[profile].region = args[3]; },
  "configure save": () => { const [id, secret] = readFileSync(0, "utf8").split("\n"); local[profile] = { id, secret }; },
};

const owner = /^(iam|sts)/.test(step);
if (owner && !signedIn()) fail("Unable to locate credentials", 253);
if (!STEPS[step]) fail(`the stand-in does not know: ${step}`, 252);
if (env.FAKE_AWS_FAIL === step) fail(`the stand-in fails at ${step}`);
const answer = STEPS[step]();
save();
if (env.FAKE_AWS_HANG === step) {
  writeFileSync(join(world, "hangs"), step);
  setTimeout(() => process.exit(1), 60_000);
} else if (typeof answer === "function") answer();

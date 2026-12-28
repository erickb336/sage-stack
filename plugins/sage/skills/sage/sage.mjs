#!/usr/bin/env node
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { balancedModels, createStateTool } from "../../core/index.mjs";

const legacyRoots = (env) => (env.SAGE_HOME ? [env.SAGE_HOME] : [
  { provider: "claude", path: join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude"), "sage") },
  { provider: "codex", path: join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "sage") },
]);
const defaultRoot = (env) => join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude"), "sage");
function autopilot(session, env) {
  const file = join(env.SAGE_HOOKS_STATE || join(env.SAGE_HOME || defaultRoot(env), ".hooks"), `${String(session).replace(/[^\w.-]/g, "_").slice(0, 128)}.json`);
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
    const stat = fstatSync(fd);
    return stat.isFile() && stat.nlink === 1 && stat.size <= 1 << 20 && JSON.parse(readFileSync(fd, "utf8"))?.autopilot === true;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
export const sandboxPlaces = (env) => {
  const home = env.HOME || homedir(), claude = env.CLAUDE_CONFIG_DIR || join(home, ".claude"), codex = env.CODEX_HOME || join(home, ".codex");
  return {
    claude: { marker: "SANDBOX_RUNTIME", user: join(claude, "settings.json"), userShown: env.CLAUDE_CONFIG_DIR ? "$CLAUDE_CONFIG_DIR/settings.json" : "~/.claude/settings.json", project: ".claude/settings.json", local: ".claude/settings.local.json", named: ["CLAUDE_CONFIG_DIR", "CODEX_HOME"], managed: process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code" },
    codex: { marker: "CODEX_SANDBOX", user: join(codex, "config.toml"), userShown: env.CODEX_HOME ? "$CODEX_HOME/config.toml" : "~/.codex/config.toml", project: ".codex/config.toml", named: ["CLAUDE_CONFIG_DIR", "CODEX_HOME"], system: "/etc/codex/config.toml", managed: "/etc/codex/managed_config.toml" },
  };
};
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const updatePlaces = (env) => {
  const plugins = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME || homedir(), ".claude"), "plugins"), read = (file) => JSON.parse(readFileSync(join(plugins, file), "utf8"));
  const isPlugin = (entry) => { try { return realpathSync(entry.installPath) === realpathSync(PLUGIN); } catch { return false; } };
  let marketplace, commit;
  try { marketplace = read("known_marketplaces.json")?.sage?.installLocation; } catch {}
  try { commit = read("installed_plugins.json")?.plugins?.["sage@sage"]?.find(isPlugin)?.gitCommitSha; } catch {}
  return { compare: "remote", installed: PLUGIN, commit: typeof commit === "string" ? commit : undefined, marketplace: typeof marketplace === "string" ? marketplace : undefined, catalog: ".claude-plugin/marketplace.json", step: "claude plugin marketplace update sage && claude plugin update sage@sage" };
};
const tool = createStateTool({
  provider: "claude",
  sandboxPlaces,
  sandboxPlugin: PLUGIN,
  updatePlaces,
  defaultRoot,
  autopilot,
  legacyRoots,
  models: ["opus", "sonnet", "haiku", "fable", "inherit"],
  modelDefaults: { arena_models: "opus,sonnet,sonnet", ...balancedModels("opus", "sonnet") },
  takeoverCycle: () => "run one cycle of its reviews and QA on this SHA, record each verdict, then merge with gh pr merge",
  queueWait: (run) => {
    const wait = join(dirname(fileURLToPath(import.meta.url)), "../../hooks/wait.mjs");
    return `To wait, run ${/\s/.test(wait) ? `node "${wait}"` : `node ${wait}`} --slot ${run} in the project's folder, as a Bash command of its own (a chief in the background, a lead with the timeout 600000). It ends when ${run} is admitted.`;
  },
});
export const { SIZES, BLOCKS, RISKS, KINDS, STATES, DEFAULTS, PR, sageRoot, locate, chiefFor, chiefLink, sessionProbe, sessionsHere, stoppedSessions, branchBar, actorOptions, git, projectRoot, optionsOf, slug, worktreeRoot, pagesRoot, BRANCH, ofTask, branchOfTask, branchTip, projectName, storeDir, config, cyclesFor, modelFor, read, mergeCheck, mergeAnswer, logbookView, sage, withLock, keepReport, recordReport, stopReport, observePush, keepRunText, keepSpend, keepRefusal, keepGuides, ownGates, pickupAnswers, queueOf, chiefQueue, queueProblem, pendingRun, markStart, sweepQueue } = tool;
if (existsSync(process.argv[1] ?? "") && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) tool.runCli();
export const { leadProblem, leadRequest, readsOnly, sandboxRows } = tool;

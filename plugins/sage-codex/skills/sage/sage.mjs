#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { balancedModels, createStateTool, readModeFile } from "../../core/index.mjs";
import { markFile, modeDirectory, readState, stateKey } from "../../hooks/hook-state.mjs";
import { legacyRoots, replaceStep } from "../../runtime/logbook-env.mjs";
import { verifyInstall } from "./verify-install.mjs";
import { CATALOG, hooksCommand, MARKETPLACE_COPY, toStable, UPDATE } from "../../hooks/entries.mjs";
import { autopilotSwitch, readRecord, turnAborted } from "../../hooks/owner-record.mjs";

export const modeFile = (session, env) => join(modeDirectory(env), `${stateKey({ session_id: session })}.json`);
export function readMode({ session }, env = process.env) {
  const { state } = readModeFile(readState, modeFile(session, env));
  const sage = state.sage === true;
  return { sage, autopilot: sage && state.autopilot === true };
}

export function provenAutopilot(session, env = process.env, turn) {
  const { state } = readModeFile(readState, modeFile(session, env));
  if (state.sage !== true || state.autopilot !== true || typeof state.transcript !== "string") return false;
  const record = readRecord(state.transcript);
  let mark;
  try { mark = readState(markFile(modeDirectory(env), session)); } catch { mark = undefined; }
  return !record.refused && record.session === session && mark?.session === session
    && (!turn || (record.active.has(turn) && !turnAborted(record, turn))) && autopilotSwitch(record, mark, state.key).on === true;
}

export const EFFORTS = { opus: "high", sonnet: "medium", haiku: "low" };
export const sandboxPlaces = (env) => {
  const home = env.HOME || homedir(), claude = env.CLAUDE_CONFIG_DIR || join(home, ".claude"), codex = env.CODEX_HOME || join(home, ".codex");
  return {
    claude: { marker: "SANDBOX_RUNTIME", user: join(claude, "settings.json"), userShown: env.CLAUDE_CONFIG_DIR ? "$CLAUDE_CONFIG_DIR/settings.json" : "~/.claude/settings.json", project: ".claude/settings.json", local: ".claude/settings.local.json", named: ["CLAUDE_CONFIG_DIR", "CODEX_HOME"], managed: process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code" },
    codex: { marker: "CODEX_SANDBOX", user: join(codex, "config.toml"), userShown: env.CODEX_HOME ? "$CODEX_HOME/config.toml" : "~/.codex/config.toml", project: ".codex/config.toml", named: ["CLAUDE_CONFIG_DIR", "CODEX_HOME"], system: "/etc/codex/config.toml", managed: "/etc/codex/managed_config.toml" },
  };
};
export const updatePlaces = (env) => {
  const codexHome = env.CODEX_HOME ?? join(env.HOME || homedir(), ".codex");
  return { installed: join(dirname(fileURLToPath(import.meta.url)), "../.."), marketplace: join(codexHome, MARKETPLACE_COPY), catalog: CATALOG, step: UPDATE, toStable: toStable(codexHome) };
};
export const tool = createStateTool({ provider: "codex", replaceStep, legacyRoots, sandboxPlaces, updatePlaces,
  queueWait: () => "Codex has no wait for a place: after a run ends, call spawn_agent again with the same task name. The gate names the run's place again, or lets it start.", autopilot: provenAutopilot,
  models: ["opus", "sonnet", "haiku", "fable", "inherit"], modelDefaults: balancedModels("opus", "sonnet"),
  spawnFields: (model) => (Object.hasOwn(EFFORTS, model) ? { reasoning_effort: EFFORTS[model] } : {}), usageInterfaces: [
  { provider: "codex", interface: "collaboration-tools", capability: "unavailable", reason: "The collaboration tools expose no authoritative per-run token count; the report gate reads the agent's own count from its session record at its stop, when the record has one.", source: "Codex collaboration tool schema; chief-declared execution interface, not host attestation" },
  { provider: "codex", interface: "app-server", capability: "measured", reason: "The app-server protocol exposes thread and turn token usage events.", source: "Codex app-server thread/tokenUsage/updated" },
], defaultRoot: (env) => join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "sage") });
let entryPath;
try {
  if (process.argv[1]) entryPath = realpathSync(process.argv[1]);
} catch {
}
if (entryPath === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "verify-install") {
    try {
      const result = verifyInstall(process.argv.slice(2), tool.projectRoot);
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.result === "match" ? 0 : 1;
    } catch (error) { console.error(`sage: ${error.message}`); process.exitCode = 1; }
  } else if (process.argv[2] === "hooks") {
    const { code, text } = hooksCommand(process.argv.slice(3));
    (code ? console.error : console.log)(text);
    process.exitCode = code;
  } else tool.runCli();
}

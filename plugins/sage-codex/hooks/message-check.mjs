import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { messageMiss, readModeFile } from "../core/index.mjs";
import { modeDirectory, privateDirectory, readState, stateKey } from "./hook-state.mjs";

export const missesFile = (dir) => join(dir, "message-misses.jsonl");

export function messageCheck(input, env = process.env) {
  try {
    if (env.SAGE_HOOKS === "off" || !input || "agent_id" in input) return undefined;
    const key = stateKey(input), dir = modeDirectory(env);
    if (!key || readModeFile(readState, join(dir, `${key}.json`)).state.sage !== true) return undefined;
    const miss = typeof input.last_assistant_message === "string" && messageMiss(input.last_assistant_message);
    if (!miss) return undefined;
    try {
      privateDirectory(dir);
      appendFileSync(missesFile(dir), `${JSON.stringify({ at: new Date().toISOString(), kind: miss.kind, problems: miss.names })}\n`, { mode: 0o600 });
    } catch {}
    return input.stop_hook_active === true ? undefined : { decision: "block", reason: miss.note };
  } catch {}
  return undefined;
}

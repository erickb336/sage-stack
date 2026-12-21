import { join } from "node:path";
import { messageStop, readModeFile } from "../core/index.mjs";
import { modeDirectory, privateDirectory, readState, stateKey } from "./hook-state.mjs";

export function messageCheck(input, env = process.env) {
  try {
    if (env.SAGE_HOOKS === "off" || !input || "agent_id" in input) return undefined;
    const key = stateKey(input), dir = modeDirectory(env);
    if (!key) return undefined;
    const { state } = readModeFile(readState, join(dir, `${key}.json`));
    if (!state.sage) return undefined;
    return messageStop(input, dir, privateDirectory);
  } catch {}
  return undefined;
}

import { closeSync, existsSync, fstatSync, openSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { threadOf } from "./gate-hook.mjs";
import { privateDirectory, readState, saveState, stateKey } from "./hook-state.mjs";
import { readRecord } from "./owner-record.mjs";

export const markFile = (dir, sessionId) => join(dir, "marks", `${stateKey({ session_id: sessionId })}.json`);

function runningTurnStartOrRecordEnd(path) {
  const fd = openSync(path, "r");
  try { if (fstatSync(fd).size === 0) return 0; } finally { closeSync(fd); }
  const record = readRecord(path);
  if (record.refused) throw new Error(record.refused);
  const running = [...record.active].some((turn) => record.turns.get(turn) === record.latestStart);
  return running ? record.latestStart : record.lines;
}

const limit = (cause, step) => `sage: the sage hook could not ${cause}, so autopilot merges nothing in this session for now. ${step}, then send "autopilot on" again.`;

export function saveStartMark(dir, input, sage = false) {
  if (typeof input?.session_id !== "string" || !input.session_id || "agent_id" in input) return undefined;
  const file = markFile(dir, input.session_id);
  const path = typeof input.transcript_path === "string" && input.transcript_path ? input.transcript_path : null;
  const thread = threadOf({ session: input.session_id, child: false, transcript: path });
  if (thread.child && !thread.unread) return undefined;
  const remove = () => { try { unlinkSync(file); } catch {} };
  const unread = (code) => {
    remove();
    return limit("read Codex's record of this session", `Start or resume the session again${code ? ` (${code})` : ""}`);
  };
  const own = path !== null && basename(path).endsWith(`-${input.session_id}.jsonl`);
  if (path === null || (thread.unread && !own)) {
    if (input.source !== "resume") return undefined;
    if (path === null) return unread();
  }
  let lines;
  try {
    lines = runningTurnStartOrRecordEnd(path);
    if (thread.unread && !own) return unread();
  } catch (error) {
    if (error.code !== "ENOENT" || input.source === "resume") return unread(error.code);
    lines = 0;
  }
  let folder = dir;
  try {
    privateDirectory(dir);
    folder = join(dir, "marks");
    privateDirectory(folder);
    let started = sage;
    if (input.source === "resume") try { started = readState(file).sage === true; } catch { started = false; }
    saveState(file, { session: input.session_id, source: input.source, lines, pid: process.ppid, ...(started ? { sage: true } : {}) });
    return undefined;
  } catch (error) {
    remove();
    if (folder !== dir && !existsSync(folder)) folder = dir;
    return limit("save its note of this session start", `Check that sage can write to the folder ${folder}${error.code ? ` (${error.code})` : ""}, then start or resume the session again`);
  }
}

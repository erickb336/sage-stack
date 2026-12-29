import { existsSync, statSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { threadOf } from "./gate-hook.mjs";
import { markFile, privateDirectory, readState, saveState } from "./hook-state.mjs";
import { fileError, onAgain, readRecord, RESUME_OR_NEW } from "./owner-record.mjs";

function thisTurnStartOrRecordEnd(path, newSession) {
  if (newSession) {
    try { if (statSync(path).size === 0) return { lines: 0 }; } catch (error) { if (error.code === "ENOENT") return { lines: 0 }; }
  }
  const record = readRecord(path);
  if (record.refused) return record;
  const latest = [...record.active].find((turn) => record.turns.get(turn) === record.latestStart);
  const silentRunningTurnIsThisStart = latest !== undefined && !record.opener.has(latest);
  return { lines: silentRunningTurnIsThisStart ? record.latestStart : record.lines, record };
}

const NOT_THIS_SESSION = { cause: "sage cannot tell whether the record that Codex named is this session's record", startStep: RESUME_OR_NEW };
const recordLine = (refused) => `sage: at this session start, ${refused.cause}, so autopilot merges nothing in this session for now. To let it merge, ${onAgain(refused.startStep)}.`;
const limit = (cause, step) => `sage: the sage hook could not ${cause}, so autopilot merges nothing in this session for now. ${step}, then send "autopilot on" again.`;

export function saveStartMark(dir, input, sage = false, onResume) {
  if (typeof input?.session_id !== "string" || !input.session_id || "agent_id" in input) return undefined;
  const file = markFile(dir, input.session_id);
  const path = typeof input.transcript_path === "string" && input.transcript_path ? input.transcript_path : null;
  const thread = threadOf({ session: input.session_id, child: false, transcript: path });
  if (thread.child && !thread.unread) return undefined;
  const remove = () => { try { unlinkSync(file); } catch {} };
  const resume = input.source === "resume";
  const own = path !== null && basename(path).endsWith(`-${input.session_id}.jsonl`);
  if (!resume && (path === null || (thread.unread && !own))) return undefined;
  const at = thisTurnStartOrRecordEnd(path, !resume);
  if (at.refused || (thread.unread && !own)) {
    remove();
    return recordLine(at.refused ? at : NOT_THIS_SESSION);
  }
  const { lines } = at;
  let folder = dir;
  try {
    privateDirectory(dir);
    folder = join(dir, "marks");
    privateDirectory(folder);
    let started = sage;
    if (resume) try { started = readState(file).sage === true; } catch { started = false; }
    saveState(file, { session: input.session_id, source: input.source, lines, pid: process.ppid, ...(started ? { sage: true } : {}) });
  } catch (error) {
    remove();
    if (folder !== dir && !existsSync(folder)) folder = dir;
    return limit("save its note of this session start", `Check that sage can write to the folder ${folder}${error.code ? ` (${fileError(error)})` : ""}, then start or resume the session again`);
  }
  if (resume) onResume?.(at.record);
}

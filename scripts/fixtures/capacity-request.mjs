import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { markFile, modeDirectory } from "../../plugins/sage-codex/hooks/hook-state.mjs";

export function capacityRequest({ project, env }, session_id, target, options = {}) {
  const { turn_id = "t1", trigger = "user", origin = "user", text = `Raise this project's Sage agent limit to ${target}`,
    call = "call_raise", extra = [], attribution = {}, source = "cli", more = [], settings = { max_agents: target } } = options;
  const mark = markFile(modeDirectory(env), session_id), transcript_path = join(dirname(mark), session_id + ".jsonl");
  mkdirSync(dirname(mark), { recursive: true });
  writeFileSync(mark, JSON.stringify({ session: session_id, pid: process.ppid, lines: 1, source: "startup" }));
  const lines = [
    { type: "session_meta", payload: { id: session_id, cli_version: "0.164.0", source } },
    { type: "event_msg", payload: { type: "task_started", turn_id, turn_attribution: { turn_trigger: trigger, ...attribution } } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }, ...more],
      internal_chat_message_metadata_passthrough: { turn_id, content_item_kinds: ["user.text"], content_item_metadata: [{ provenance: { type: origin } }] } } },
    ...extra,
  ];
  writeFileSync(transcript_path, lines.map(row => JSON.stringify(row) + "\n").join(""));
  return { hook_event_name: "PreToolUse", session_id, turn_id, transcript_path, cwd: project, tool_name: "mcp__sage__config",
    tool_use_id: call, tool_input: { project, settings } };
}

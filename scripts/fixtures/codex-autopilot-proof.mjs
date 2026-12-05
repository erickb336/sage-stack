import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { markFile } from "../../plugins/sage-codex/hooks/hook-state.mjs";

export function codexAutopilot(dir, stateKey, session, { proven = true, recordSession = session, markSession = session } = {}) {
  const name = stateKey({ session_id: session });
  const mark = markFile(dir, session);
  mkdirSync(dirname(mark), { recursive: true, mode: 0o700 });
  const transcript = join(dir, `record-${name}.jsonl`);
  const lines = [
    { type: "session_meta", payload: { id: recordSession, cli_version: "0.164.0", source: "cli" } },
    { type: "event_msg", payload: { type: "task_started", turn_id: "on-turn", turn_attribution: { turn_id: "on-turn", turn_trigger: "user" } } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: proven ? "autopilot on" : "fix the login test" }],
      internal_chat_message_metadata_passthrough: { turn_id: "on-turn", content_item_kinds: ["user.text"], content_item_metadata: [{ provenance: { type: "user" } }] } } },
  ];
  writeFileSync(transcript, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  writeFileSync(mark, JSON.stringify({ session: markSession, source: "startup", pid: 4242, lines: 1, sage: true }), { mode: 0o600 });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ sage: true, autopilot: true, key: { turn: "on-turn", from: 1 }, transcript }), { mode: 0o600 });
}

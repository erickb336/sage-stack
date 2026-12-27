import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export const PRICE_WEIGHTS = { input: 1, cache_write_5m: 1.25, cache_write_1h: 2, cache_read: 0.05, output: 5 };
const n = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

const SHOWS = new Set(["cat", "sed", "head", "tail", "less", "awk", "nl", "bat"]);
function fullPathsShown(command) {
  const paths = new Set(), heredoc = command.indexOf("<<"), size = heredoc < 0 ? command.length : heredoc;
  let word = "", quote = "", program = "", written = false;
  const endWord = () => {
    if (!word) return;
    if (written) written = false;
    else if (!program) program = word;
    else if (SHOWS.has(program) && word.startsWith("/") && word.endsWith(".md")) paths.add(word);
    word = "";
  };
  for (let i = 0; i < size; i++) {
    const c = command[i];
    if (c === "\\" && quote !== "'") word += command[++i] === "\n" ? "" : command[i] ?? "";
    else if (quote ? c === quote : c === "'" || c === '"') quote = quote ? "" : c;
    else if (quote) word += c;
    else if (c === "#" && !word) {
      const end = command.indexOf("\n", i);
      if (end < 0) break;
      i = end - 1;
    } else if (";|&()`\n".includes(c)) {
      endWord();
      program = "";
      written = false;
    } else if (" \t\r<>".includes(c)) {
      endWord();
      if (c === ">") written = true;
    } else word += c;
  }
  endWord();
  return [...paths];
}

export function readTranscript(path) {
  if (typeof path !== "string" || !isAbsolute(path) || !path.endsWith(".jsonl")) return undefined;
  let text;
  try { text = readFileSync(path, "utf8"); } catch { return undefined; }
  const calls = new Map(), opened = new Map();
  for (const line of text.split("\n")) {
    const failed = line.includes('"is_error":true');
    if (!failed && !line.includes('"usage"')) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    const parts = Array.isArray(record?.message?.content) ? record.message.content : [];
    if (failed) for (const part of parts) if (part?.is_error === true) opened.delete(part.tool_use_id);
    const usage = record?.type === "assistant" && record.message?.usage;
    if (!usage || typeof usage !== "object") continue;
    calls.set(record.requestId ?? record.message.id ?? record.uuid ?? calls.size, usage);
    for (const part of parts) if (part?.type === "tool_use") {
      const { file_path: path, skill, command } = part.input ?? {}, time = record.timestamp;
      if (part.name === "Read" && typeof path === "string") opened.set(part.id, [{ path, time }]);
      else if (part.name === "Skill" && typeof skill === "string" && skill.startsWith("sage:")) opened.set(part.id, [{ name: skill.slice(5), time }]);
      else if (part.name === "Bash" && typeof command === "string" && command.includes(".md")) opened.set(part.id, fullPathsShown(command).map((path) => ({ path, time })));
    }
  }
  if (!calls.size) return undefined;
  const spend = { input: 0, cache_write: 0, cache_read: 0, output: 0, weighted: 0 };
  let weighted = 0;
  for (const usage of calls.values()) {
    const write = n(usage.cache_creation_input_tokens), hour = Math.min(write, n(usage.cache_creation?.ephemeral_1h_input_tokens));
    spend.input += n(usage.input_tokens);
    spend.cache_write += write;
    spend.cache_read += n(usage.cache_read_input_tokens);
    spend.output += n(usage.output_tokens);
    weighted += n(usage.input_tokens) * PRICE_WEIGHTS.input + (write - hour) * PRICE_WEIGHTS.cache_write_5m + hour * PRICE_WEIGHTS.cache_write_1h
      + n(usage.cache_read_input_tokens) * PRICE_WEIGHTS.cache_read + n(usage.output_tokens) * PRICE_WEIGHTS.output;
  }
  spend.weighted = Math.round(weighted);
  return { spend, opened: [...opened.values()].flat() };
}

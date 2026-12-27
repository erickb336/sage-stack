import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export const PRICE_WEIGHTS = { input: 1, cache_write_5m: 1.25, cache_write_1h: 2, cache_read: 0.05, output: 5 };
const n = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

const SHOWS = new Set(["cat", "sed", "head", "tail", "less", "awk", "nl", "bat"]);
const ASSIGNED = /([A-Za-z_]\w*)(\+?)=/y, USED = /\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/y;
const UNSURE = "\0", FOLDER = "", ADDED_MAX = 100_000;
function fullPathsShown(command) {
  const paths = new Set(), heredoc = command.indexOf("<<"), size = heredoc < 0 ? command.length : heredoc;
  const values = new Map(), pending = new Map(), undo = [];
  let word = "", name = "", quote = "", program = "", args = 0, written = false, ticked = false, left = ADDED_MAX;
  const matchAt = (form, i) => { form.lastIndex = i; return form.exec(command); };
  const set = (key, value) => { undo.push([key, values.get(key)]); values.set(key, value); };
  const added = (value) => {
    if (!value || value.length > left) return UNSURE;
    left -= value.length;
    return value;
  };
  const endWord = () => {
    const full = word.startsWith("/") && !word.includes(UNSURE);
    if (name) pending.set(name, full ? word : "");
    else if (!word) return;
    else if (written) written = false;
    else {
      if (/^(?:cd|pushd|popd)$/.test(word)) set(FOLDER, "");
      if (!program) {
        program = word;
        pending.clear();
      } else {
        const named = /^\w+(?=\+?=|$)/.exec(word)?.[0];
        if (named && values.get(named)) set(named, "");
        if (program === "cd") set(FOLDER, !args++ && full ? word : "");
        else if (SHOWS.has(program) && word.endsWith(".md")) paths.add(full ? word : `${added(values.get(FOLDER))}/${word}`);
      }
    }
    word = name = "";
  };
  const endPart = (known) => {
    endWord();
    for (const [key, value] of pending) set(key, known ? value : "");
    pending.clear();
    program = "";
    args = 0;
    written = false;
  };
  for (let i = 0; i < size; i++) {
    const c = command[i], assigned = !quote && !word && !name && !program && !written && matchAt(ASSIGNED, i);
    if (assigned) {
      name = assigned[1];
      if (assigned[2]) word = UNSURE;
      i += assigned[0].length - 1;
    } else if (c === "\\" && quote !== "'") word += command[++i] === "\n" ? "" : command[i] ?? "";
    else if (c === "$" && quote !== "'") {
      const used = matchAt(USED, i), key = used?.[1] ?? used?.[2];
      word += added(pending.get(key) ?? values.get(key));
      if (used) i += used[0].length - 1;
    } else if (quote ? c === quote : c === "'" || c === '"') quote = quote ? "" : c;
    else if (quote) word += c;
    else if (c === "#" && !word && !name) {
      const end = command.indexOf("\n", i);
      if (end < 0) break;
      i = end - 1;
    } else if (c === "(" || (c === "`" && !ticked)) {
      endWord();
      const after = program && ")";
      endPart(false);
      undo.push(after);
      ticked ||= c === "`";
    } else if (c === ")" || c === "`") {
      endPart(true);
      let last;
      while (Array.isArray(last = undo.pop())) values.set(...last);
      program = last ?? "";
      ticked &&= c !== "`";
    } else if (";|&\n".includes(c)) endPart(true);
    else if (" \t\r<>".includes(c)) {
      if ("<>".includes(c) && /^\d+$/.test(word)) word = "";
      endWord();
      if (c === ">") written = true;
    } else word += c;
  }
  endWord();
  return [...paths].filter((path) => !path.includes(UNSURE));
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

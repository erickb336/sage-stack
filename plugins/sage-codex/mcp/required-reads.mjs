import { isAbsolute } from "node:path";
import { z } from "../runtime/mcp-sdk.mjs";
import { BRIEF_LIMIT } from "../hooks/brief-hook.mjs";

const SECTION_BYTES = 16000;
const MAX_SECTIONS = 1000;
const MEASURE = `LC_ALL=C awk 'function emit(e){if(++k>${MAX_SECTIONS})exit 1; print e,b+0; a=e; b=0} {n=length($0); if(n>=${SECTION_BYTES})exit 1; if(NR-a>100 || b+n+NR-a>${SECTION_BYTES})emit(NR-1); b+=n; s+=n; if(n>m)m=n} END {if(NR>a)emit(NR); print NR,m+0,s+0}'`;
const MAX_RANGES = BRIEF_LIMIT / "1,1p".length;
const count = z.number().int().nonnegative();
export const requiredDocuments = z.array(z.object({
  path: z.string().refine(path => isAbsolute(path) && !/[\r\n\0]/.test(path), "one absolute path"),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: count, newlines: count,
  lines: count.optional(), max_line_bytes: count.optional(),
  sections: z.array(z.array(count).length(2)).min(1).max(MAX_SECTIONS).optional(),
}).strict()).optional().describe(`Supply metadata for required text files only, without the role command. Above ${SECTION_BYTES} bytes include lines (even an unterminated last line), max_line_bytes (without LF) and measured sections [last line, bytes without LF] from roles.md. Sage plans the reads without opening files.`);

function sections({ bytes, newlines, lines, max_line_bytes: longest, sections: pairs }) {
  const body = bytes - newlines;
  if (body < 0) throw Error("more newlines than bytes in a required document");
  if (pairs && bytes <= SECTION_BYTES) throw Error("supply sections only above 16000 bytes");
  if (bytes <= SECTION_BYTES && lines === undefined && longest === undefined) return "whole";
  if (lines === undefined || longest === undefined) throw Error("supply lines and max_line_bytes for a long required document");
  const unterminated = lines - newlines;
  if (unterminated < 0 || unterminated > 1 || (unterminated && !body) || longest > body || body > longest * lines)
    throw Error("inconsistent line counts or lengths for a required document");
  if (bytes <= SECTION_BYTES) return "whole";
  const step = Math.min(100, Math.floor(SECTION_BYTES / (longest + 1)));
  if (!step) throw Error("a required line exceeds the read budget. Stop before the content read.");
  if (pairs) {
    let previous = 0, total = 0, largest = 0;
    for (const [end, size] of pairs) {
      const length = end - previous;
      if (length < 1 || length > 100 || size + length > SECTION_BYTES || size > longest * length ||
          (end === lines && unterminated && !size))
        throw Error("invalid section length or byte count for a required document");
      previous = end;
      total += size;
      largest = Math.max(largest, size);
    }
    if (previous !== lines || total !== body || largest < longest)
      throw Error("sections do not match the required document measurements");
    return pairs.map(([end, size], i) => `${i ? pairs[i - 1][0] + 1 : 1},${end}p (${size})`).join(" ");
  }
  if (lines / step > MAX_RANGES) throw Error("the read plan alone exceeds 32 KiB");
  return Array.from({ length: Math.ceil(lines / step) }, (_, i) =>
    `${i * step + 1},${Math.min(lines, (i + 1) * step)}p`).join(" ");
}

export function readPlan(documents) {
  if (!documents?.length) return "";
  let plan = `Required files only. Keep the canonical role command first and whole. This plan grants no access.
Use one functions.exec with one exec_command per command. Set max_output_tokens outer 24000, inner 20000. Show the text directly.
Before and after each file, match shasum -a 256 and wc -lc to its row. wc counts LF only. Count a final line without LF too.
Use cat for whole or sed -n for each listed range in order. Paths are JSON data. Inspect and quote each path literally. Check every exit, line count and ending through EOF. Stop and report any failure, gap, truncation or change. No fallback.\n`;
  if (documents.some(doc => doc.sections))
    plan += `Before and after each file with section sizes, match every pair in order (range end and body bytes in parentheses), then lines, max and total without LF. Use ${MEASURE} and the file path. Leave sizes out of sed commands.\n`;
  if (documents.some(doc => doc.lines !== undefined && !doc.sections))
    plan += "Before and after files with line counts but no pairs, match the measurements with LC_ALL=C awk '{n=length($0); s+=n; if(n>m)m=n} END {print NR,m+0,s+0}' and the file path.\n";
  for (const doc of documents) {
    const ranges = sections(doc);
    const size = doc.lines === undefined ? "" : `, ${doc.lines} lines, max ${doc.max_line_bytes} and total ${doc.bytes - doc.newlines} bytes without LF`;
    plan += `- ${JSON.stringify(doc.path)} SHA256 ${doc.sha256}, ${doc.bytes} bytes, ${doc.newlines} newlines${size}: ${ranges}\n`;
    if (Buffer.byteLength(plan) > BRIEF_LIMIT) throw Error("the read plan alone exceeds 32 KiB");
  }
  return plan + "\n";
}

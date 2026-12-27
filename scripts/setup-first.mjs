import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "es-module-lexer/minimal";
import { testFiles } from "./test-commands.mjs";

const firstImport = (file) => {
  const first = parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""), file)[0].find((item) => item.d === -1)?.n;
  return first?.startsWith(".") ? join(file, "..", first) : undefined;
};

function loadsSetupFirst(file, setup) {
  const seen = new Set();
  for (let next = firstImport(file); next?.endsWith(".mjs") && !seen.has(next) && existsSync(next); next = firstImport(next)) {
    if (next === setup) return true;
    seen.add(next);
  }
  return false;
}

export function setupProblems(root) {
  const { test, browser } = testFiles(root), setup = join(root, "scripts/test-env.mjs");
  return [...test, ...browser].flatMap((file) => {
    try { if (loadsSetupFirst(join(root, file), setup)) return []; } catch (error) { return [`${file}: its imports cannot be read, so fix its syntax first: ${error.message}`]; }
    return [`${file}: the test setup is not its first import, so this test can reach your real home folder and settings; put this line above every other import: import "./test-env.mjs";`];
  });
}

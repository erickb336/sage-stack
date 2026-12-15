import { createRequire } from "node:module";

let toml;
export function parseToml(text) {
  try { toml ??= createRequire(import.meta.url)("./toml-parser.mjs"); }
  catch (error) { throw Error(error.code === "ERR_REQUIRE_ESM" ? "sage needs Node 20.19 or later, or 22.12 or later; you run " + process.version : "sage has no TOML parser: install the pinned smol-toml package (npm ci), or use the built plugin"); }
  try { return toml.parse(text); }
  catch (error) {
    if (!(error instanceof toml.TomlError)) throw error;
    throw Error(`TOML line ${error.line}: ${error.message.split("\n")[0].replace(/^Invalid TOML document: /, "")}`);
  }
}

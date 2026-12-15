const toml = await import("smol-toml").catch(() => undefined);

export function parseToml(text) {
  if (!toml) throw Error("sage has no TOML parser: install the pinned smol-toml package (npm ci), or use the built plugin");
  try { return toml.parse(text); }
  catch (error) {
    if (!(error instanceof toml.TomlError)) throw error;
    throw Error(`TOML line ${error.line}: ${error.message.split("\n")[0].replace(/^Invalid TOML document: /, "")}`);
  }
}

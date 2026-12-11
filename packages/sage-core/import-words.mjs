export const MARKED_VERSION = "18.4.0";
const [marked, metadata] = await Promise.all([import("marked"), import("marked/package.json", { with: { type: "json" } })]).catch(() => []);
const Lexer = metadata?.default.version === MARKED_VERSION ? marked.Lexer : undefined;

export const CLAUDE_CODE_FRONTMATTER = /^---\s*\n([\s\S]*?)---\s*\n?/;
const WORD = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const COMMENT = /<!--[\s\S]*?-->/g;
const PATH = /^(?:[\w.-]|~\/|\/.)/;

export function importWords(markdown) {
  if (!Lexer) throw Error("no Markdown lexer", { cause: "install the pinned marked package (npm ci), or use the built plugin" });
  const words = new Set();
  const read = text => {
    for (const [, raw] of text.matchAll(WORD)) {
      const word = raw.split("#")[0].replaceAll("\\ ", " ");
      if (PATH.test(word)) words.add(word);
    }
  };
  const walk = tokens => {
    for (const token of tokens) {
      if (token.type === "code" || token.type === "codespan") continue;
      if (token.type === "html") {
        const start = token.raw.trimStart();
        if (start.startsWith("<!--") && start.includes("-->")) read(token.raw.replace(COMMENT, ""));
        continue;
      }
      if (token.type === "text") read(token.text);
      if (token.tokens) walk(token.tokens);
      if (token.items) walk(token.items);
    }
  };
  walk(new Lexer({ gfm: false }).lex(markdown.slice(CLAUDE_CODE_FRONTMATTER.exec(markdown)?.[0].length ?? 0)));
  return [...words];
}

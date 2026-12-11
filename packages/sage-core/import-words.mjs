import { Lexer } from "marked";
import metadata from "marked/package.json" with { type: "json" };

export const MARKED_VERSION = "18.4.0";
export const pinned = metadata.version === MARKED_VERSION;

const WORD = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const COMMENT = /<!--[\s\S]*?-->/g;
const PATH = /^(?:[\w.-]|~\/|\/.)/;

export function importWords(body) {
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
  walk(new Lexer({ gfm: false }).lex(body));
  return [...words];
}

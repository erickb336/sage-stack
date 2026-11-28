import MarkdownIt from "markdown-it";
import { headingId } from "../sage-core/state-words.mjs";

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
md.validateLink = url => !/^\s*(?:[a-z][a-z0-9+.-]*:|\/\/|\\)/i.test(url) || /^(?:https:\/\/|data:)/i.test(url.trim());

const plain = tokens => tokens.map(token => token.children ? plain(token.children) : ["text", "code_inline"].includes(token.type) ? token.content : "").join("");
const off = (token, text) => Object.assign(token, { type: "html_inline", tag: "", nesting: 0, content: text });
const slug = words => words.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const ALIGN = /^text-align:(left|right|center)$/;

export function renderMarkdown(text, { href, picture }) {
  const headings = [], ids = new Set(), next = new Map(), env = {}, anchors = new Map();
  const tokens = md.parse(String(text), env);
  const title = tokens[0]?.type === "heading_open" && tokens[0].tag === "h1" ? plain([tokens[1]]) : null;
  if (title !== null) tokens.splice(0, 3);
  const top = tokens.reduce((least, token) => token.type === "heading_open" ? Math.min(least, Number(token.tag[1])) : least, 6);
  for (const [index, token] of tokens.entries()) {
    if (token.type === "heading_open" || token.type === "heading_close") token.tag = `h${Math.min(6, Number(token.tag[1]) - top + 2)}`;
    if (token.type === "heading_open") {
      const words = plain([tokens[index + 1]]);
      const base = headingId(words);
      let id = base, n = next.get(base) ?? 2;
      while (ids.has(id)) id = `${base}-${n++}`;
      next.set(base, n); ids.add(id); token.attrSet("id", id);
      for (const name of [id, slug(words)]) if (!anchors.has(name)) anchors.set(name, id);
      if (["h2", "h3", "h4"].includes(token.tag)) headings.push({ level: Number(token.tag[1]), id, text: words });
    }
    if (["th_open", "td_open"].includes(token.type)) {
      const align = ALIGN.exec(token.attrGet("style") ?? "")?.[1];
      token.attrs = align ? [["class", `al-${align}`]] : null;
    }
  }
  const inPage = raw => {
    let fragment;
    try { fragment = decodeURIComponent(raw.slice(1)); } catch { return null; }
    return /[\x00-\x1f]/.test(fragment) ? null : `#${anchors.get(fragment) ?? anchors.get(fragment.toLowerCase()) ?? headingId(fragment)}`;
  };
  for (const token of tokens) {
    const opened = [];
    for (const child of token.children ?? []) {
      if (child.type === "link_open") {
        const raw = child.attrGet("href"), url = raw.startsWith("#") ? inPage(raw) : href(raw);
        opened.push(!!url);
        if (url) child.attrs = [["href", url]]; else off(child, "<span class=\"off\" title=\"This link leaves the task's pages folder, so the reader does not follow it.\">");
      } else if (child.type === "link_close") { if (!opened.pop()) off(child, "</span>"); }
      else if (child.type === "image") {
        const alt = plain(child.children ?? []);
        off(child, picture(child.attrGet("src"), alt) ?? `<span class="off">Picture not shown: ${md.utils.escapeHtml(alt || child.attrGet("src") || "no name")}. The reader shows only pictures from this task's pages folder.</span>`);
      }
    }
  }
  return { html: md.renderer.render(tokens, md.options, env), headings, title };
}

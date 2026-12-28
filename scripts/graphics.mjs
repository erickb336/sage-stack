import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./is-main.mjs";
import { NEXT } from "../packages/sage-core/routes.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../docs/assets");

const THEMES = {
  dark: { panel: "#08090c", card: "#15181e", line: "#2b2e36", line2: "#6e7482", text: "#f2f3f7", muted: "#a3a7b4", plan: "#8d95a7", build: "#5a9cf0", review: "#e8749f", you: "#f3c25b", done: "#6fe0c8", back: "#ff8d8d" },
  light: { panel: "#f4f5f8", card: "#ffffff", line: "#d9dce4", line2: "#7f8596", text: "#14161d", muted: "#565c6b", plan: "#5d6577", build: "#2368bd", review: "#b53570", you: "#f3c25b", done: "#0b6e5c", back: "#b3261e" },
};
const ON_YOU = "#1b1404", SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";
const W = 830, L = 26, R = W - L, SIZE = 18, BOX = 38;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (x, y, s, fill, { weight = 400, anchor = "start" } = {}) => `<text x="${x}" y="${y}" fill="${fill}" font-size="${SIZE}"${weight === 400 ? "" : ` font-weight="${weight}"`}${anchor === "start" ? "" : ` text-anchor="${anchor}"`}>${esc(s)}</text>`;
const mid = (x, y, s, fill, weight) => text(x, y, s, fill, { weight, anchor: "middle" });
const rect = (x, y, w, h, { rx = 8, fill = "none", stroke, op } = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}${op ? ` opacity="${op}"` : ""}/>`;
const line = (d, stroke, { sw = 1.5, head } = {}) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${head ? ` marker-end="url(#${stroke.slice(1)})"` : ""}/>`;
const dot = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const moon = (x, y, r, t) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${t.muted}"/><path d="M${x} ${y - r} A${r} ${r} 0 0 1 ${x} ${y + r} A${r * 1.35} ${r * 1.35} 0 0 0 ${x} ${y - r}" fill="${t.text}"/>`;
const step = (t, x, y, w, s, c) => rect(x, y, w, BOX, { rx: 7, fill: t.card, stroke: t.line2 }) + rect(x + 8, y + BOX - 5, w - 16, 2.5, { rx: 1.25, fill: c }) + mid(x + w / 2, y + 23.5, s, t.text, 500);
const yours = (t, x, y, w, s) => rect(x, y, w, BOX, { rx: BOX / 2, fill: t.you }) + mid(x + w / 2, y + 25, s, ON_YOU, 600);
const card = (t, x, y, w, h, s, sub, c) => rect(x, y, w, h, { fill: t.card, stroke: t.line2 }) + (c ? rect(x + 12, y + h - 6, w - 24, 2.5, { rx: 1.25, fill: c }) : "") + mid(x + w / 2, y + 28, s, t.text, 600) + [].concat(sub).map((l, i) => mid(x + w / 2, y + 51 + i * 22, l, t.muted)).join("");

function draw(t, h, parts, label) {
  const body = parts.flat(3).join("\n");
  const heads = [...new Set([...body.matchAll(/url\(#([0-9a-f]{6})\)/g)].map((m) => m[1]))];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img" aria-label="${esc(label)}" font-family="${SANS}">
<title>${esc(label)}</title>
<defs>${heads.map((c) => `<marker id="${c}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1.5 1.5 L8.5 5 L1.5 8.5" fill="none" stroke="#${c}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></marker>`).join("")}</defs>
${rect(0.5, 0.5, W - 1, h - 1, { rx: 12, fill: t.panel, stroke: t.line })}
${body}
</svg>
`;
}

function loop(t) {
  const you = 20, chief = 92, lead = 164, more = 268, log = 372, under = lead + BOX;
  const hair = (y) => line(`M${L} ${y} H${R}`, t.line, { sw: 1 }), go = (d) => line(d, t.line2, { head: 1 });
  const name = (y, s, sub = [], dx = 0) => [text(L + dx, y + 25, s, t.text, { weight: 600 }), ...sub.map((l, i) => text(L, y + 48 + i * 22, l, t.muted))];
  const steps = [[354, 62, "Build", t.build], [422, 77, "Review", t.review], [505, 44, "Fix", t.build], [555, 77, "Review", t.review], [638, 44, "QA", t.review], [688, 116, "Pull request", t.done]];
  const others = [[322, 100, t.build], [428, 62, t.review], [496, 36, t.review], [590, 124, t.build], [720, 64, t.review]];
  const kept = [[232, 1], [279, 0], [337, 1], [385, 0], [460, 0], [527, 0], [593, 0], [660, 0], [746, 0], [784, 1]];
  return draw(t, 454, [
    [74, 146, 252, 354].map(hair),
    name(you, "You"), moon(L + 8, chief + 19, 8, t), name(chief, "Chief of staff", [], 25), name(lead, "Lead", ["one for each", "pull request"]), name(more - 4, "More leads", ["other tasks,", "in parallel"]), name(log, "Logbook"),
    go(`M232 ${you + BOX + 3} V${chief - 4}`), go(`M314 ${chief - 3} V${you + BOX + 4}`), go(`M368 ${you + BOX + 3} V${lead - 4}`), go(`M784 ${lead - 3} V${you + BOX + 4}`),
    yours(t, 190, you, 98, "Request"), step(t, 206, chief, 148, "Plan and design", t.plan), yours(t, 294, you, 90, "Answer"), text(396, you + 25, "product questions and the design", t.muted), yours(t, 722, you, 82, "Merge"), text(772, chief + 25, "or autopilot", t.muted, { anchor: "end" }),
    steps.map(([x, w, s, c]) => step(t, x, lead, w, s, c)),
    line(`M460 ${under + 7} C460 ${under + 27}, 527 ${under + 27}, 527 ${under + 7}`, t.back, { head: 1 }), text(546, under + 28, "a finding goes back", t.back),
    others.map(([x, w, c]) => rect(x, more + 24, w, 16, { rx: 4, fill: t.card, stroke: t.line2, op: 0.6 }) + rect(x + 6, more + 35, w - 12, 2, { rx: 1, fill: c, op: 0.8 })),
    line(`M190 ${log + 19} H${R}`, t.line2, { sw: 1 }), kept.map(([x, me]) => dot(x, log + 19, 5, me ? t.you : t.line2)), text(190, log + 54, "Every step of every task, kept on your computer", t.muted),
  ], "How sage works: you send a request to the chief of staff. The chief plans and designs it, asks you only product questions, and waits for your yes to the design of a large task. One lead for each pull request runs the build, the reviews and QA, and a finding goes back to the build. You merge the pull request, or autopilot does. More leads work on other tasks in parallel. The chief keeps the logbook. It holds every step of every task, on your computer.");
}

const SPINE = ["framed", "briefed", "building", "reviewing", "verifying", "verified", "merged"];
const BACK = ["awaiting you>designing", "held>briefed", "verifying>reviewing", "verified>reviewing", "pr-ready>reviewing"];
function lifecycle(t) {
  const top = 24, y = 120, low = 216;
  const S = { framed: [26, 78, t.plan], briefed: [135, 80, t.plan], building: [246, 84, t.build], reviewing: [361, 102, t.review], verifying: [490, 92, t.review], verified: [610, 86, t.done], merged: [718, 86, t.done],
    designing: [26, 98, t.plan], "awaiting you": [150, 132, 0], "pr-ready": [710, 94, 0], replan: [135, 80, t.plan], held: [252, 72, 0], repairing: [434, 98, t.build], concluded: [694, 110, t.done] };
  const row = { designing: top, "awaiting you": top, "pr-ready": top, replan: low, held: low, repairing: low, concluded: low };
  const at = (n) => row[n] ?? y, c = (n) => S[n][0] + S[n][1] / 2, end = (n) => S[n][0] + S[n][1], go = (d, k = t.line2) => line(d, k, { head: 1 });
  const moves = [], move = (a, b, d, k) => { moves.push(`${a}>${b}`); return go(d, k); };
  const across = (a, b) => move(a, b, `M${end(a) + 4} ${at(a) + BOX / 2} H${S[b][0] - 5}`), up = (a, b, x) => move(a, b, `M${x} ${low - 4} V${y + BOX + 5}`), down = (a, b, x) => move(a, b, `M${x} ${at(a) + BOX + 4} V${at(b) - 5}`);
  const parts = [
    SPINE.slice(1).map((n, i) => across(SPINE[i], n)), across("designing", "awaiting you"),
    move("framed", "designing", `M${c("framed")} ${y - 4} V${top + BOX + 5}`), down("awaiting you", "briefed", c("briefed")), up("replan", "briefed", c("replan")), down("building", "held", c("building") - 10), up("held", "building", c("building") + 10),
    move("verified", "pr-ready", `M${c("verified")} ${y - 4} V${top + BOX / 2} H${S["pr-ready"][0] - 5}`), down("pr-ready", "merged", c("merged")),
    move("reviewing", "repairing", `M${c("reviewing") - 14} ${y + BOX + 4} V${low + BOX / 2} H${S.repairing[0] - 5}`, t.back), move("verifying", "repairing", `M${c("verifying") + 12} ${y + BOX + 4} V${low + BOX / 2} H${end("repairing") + 5}`, t.back),
    move("repairing", "reviewing", `M${c("repairing")} ${low - 4} V${low - 28} H${c("reviewing") + 14} V${y + BOX + 5}`), move("verifying", "concluded", `M${c("verifying") + 32} ${y + BOX + 4} V${low + BOX / 2} H${S.concluded[0] - 5}`),
    Object.entries(S).map(([n, [x, w, k]]) => (k ? step(t, x, at(n), w, n, k) : yours(t, x, at(n), w, n))),
    text(c("verified") - 14, top + 25, "autopilot is off", t.muted, { anchor: "end" }),
    mid(c("held"), low + BOX + 28, "a product question", t.muted), mid(c("repairing") + 6, low + BOX + 28, "a finding, up to 3 rounds", t.back), text(R, low + BOX + 28, "nothing to merge", t.muted, { anchor: "end" }),
    dot(L + 6, 323, 5, t.you), text(L + 19, 329, "waits for you", t.muted), text(R, 329, "not drawn: abandoned, and the moves back", t.muted, { anchor: "end" }),
  ];
  const states = [...Object.keys(S), "abandoned"].map((n) => n.replace(" ", "-")).sort().join(", "), wanted = Object.keys(NEXT).sort().join(", ");
  if (states !== wanted) throw new Error(`scripts/graphics.mjs draws the states ${states}, but packages/sage-core/routes.mjs has ${wanted}: draw each state`);
  const table = Object.entries(NEXT).flatMap(([from, to]) => to.map((n) => `${from}>${n}`.replace("awaiting-you", "awaiting you")));
  const missed = table.filter((m) => !moves.includes(m) && !BACK.includes(m)), extra = moves.filter((m) => !table.includes(m) && !m.endsWith(">repairing"));
  if (missed.length || extra.length) throw new Error(`scripts/graphics.mjs and the table of moves in packages/sage-core/routes.mjs differ: not drawn ${missed.join(", ") || "none"}; drawn but not in the table ${extra.join(", ") || "none"}`);
  return draw(t, 352, parts, "The states of a task: framed, briefed, building, reviewing, verifying, verified, merged. A task with a design goes to designing, then awaiting you, then briefed. A product question moves a building task to held until your answer. Replan goes back to briefed. A finding moves the task to repairing, then back to reviewing: after 3 rounds by default, the task is held. An investigation, or a fix with no change, ends concluded. With autopilot off, a verified task waits in pr-ready for your merge.");
}

function arena(t) {
  const m = 131, go = (d) => line(d, t.line2, { head: 1 }), rows = [["Candidate 1", "angle: fewest taps", 24], ["Candidate 2", "angle: most control", 100], ["Candidate 3", "angle: same screens", 176]];
  const fan = (x, y, to, end) => go(y === end ? `M${x} ${y} H${to}` : `M${x} ${y} C${x + 28} ${y}, ${to - 30} ${end}, ${to} ${end}`);
  return draw(t, 302, [
    rows.map(([, , y]) => [fan(150, m, 202, y + 31), fan(404, y + 31, 450, m)]), go(`M645 ${m} H670`),
    card(t, L, m - 38, 120, 76, "One brief", "same for all", t.plan), rows.map(([n, a, y]) => card(t, 208, y, 192, 62, n, a)),
    card(t, 456, m - 49, 185, 98, "Arena judge", ["scores all three,", "joins the best parts"], t.review), card(t, 676, m - 38, 128, 76, "Final version", "only one", t.done),
    line(`M${L} 254 H${R}`, t.line, { sw: 1 }), text(L, 284, "A design goes to the PE check, then to you. A build goes to the reviews and QA.", t.muted),
  ], "The arena: one brief goes to three candidates, each with a different angle. The arena judge scores them against a rubric that they do not see, and joins the best parts into one final version. A final design goes to the PE check, then to you. A final build goes through the reviews and QA.");
}

function shared(t) {
  const go = (d) => line(d, t.line2, { head: 1 });
  return draw(t, 300, [
    go("M218 94 V113"), go("M612 94 V113"), go("M415 188 V207"),
    card(t, L, 24, 384, 66, "Claude Code", "plugin: hooks, agents, skills"), card(t, 420, 24, 384, 66, "Codex", "plugin: hooks, tools, skills"),
    card(t, L, 118, R - L, 66, "One shared core", "routes, rules, merge check and the board"), card(t, 220, 212, 390, 66, "One logbook for each project", "when you share it between the two"),
  ], "One shared core, two thin adapters: the Claude Code plugin and the Codex plugin use the same routes, rules, merge check and board. When you share a project's logbook, both write to that one logbook.");
}

const evalBarChart = ({ title, rows, max, notes, label, goal }) => (t) => {
  const rowH = goal ? 86 : 62, top = goal ? 108 : 76, w = (v) => +Math.max(2, (622 * v) / max).toFixed(1), aim = { rx: 3, fill: t.card, stroke: t.line2 };
  const ny = top + rows.length * rowH + 6;
  return draw(t, ny + notes.length * 25 + 8, [
    text(L, 44, title, t.text, { weight: 600 }), goal ? [rect(L, 60, 20, 14, { rx: 3, fill: t.build }), text(54, 73, "today, measured", t.muted), rect(240, 60, 20, 14, aim), text(268, 73, goal, t.muted)] : [],
    rows.map(([name, v, said, g, gSaid], i) => { const y = top + i * rowH; return [text(L, y, name, t.text), rect(L, y + 9, w(v), 22, { rx: 3, fill: t.build }), text(L + w(v) + 10, y + 27, said, t.text, { weight: 600 }), goal ? [rect(L, y + 37, w(g), 18, aim), text(L + w(g) + 10, y + 53, gSaid, t.muted)] : []]; }),
    notes.map((n, i) => text(L, ny + 6 + i * 25, n, t.muted)),
  ], label);
};

const GRAPHICS = {
  loop, lifecycle, arena, shared,
  "eval-baseline-time": evalBarChart({
    title: "Where the time to merge goes",
    max: 70,
    rows: [["No agent runs", 60.5, "60.5%"], ["Review runs", 10.4, "10.4%"], ["Only the lead runs", 10.0, "10.0%"], ["Build runs", 8.4, "8.4%"], ["A question to the owner is open", 5.6, "5.6%"], ["Repair runs", 4.5, "4.5%"], ["Design runs", 0.5, "0.5%"]],
    notes: ["Measured: 246 merged pull requests, 2,586 elapsed hours,", "the 30 days to 11 Dec 2026, from the first run to the merge."],
    label: "Where the time to merge goes, measured over 246 merged pull requests and 2,586 elapsed hours in the 30 days to 11 December 2026: no agent runs 60.5%, review runs 10.4%, only the lead runs 10.0%, build runs 8.4%, a question to the owner is open 5.6%, repair runs 4.5%, design runs 0.5%.",
  }),
  "eval-debloat-tokens": evalBarChart({
    title: "Where the agent tokens go",
    max: 50,
    rows: [["Reviews and QA", 42.7, "42.7%"], ["Build", 38.4, "38.4%"], ["Lead", 11.2, "11.2%"], ["Investigate", 4.3, "4.3%"], ["Design and PE check", 3.4, "3.4%"]],
    notes: ["Measured: share of weighted tokens, 1,500 Claude runs,", "1,026 million weighted tokens in all."],
    label: "Where the agent tokens go, measured as the share of weighted tokens of 1,500 Claude runs, 1,026 million in all: reviews and QA 42.7%, build 38.4%, lead 11.2%, investigate 4.3%, design and PE check 3.4%.",
  }),
  "eval-judges-fixes": evalBarChart({
    title: "Review runs that led to a blocking fix",
    max: 20,
    rows: [["Code review", 83 / 6.36, "83 of 636 (13%)"], ["UX review", 18 / 1.86, "18 of 186 (10%)"], ["Security review", 30 / 3.49, "30 of 349 (9%)"], ["QA", 41 / 6.16, "41 of 616 (7%)"]],
    notes: ["Measured: 8 Nov to 10 Dec 2026. A blocking fix is a fixed", "medium or high finding of the run."],
    label: "Review runs that led to a blocking fix, measured from 8 November to 10 December 2026: code review 83 of 636 (13%), UX review 18 of 186 (10%), security review 30 of 349 (9%), QA 41 of 616 (7%).",
  }),
  "eval-speed-steps": evalBarChart({
    title: "A small pull request: minutes by step",
    max: 24,
    goal: "5-minute budget, a goal",
    rows: [["Build to the first push", 22.0, "22.0 min", 2.0, "2.0"], ["Review, after CI", 7.6, "7.6 min", 1.5, "1.5, beside CI"], ["CI", 6.7, "6.7 min", 1.5, "1.5, beside the review"], ["The lead waits for CI before the review", 6.0, "6.0 min", 0, "0"], ["CI and reviews done to the merge", 1.2, "1.2 min", 0.3, "0.3"], ["Start: the lead's turn", 0.8, "0.8 min", 0.3, "0.3"]],
    notes: ["Measured medians from 30 Nov 2026. Step medians do not add", "up to the median path of 53 minutes."],
    label: "A small pull request, minutes by step. Measured medians from 30 November 2026, then the 5-minute budget, a goal: build to the first push 22.0, budget 2.0; review after CI 7.6, budget 1.5 beside CI; CI 6.7, budget 1.5 beside the review; the lead waits for CI before the review 6.0, budget 0; CI and reviews done to the merge 1.2, budget 0.3; start, the lead's turn, 0.8, budget 0.3. Step medians do not add up to the median path of 53 minutes.",
  }),
  "eval-check-classes": evalBarChart({
    title: "What could have caught each review catch",
    max: 80,
    rows: [["Only judgment", 69, "69%"], ["A contract test from the acceptance lines", 23, "23%"], ["A generic check (lint, replay, size)", 5, "5%"], ["A check that exists", 2, "2%"]],
    notes: ["Measured: a hand sort of 98 review catches (fixed medium or", "high findings). Checkable in all: 31%."],
    label: "What could have caught each review catch, measured by a hand sort of 98 review catches, which are fixed medium or high findings: only judgment 69%, a contract test from the acceptance lines 23%, a generic check such as a lint, a replay or a size check 5%, a check that exists 2%. Checkable in all: 31%.",
  }),
  "eval-replay-rates": evalBarChart({
    title: "The code reviewer on 25 past heads",
    max: 100,
    rows: [["Known problem named at medium or high", 7 / 0.34, "7 of 34 (21%; range 10 to 37%)"], ["Known problem named at any severity", 12 / 0.34, "12 of 34 (35%; range 21 to 52%)"], ["Clean head: a medium or high finding", 25, "2 of 8 (25%; range 7 to 59%)"], ["Heads whose two reviews differ", 40, "8 of 20 (40%; range 22 to 61%)"]],
    notes: ["Measured: 42 reviews with a report, 11 Dec 2026. Range: 95% Wilson.", "Differ: one review has a medium or high finding, the other has none."],
    label: "The code reviewer on 25 past heads, measured over 42 reviews with a report on 11 December 2026, with 95% Wilson ranges: known problem named at medium or high 7 of 34 (21%, range 10 to 37%); known problem named at any severity 12 of 34 (35%, range 21 to 52%); clean head with a medium or high finding 2 of 8 (25%, range 7 to 59%); heads whose two reviews differ on any medium or high finding 8 of 20 (40%, range 22 to 61%).",
  }),
};

export const files = () => Object.entries(GRAPHICS).flatMap(([name, picture]) => Object.entries(THEMES).map(([theme, t]) => [`${name}-${theme}.svg`, picture(t)]));

if (isMain(import.meta.url)) {
  const all = files();
  mkdirSync(OUT, { recursive: true });
  for (const [file, svg] of all) writeFileSync(join(OUT, file), svg);
  console.log(`drew ${all.length} files in docs/assets`);
}

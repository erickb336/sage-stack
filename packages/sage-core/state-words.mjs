const BUILT = "built", MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const checked = ({ ready, refused }) => ready ? "ready to merge" : refused ? "the merge check refused it" : "checks passed";
const PHRASE = {
  __proto__: null,
  framed: f => f.agents ? `in ${f.step ?? "the plan"}` : "not started",
  designing: () => "in design",
  "awaiting-you": f => f.asked ? "in design" : "you answered; the chief moves it on",
  briefed: f => f.step ? `${f.step} starts next` : "briefed",
  building: f => `in ${f.step ?? "progress"}`,
  held: f => f.agents ? "goes on hold when the work ends" : "held by the chief",
  reviewing: f => f.made === BUILT ? `built, in review${f.clean === null ? "" : `, ${f.clean} of ${f.required} ${f.required === 1 ? "cycle" : "cycles"} clean`}`
    : f.made ? `${f.made}, in the evidence review${f.clean === null || f.required < 2 ? "" : `, ${f.clean} of ${f.required} reviews clean`}` : "in review",
  repairing: f => f.made && f.step ? `${f.made}, in ${f.step}` : "in repair",
  replan: () => "the chief makes a new plan",
  verifying: f => f.step ? `the last checks before ${f.step}` : "the last checks",
  verified: f => f.review ? "waits for review" : f.made === BUILT ? checked(f) : f.made ? "ready to conclude" : "ready",
  "pr-ready": f => PHRASE.verified(f),
  merged: f => `merged${f.day}`,
  concluded: f => f.made === BUILT ? `closed with no merge${f.day}` : `concluded${f.day}`,
  abandoned: () => "stopped for good",
};
const ENDS = { __proto__: null, merged: "done", concluded: "done", abandoned: "stopped" };
const OPEN = Object.keys(PHRASE).filter(state => !ENDS[state]);
const AGENT = {
  __proto__: null,
  lead: ["lead", "runs the task and its checks", "The lead's report"],
  designer: ["designer", "draws the first screens", "Design"],
  pe: ["engineering checker", "checks the plan before anyone builds it", "Check of the plan"],
  "arena-judge": ["judge", "compares the versions and picks the best", "Comparison"],
  implementer: ["builder", "writes the change and its tests", "Build"],
  investigate: ["researcher", "looks for the cause", "Research"],
  "code-reviewer": ["code reviewer", "reads the change for mistakes", "Code review"],
  "security-reviewer": ["security reviewer", "looks for ways to misuse the change", "Security review"],
  "ux-reviewer": ["screen reviewer", "compares the screens with the design", "Screen review"],
  qa: ["tester", "uses the app as a person would", "Test"],
  "evidence-review": ["report checker", "checks that a report proves what it says", "Check of the report"],
};
export const agentWord = role => AGENT[role]?.[0] ?? controlsShown(role);
export const designName = (versions, all) => versions === 1 || all === 1 ? "The design" : versions ? `The design, ${versions} versions` : `${all} designs to compare`;
export const reportName = role => AGENT[role]?.[2] ?? `Report of the ${agentWord(role)}`;
export const agentDoes = role => AGENT[role] ? `It ${AGENT[role][1]}.` : null;
export const cap = text => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const MARKED = /((?<!\/)\*{2,3}|`+|(?<![\p{L}\p{N}])__(?!\w+__)|(?<![\p{L}\p{N}*/])\*(?=[\p{L}\p{N}\p{Pi}"'(`_])|(?<![\p{L}\p{N}_])_(?!_))(?=\S)(.*?\S)(?!(?<=\/)\*)\1(?![\p{L}\p{N}])/gu, LONG_LINE = 2000;
function unmarked(line) {
  if (line.length < LONG_LINE) line = line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  for (let before = null; before !== line && line.length < LONG_LINE;) { before = line; line = line.replace(MARKED, "$2"); }
  return line;
}
export const plainWords = text => String(text ?? "").replace(/\r\n?|\\r\\n|\\n/g, "\n").replace(/^[ \t]*(?:```.*|~~~.*|[-*_=]{3,})[ \t]*$/gm, "").replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?)/gm, "").split("\n").map(unmarked).join("\n").trim();
export const andOf = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] ?? "";
const dayOf = at => { const when = typeof at === "number" ? at : Date.parse(at); return Number.isFinite(when) ? ` ${new Date(when).getDate()} ${MONTHS[new Date(when).getMonth()]}` : ""; };
const factsOf = card => ({ asked: !!card?.reasons?.length, step: card?.loop?.name || null, made: card?.loop?.build ? BUILT : card?.loop?.investigate ? "report written" : null,
  clean: card?.loop?.cycles?.clean ?? null, required: card?.loop?.cycles?.required ?? 1, day: dayOf(card?.completedAt), agents: (card?.agents ?? []).length, review: !!card?.mergeCheck?.review, ready: !!card?.mergeCheck?.ok, refused: !!card?.mergeCheck?.refused });
export const MOVED_COPY = "the task moved to the shared logbook, and its work goes on there. This old copy is read-only";
export const endOf = task => task.moved ? "moved" : ENDS[task.state] ?? null;
const phraseOf = card => card.moved ? MOVED_COPY : PHRASE[card.state](factsOf(card));

export function taskWord(card) {
  const { state, waitLine = null } = card ?? {}, reasons = card?.reasons ?? [], problems = card?.problems ?? [];
  if (ENDS[state]) return { word: ENDS[state], reason: `${cap(phraseOf(card))}.` };
  if (!PHRASE[state]) return { word: null, reason: `The board cannot read the state "${state}".` };
  if (reasons.length) return { word: "needs you", reason: reasons[0].text };
  if (card?.mergeCheck?.review) return { word: "waiting", reason: card.mergeCheck.text };
  if (waitLine && ["framed", "briefed"].includes(state)) return { word: "waiting", reason: waitLine.text };
  return { word: state === "framed" ? "not started" : "in progress", reason: problems[0]?.text ?? `${cap(phraseOf(card))}.` };
}

const sentence = text => text.replace(/[^.?!]$/, "$&.");
const IN_CHAT = "Answer in the chief's chat.";
const lostRow = (project, need) => `In ${project}: ${sentence(need.question)} Repair the logbook, then tell me what you changed.`;
const repairRequest = project => `The board cannot read the logbook of ${project}. Repair the logbook, then tell me what you changed.`;
const UNREAD = { rung: "problem", unread: true, request: repairRequest };
export const NEEDS = {
  __proto__: null,
  gate: { rung: "question" },
  design: { rung: "question" },
  merge: { rung: "question", next: "Merge it in the chief's chat. The chief runs the merge check first.", there: "say there to merge it", say: (task, need) => `Merge ${need.pr ? `${prName(need.pr)}, ${task},` : task} into main?${need.unchecked ? " The board has not checked it." : ""}` },
  move: { rung: "question" },
  lost: { rung: "problem", say: () => "The approval of a milestone is lost.", request: lostRow }, stuck: { rung: "problem", next: IN_CHAT },
  missing: { rung: "problem", say: () => "A milestone is missing from the logbook.", request: lostRow }, orphan: { rung: "problem", say: () => "A task is missing from the logbook.", request: lostRow },
  unread: UNREAD, logbook: UNREAD, milestones: UNREAD, releases: UNREAD,
  limit: { rung: "problem", unread: true, request: project => `The logbook of ${project} is larger than the board's read limit, so the board shows only a part of it. Open a task that raises the limit, then tell me what you changed.` }, source: { rung: "problem", unread: true },
};
const OTHER_NEED = { rung: "question" };
export const needRow = need => NEEDS[need?.kind] ?? OTHER_NEED;
export function nextStep(need, stop) {
  const { rung, next, there = "answer there" } = needRow(need), step = next ?? (rung === "question" && !(need.gate && need.options?.length) ? IN_CHAT : null);
  return step && stop ? `Open a chat ${folderText(stop.folder)}, and ${there}.` : step;
}
const neverOf = (wait, nameOf) => wait.odd ? "its waits cell is not a task id" : wait.breakdown ? `the breakdown of its milestone is ${wait.breakdown.state === "dropped" ? "dropped" : "lost"}`
  : wait.loop ? `its waits make a loop through ${nameOf(wait.id)}` : wait.state === null ? `${wait.id} is not in the logbook` : `${nameOf(wait.id)} was stopped`;
export function waitText({ waits = [] }, nameOf, before = "after") {
  const never = waits.filter(wait => wait.never);
  if (never.length) return `because ${andOf(never.map(wait => neverOf(wait, nameOf)))}`;
  return `${before} ${andOf(waits.map(wait => wait.breakdown ? wait.breakdown.state === "changing" ? "the new breakdown" : "your approval of the breakdown" : nameOf(wait.id)))}`;
}
export function taskSentence(card, nameOf = id => id) {
  const { word } = taskWord(card), ended = ENDS[card.state], still = hasStopped(card.act), agents = ended || still ? 0 : (card.agents ?? []).length;
  const waiting = !!word && !ended && !!card.waitLine && ["framed", "briefed"].includes(card.state), never = waiting && !!card.waitLine.never;
  const said = !ended && caseOf(card).says?.(card, {}) || (!word ? `the board cannot read the state "${card.state}"` : waiting ? `${never ? "cannot start, " : ""}${waitText(card.waitLine, nameOf, "waits for")}` : phraseOf(card));
  const mark = card.problems?.length || still ? "problem" : never ? "cannot start" : !word ? "unknown" : ended ?? (agents ? "in progress" : card.state === "framed" && !waiting ? "not started" : "waiting");
  return { says: `${said}${agents ? `, ${agents} ${agents === 1 ? "agent" : "agents"} at work` : ""}`, mark: MARKS[mark] };
}

export function milestoneSentence(milestone) {
  const { state, merged, total, abandoned = [], moving = 0, waiting = 0, cannotStart = [] } = milestone, asked = MILESTONE[state];
  const done = state === "done";
  const says = asked && asked[0] !== "needs you" ? asked[1].charAt(0).toLowerCase() + asked[1].slice(1, -1) : done ? `done, ${merged === total ? `all ${total}` : `${merged} of ${total}`} ${total === 1 ? "task" : "tasks"} merged${abandoned.length ? `, ${abandoned.length} abandoned` : ""}${dayOf(milestone.doneAt)}`
    : [`${merged} of ${total} ${total === 1 ? "task" : "tasks"} merged`, moving && `${moving} at work`, waiting && `${waiting} waiting`, cannotStart.length && `${cannotStart.length} cannot start`].filter(Boolean).join(", ");
  return { says, needsYou: asked?.[0] === "needs you" };
}

const MILESTONE = {
  __proto__: null,
  proposed: ["needs you", "Its breakdown waits for your answer."],
  lost: ["needs you", "The logbook lost its breakdown gate. Ask the chief to repair it."],
  stuck: ["needs you", "Its pilot stopped. Choose a new pilot, or drop the milestone."],
  changing: ["in progress", "You asked for changes. The chief revises the breakdown."],
  dropped: ["stopped", "You dropped it."],
};

export function milestoneWord({ state }, words = []) {
  return MILESTONE[state] ? { word: MILESTONE[state][0], reason: MILESTONE[state][1] } : releaseWord(words);
}

export function releaseWord(words = []) {
  const done = words.filter(word => word === "done").length, stopped = words.filter(word => word === "stopped").length;
  const count = `${done} of ${words.length} done.`;
  if (!words.length) return { word: "not started", reason: "Nothing is in it yet." };
  if (stopped === words.length) return { word: "stopped", reason: "Each item is stopped." };
  if (done + stopped === words.length) return { word: "done", reason: count };
  if (words.every(word => word === "not started" || word === "waiting")) return { word: "not started", reason: "Nothing in it has started." };
  return { word: "in progress", reason: count };
}

export const PRIORITIES = ["P0", "P1", "P2", "P3"];
export const WORDS = ["not started", "waiting", "needs you", "in progress", "done", "stopped"];
export const LOOK_AT_IT = "Look at it", STOPPED_NO_REPORT = "Stopped without a report", ACTIVITY_UNKNOWN = "activity unknown";
export const FLAGS = ["failed", "blocked", LOOK_AT_IT, STOPPED_NO_REPORT];
export const UNKNOWN = "unknown", MILESTONE_UNKNOWN = "Milestone unknown", CANNOT_TELL = "The board cannot tell.";
export const MARKS = { __proto__: null, "not started": "○", waiting: "⧗", "needs you": "?", "in progress": "▶", done: "✓", stopped: "■", problem: "!", unknown: "◌", milestone: "◫", release: "◎", "cannot start": "⊘" };
export const KINDS = { design: ["◇", "Design"], ui: ["▢", "UI"], orchestration: ["⋈", "Orchestration"], optimization: ["↗", "Optimization"], "bug-fix": ["✱", "Bug fix"], logbook: ["≡", "Logbook"], docs: ["¶", "Docs"], security: ["▲", "Security"], providers: ["⊞", "Providers"], checks: ["⊨", "Checks"], eval: ["⌖", "Eval"] };

const each = (keys, word) => Object.fromEntries(keys.map(key => [key, [word]]));
const ended = Object.fromEntries(Object.entries(ENDS).map(([state, word]) => [state, [word]]));
const JOINS = /[\p{L}\p{M}]/u, NOT_JOINED = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u, PICTURE = /\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]?$/u;
const joined = (c, before, after) => JOINS.test(before.slice(-1)) && JOINS.test(after[0] ?? "") && !NOT_JOINED.test(before.slice(-1)) && !NOT_JOINED.test(after[0])
  || c === "\u200d" && PICTURE.test(before) && /^\p{Extended_Pictographic}/u.test(after);
export const markKept = (c, before, after) => /[\u200c\u200d]/.test(c) ? joined(c, before, after)
  : /[\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}]/u.test(c) && (/[\p{Extended_Pictographic}\p{Ideographic}]$/u.test(before) || /[#*0-9]$/.test(before) && after[0] === "\u20e3");
const hex = c => c.codePointAt(0).toString(16).padStart(4, "0");
export const controlsShown = (text, keepLines = false) => String(text ?? "").replace(/\u{1f3f4}[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]{2,6}\u{e007f}|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, (c, at, all) =>
  c.length > 2 || keepLines && "\n\r\t".includes(c) || markKept(c, all.slice(Math.max(0, at - 40), at), all.slice(at + c.length, at + c.length + 2)) ? c
  : ({ "\n": "\\n", "\r": "\\r", "\t": "\\t" })[c] ?? (c.length > 1 ? `\\u{${hex(c)}}` : `\\u${hex(c)}`));
export const headingId = text => `h-${String(text).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "part"}`;
export const SCRIPT_PAGE_NOTE = "This page runs its own scripts in a sandbox. They cannot read the board, your files or other pages, but they can send the text of this page to another site.";
export const OBJECTS = {
  project: { label: "Project", states: {} },
  release: { label: "Release", states: {} },
  milestone: { label: "Milestone", states: Object.fromEntries(Object.entries(MILESTONE).map(([state, [word]]) => [state, [word]])) },
  task: { label: "Task", states: { ...each(OPEN, "in progress"), framed: ["not started"], ...ended } },
  agent: { label: "Agent", states: { __proto__: null,
    queued: ["waiting"], running: ["in progress"], done: ["done"], question: ["needs you"], failed: ["stopped", "failed"], blocked: ["stopped", "blocked"],
    work: ["in progress"], wait: ["waiting"],
  } },
  question: { label: "Question", states: {} },
  "pull request": { label: "Pull request", states: {} },
  chief: { label: "Chief", states: { live: ["in progress"], quiet: ["waiting"], waits: ["needs you"], stopped: ["stopped"] } },
};
export const STEPS = { done: ["done"], run: ["in progress"], need: ["needs you"], wait: ["not started"], idle: ["waiting"], stale: ["in progress", LOOK_AT_IT], lost: ["in progress", STOPPED_NO_REPORT], fail: ["done", "failed"], blocked: ["in progress", "blocked"] };

export const shown = ([word, flag] = []) => ({ word: word ?? UNKNOWN, flag: flag ?? null, mark: flag ? MARKS.problem : MARKS[word] ?? MARKS.unknown, text: !word ? UNKNOWN : flag ? `${word} · ${flag}` : word });
export const runWord = (status, flag = null) => {
  const word = shown(OBJECTS.agent.states[status]);
  return flag && word.word !== UNKNOWN ? { ...word, flag: flag.text, mark: flag.level === "calm" ? word.mark : MARKS.problem, text: `${word.text} · ${flag.text}` } : word;
};
export const isStopped = run => run.status === "running" && run.flag?.level === "red";
const ENDED_NOTE = { __proto__: null, failed: [`${MARKS.problem} failed`, "rd"], blocked: ["blocked", ""], question: ["ended with a question", ""] };
export const agentNote = ({ status, flag }) => status === "queued" ? ["waits for a free place", ""] : ENDED_NOTE[status] ?? (flag?.level === "red" ? [`${MARKS.problem} stopped with no report`, "rd"] : flag ? [flag.level === "amber" ? "longer than usual" : "activity not known", ""] : null);
export const prName = number => `PR ${number}`;
export const chiefName = (id, provider) => [provider && `${String(provider).charAt(0).toUpperCase()}${String(provider).slice(1)}`, id].filter(Boolean).join(" · ");

const counted = (count, one) => `${count} ${count === 1 ? one : `${one}s`}`;
export const stoppedAt = (chief) => chief.reason === "ended" ? chief.endedAt : chief.reason === "quiet-8h" || chief.silent ? new Date(Date.parse(chief.heartbeat) + 8 * 3_600_000).toISOString() : chief.heartbeat;
export const chiefMark = (chief) => chief.session === "stopped" ? chief.reason === "ended" ? "ended" : "stopped" : chief.silent ? "quiet" : ["live", "quiet"].includes(chief.session) ? chief.session : UNKNOWN;
const CHIEF_STOPPED = [`${MARKS.stopped} stopped`, "rd"];
export const CHIEF_LOOK = { __proto__: null, live: ["● live", "gd"], quiet: ["◐ quiet", "muted"], stopped: CHIEF_STOPPED, ended: CHIEF_STOPPED, [UNKNOWN]: [`${MARKS.unknown} not known`, "muted"] };
export const ANSWERED_ON = { __proto__: null, board: "on the board", chat: "in the chat", "claude-card": "on a Claude card", "codex-card": "on a Codex card" };
export const DESIGN_OPTIONS = ["Approve", "Approve with your words", "New version"];
export const WORDS_MAX = 1000;
export const answerState = ({ sending }) => sending ? { line: "On its way", row: "answer on its way", says: "Your answer is on its way." }
  : { line: "Sent", row: "answer sent", says: "Your answer is sent. The chief goes on when it picks it up." };
export const withWords = (words) => `${DESIGN_OPTIONS[1]}: ${words}`;
const ownWords = (option, answer) => option === DESIGN_OPTIONS[1] && String(answer ?? "").startsWith(withWords(""));
export const answerOption = (options, answer) => options.findIndex((option) => option === answer || ownWords(option, answer));
const ANSWER_CODE = /^([a-z0-9]{1,3})\s*[·:.)-]\s*/i, answerCode = (text) => ANSWER_CODE.exec(String(text).trim())?.[1].toLowerCase() ?? null;
export const answerNames = (label, answer, batch = false) => {
  const a = String(label).trim().toLowerCase(), b = String(answer ?? "").trim().toLowerCase(), own = answerCode(label);
  return ownWords(label, answer) || a === b || a.replace(ANSWER_CODE, "") === b || own !== null && (own === b || own === answerCode(answer) || batch && /\d/.test(own) && b.split(/[\s,;]+/).includes(own));
};

export const WHAT_IS_THIS = "sage runs AI agents on code projects. In each project a chief (an AI session) plans the tasks, agents build and review them, and you answer questions and approve merges.";
const STEP = { __proto__: null, designing: "Plan", "awaiting-you": "Plan", replan: "Plan", briefed: "Build", building: "Build", repairing: "Build", held: "Build", reviewing: "Review", verifying: "Review", verified: "Review", "pr-ready": "Review", merged: "Done", concluded: "Done" };
export const UP_NEXT = "Up next", FREE = "free to start";
export const stepOf = task => STEP[task.state] === "Done" || task.state === "abandoned" ? "Done" : !task.agents && (task.state === "framed" || task.waits) ? UP_NEXT : task.state === "framed" ? "Plan" : STEP[task.state] ?? UP_NEXT;
export const NO_AGENT = "no agent works on it now";
export const isKnown = state => state === "framed" || !!STEP[state];
export const STEP_OF_ROLE = { __proto__: null, designer: "Plan", pe: "Plan", "arena-judge": "Plan", implementer: "Build", investigate: "Build", "code-reviewer": "Review", "security-reviewer": "Review", "ux-reviewer": "Review", qa: "Review", "evidence-review": "Review" };
export const markOf = run => run.candidate ? "Plan" : run.role === "lead" ? "Lead" : STEP_OF_ROLE[run.role];
const LONG_TIME = 600;
export function spentWords(minutes, round = Math.floor) {
  if (minutes < 60) return minutes < 1 ? "under 1 min" : `${Math.floor(minutes)} min`;
  const rest = Math.floor(minutes % 60);
  return minutes >= LONG_TIME || !rest ? `${round(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${String(rest).padStart(2, "0")}`;
}
export const rangeWords = ({ low, high }) => low === high ? spentWords(high) : `${high < 60 ? low : spentWords(low)} to ${spentWords(high, Math.ceil)}`;
export const finishWords = finish => finish?.high ? `${rangeWords(finish)} left` : finish?.longer ? "longer than usual" : finish?.unknown ? "likely finish not known" : "no estimate yet";
export const WENT_DAYS = 30, WENT_NEWEST = 3;
export const FINISH_FROM = "From finished tasks of the same size in the same project.";
const DOES = { __proto__: null, repairing: task => task.agents ? "fixing a problem" : "a problem to fix", held: task => task.agents ? "an agent works" : "on hold by the chief" };
export const doesMore = task => DOES[task.state]?.(task) ?? null;
export const doesNow = task => doesMore(task) ?? `in ${stepOf(task)}`;
const yourWords = act => `you said “${act.words.replace(/[.\s]+$/, "")}”`;
export const heldWords = act => `on hold: ${yourWords(act)}`;
export const stoppedHead = ({ name, chief, at }, clock) => chief ? `The chief of ${name} stopped at ${clock(at)}.` : `${name} has no chief.`;
const chatOf = provider => `a ${provider.charAt(0).toUpperCase()}${provider.slice(1)} chat`;
const why = ({ act: { chief } }, { at, name }) => chief === "none" ? "because no chat works as its chief" : chief === "stopped" ? `because ${name ? `the chief of ${name}` : "its chief"} stopped`
  : chief === "quiet" ? "and its chief is quiet" : "and the board cannot tell if its chief works";
const stoppedIn = (task, facts) => `stopped in ${stepOf(task)}${facts.at ? ` at ${facts.at}` : ""}, ${why(task, facts)}`;
const lastChecks = () => "the checks before the merge run";
const YOURS = ["Needs you", "am"], waitsForYou = () => "waits for you";
const byItself = ({ act: { chief } }) => chief === "quiet" ? "Merges by itself, its chat is quiet" : "Merges by itself";
const checkedFirst = task => task.mergeCheck?.ok ? "ready to merge" : "not checked by the board";
const CASES = {
  __proto__: null,
  asked: { tag: YOURS, row: waitsForYou, says: () => "waits for your answer" },
  merge: { tag: YOURS, row: waitsForYou, says: task => `${checkedFirst(task)}. Autopilot is off, so the merge waits for you` },
  unsure: { tag: YOURS, row: waitsForYou, says: task => `${checkedFirst(task)}. The board cannot tell if autopilot is on, so the merge waits for you` },
  odd: { tag: ["A problem", "rd"], row: () => "state not known" },
  held: { tag: ["On hold", ""], row: ({ act }) => yourWords(act), says: ({ act }) => heldWords(act) },
  never: { tag: ["Cannot start", "rd"], row: task => task.waits },
  waits: { row: task => task.waits },
  offered: { row: ({ act }) => `waits for ${chatOf(act.to)}`, says: ({ act }) => `waits for ${chatOf(act.to)}` },
  left: { tag: ["Stopped", "rd"], row: ({ act }, { at }) => act.chief === "none" ? "no chat works as its chief" : `chief stopped${at ? ` ${at}` : ""}`, says: stoppedIn },
  stuck: { tag: ["Stopped", "rd"], row: ({ act }) => act.chief === "quiet" ? "its chief is quiet" : "the board cannot tell if its chief works", says: stoppedIn },
  refused: { tag: ["A problem to fix", ""], row: () => "the merge check refused it", says: () => "the merge check refused it, so the chief repairs it" },
  review: { tag: ["Waits for review", ""], row: () => "a teammate approves it on GitHub" },
  merges: { tag: ["Ready to merge", "gd"], row: byItself, says: task => `${checkedFirst(task)}. ${byItself(task).replace("Merges", "It merges").replace(", its", ", but its")}` },
  checks: { tag: ["Checks run", ""], row: lastChecks, says: lastChecks },
};
const STOPPED = ["left", "stuck"];
export const hasStopped = act => STOPPED.includes(act?.case);
const caseOf = task => CASES[task.act?.case] ?? {};
export const caseRow = (task, facts) => caseOf(task).row?.(task, facts) ?? null;
export const caseSays = (task, facts) => task.act?.case === "odd" ? caseRow(task) : hasStopped(task.act) && caseOf(task).says?.(task, facts) || task.says;
export function cardTag(task) {
  const more = doesMore(task);
  return task.act?.case === "merges" && task.merge ? [null, "gd"] : caseOf(task).tag ?? [more ? cap(more) : null, ""];
}
export const goOnRequest = ({ project, task, quiet }) => `No agent works on task ${task.id} "${task.name}" in ${project}.${quiet ? ` The ${quiet.replace("activity", "activity was")}.` : ""} Go on with it, or tell me what stops it.`;
export const START_PHRASE = "sage mode";
const verb = (count, one, many) => count === 1 ? one : many;
export const isDesign = need => need.design || need.kind === "design";
export function questionText(need, task) {
  return !task ? need.question : isDesign(need) ? `Approve the design of ${task}${need.version ? `, ${need.version.charAt(0).toLowerCase()}${need.version.slice(1)}` : ""}?` : needRow(need).say?.(task, need) ?? need.question;
}
const askOf = ({ need, name, task }) => {
  const text = questionText(need, task);
  if (!text) return `${name ?? "A project"} has a question for you.`;
  return name ? `${name}${need.kind === "gate" || isDesign(need) || need.kind === "merge" ? " asks" : ""}: ${text}` : text;
};
const NAMED = 12, theTasks = count => count === 1 ? "task" : `${count} tasks`;
const QUIET_8H = "quiet-8h", folderText = folder => folder ? `in the folder ${folder}` : "in the project's folder";
const repairsOf = { "qa-fail": "its last test failed", "checks-fail": "its automatic checks failed", "merge-refused": "the merge check refused it" };
export const openChat = folder => `you open a chat ${folderText(folder)}`;
const onlyMerge = task => ["verified", "pr-ready"].includes(task.state) && !task.merge;
function taskStop({ task, run, quiet }, at, clock) {
  const failed = run?.status === "failed", when = failed ? run.ended && clock(run.ended) : at, how = `${failed ? "failed" : "stopped"} in ${stepOf(task)}${when ? `, ${when}` : ""}`;
  return run ? how : onlyMerge(task) ? "only the merge is left" : [repairsOf[task.repairs[0]?.kind] ?? doesMore(task) ?? how, quiet && `no agent for ${quiet}`].filter(Boolean).join(", ");
}
function chiefProblem({ name, chief, state, folder, other, tasks }, clock) {
  const count = tasks.length, all = theTasks(count), still = `${count === 1 ? `${tasks[0].task.name} in ${name} stands` : `${count} tasks in ${name} stand`} still.`, at = state === "stopped" ? clock(stoppedAt(chief)) : null, open = `Open a chat ${folderText(folder)} and paste the request.`;
  const [say, more, short, began] = {
    stopped: () => [stoppedHead({ name, chief, at: stoppedAt(chief) }, clock), `Its chat ${chief.reason === QUIET_8H ? "was quiet for 8 hours" : "ended"}, so nobody moves ${count === 1 ? "this task" : "these tasks"}.`, "The chief stopped", ` The chief's chat ${chief.reason === QUIET_8H ? "stopped" : "ended"} at ${at}.`],
    none: () => [stoppedHead({ name }), `No chat works as its chief, so nobody moves ${count === 1 ? "this task" : "these tasks"}.`, "No chief", " No chief's chat works on it now."],
    quiet: () => [still, `${chief?.heartbeat ? `The chief gave its last sign at ${clock(chief.heartbeat)}` : "The chief is quiet"}, so nobody may see it.${tasks.every(({ task }) => onlyMerge(task)) ? " Only the merge is left." : ""}`, "Work stands still", ""],
  }[state]?.() ?? [still, "The board cannot tell if the chief works.", "Work stands still", ""];
  const gone = ["stopped", "none"].includes(state), named = tasks.slice(0, NAMED).map(({ task }) => task.name);
  return { say, more, short, count, wait: `${count === 1 ? "1 task waits" : `${all} wait`}: ${named.join(", ")}${count > NAMED ? ` and ${count - NAMED} more` : ""}.`, rows: tasks.map(item => ({ key: item.task.key, name: item.task.name, said: taskStop(item, at, clock) })), box: `${count === 1 ? "1 task" : all} of ${name} ${count === 1 ? "waits" : "wait"} ${gone ? "for a new chat" : "for its chief"}.`,
    next: gone ? `${other ? `Paste the request in the chat of ${other}, or open` : "Open"}${open.slice(4)} That chat takes up the ${all}.` : `Paste the request in the chief's chat. If that chat is gone, open${open.slice(4)}`,
    copy: `Take up the work of ${name}.${began} ${count === 1 ? "This task waits" : "These tasks wait"}: ${named.join(", ")}${count > NAMED ? ` and ${count - NAMED} more` : ""}. Go on with ${count === 1 ? "it" : "each one"}, or tell me what stops it.` };
}
const PROBLEM = {
  unread: ({ name, blind, kinds }) => ({ say: blind ? `The board cannot say if ${name} needs you.` : `The logbook of ${name} ${kinds.includes("limit") ? "is too large for the board" : "needs a repair"}.` }),
  source: () => ({ say: "The board cannot say what needs you." }),
  board: ({ read }) => ({ say: `The board cannot say ${read ? "for sure " : ""}what needs you.` }),
  chief: chiefProblem,
  task: ({ name, task }) => ({ project: name, say: `${task.name} cannot go on.`, more: `${cap(task.says)}.`, copy: `Look at task ${task.id} "${task.name}" in ${name}. The board says: ${task.says}. Repair it, or tell me what stops it.`, next: "Paste the request in the chief's chat." }),
  need: ({ name, need, task, text }) => {
    const { say, more, request } = needRow(need);
    return { project: name, say: say?.(task) ?? sentence(need.question), more: more ?? text, copy: request?.(name, need) };
  },
};
export function problemWords(problem, { clock, named }) {
  const { project, say, more = null, copy = null, next = problem.need ? nextStep(problem.need) : null, ...rest } = PROBLEM[problem.kind](problem, clock);
  return { say: named && project ? `${project}: ${say}` : cap(say), more, copy, next, ...rest };
}
export const TABLE_FACTS = { tasks: "its tasks", runs: "its agents", findings: "the findings", ledger: "the review results", gates: "the questions", decisions: "the done times and decisions of its tasks", milestones: "the milestones" };
export function missingWords({ name, unread = [], problem, books }, kinds) {
  const missing = unread.map(({ tables, logbook }) => `${tables.includes("tasks") ? TABLE_FACTS.tasks : tables.length ? andOf(tables.map(table => TABLE_FACTS[table])) : "the part that is too large to read"}${books.length > 1 ? ` (${logbook})` : ""}`);
  return missing.length || problem ? { head: `The board cannot read all of ${name}.`, text: missing.length ? `This page leaves out ${andOf(missing)}.` : sentence(cap(problem)),
    copy: [...new Set((kinds.length ? kinds : ["logbook"]).map(kind => NEEDS[kind].request(name)))].join(" ") } : null;
}
const OLD_READ = {
  read: where => [`The board cannot read ${where ?? "the logbooks"} now.`, "It tries again by itself."],
  watch: () => ["The board cannot see changes of the logbooks now.", "If this stays, stop the board and type show board in a chief's chat."],
  changing: where => [`${where ?? "A logbook"} changed during each new read.`, "The board tries again by itself."],
};
export const HEADLINE_LABELS = { behind: "Not updated", start: "Start", question: "Needs you", problem: "Problem", moving: "All is well", quiet: "All is quiet" };
export const oneOf = count => ` · 1 of ${count}`;
const L = HEADLINE_LABELS;
export function oldReadWords({ projects, why }) {
  const [what, again] = OLD_READ[why](projects.length ? andOf(projects) : null);
  return `${what} A new question may not show yet. ${again}`;
}
export const HEADLINE = {
  behind: f => ({ label: L.behind, say: `Not updated since ${f.clock(f.model.at)}.` }),
  start: f => ({ label: L.start, say: `${f.model.projects.length ? "Every project is archived" : "No project yet"}. Start a chief in a project, and its work shows here.` }),
  question: f => ({ label: f.questions.length > 1 ? L.question + oneOf(f.questions.length) : L.question, say: askOf(f.questions[0]) }),
  problem: f => ({ label: L.problem, say: problemWords(f.problems[0], { clock: f.clock, named: true }).say }),
  moving: f => {
    const [one] = f.working, more = one.tasks > 1 ? ` and ${counted(one.tasks - 1, "more task")}` : "";
    return { label: L.moving, say: f.working.length === 1 ? `${one.name}: ${counted(one.agents, "agent")} ${verb(one.agents, "works", "work")} on ${one.task}${more}. Nothing needs you.`
      : `Nothing needs you. ${counted(f.agents, "agent")} ${verb(f.agents, "works", "work")} on ${counted(f.tasks, "task")} in ${counted(f.working.length, "project")}.` };
  },
  quiet: () => ({ label: L.quiet, say: "Nothing moves and nothing needs you." }),
};
export const GUIDE_KINDS = { Principles: "principle", Skills: "skill", Playbooks: "playbook", "Other guides": "guide" };
export const NO_USE = { unknown: "Not in use, and sage does not know why", norole: "Not in use: no role gets it", rare: "Not in use: for rare work", new: "New, no use yet", early: "No use yet" };
export const NOT_COUNTED = "Not counted yet", GUIDES_ENOUGH = 30;
export const unusedIn = guides => guides.filter(({ state }) => ["unknown", "norole", "rare"].includes(state));
const spanOf = (use, day) => use.since ? `since ${day(use.since)}` : "in 30 days";
const PART_UNREAD = "The board cannot read a part of the record.";
const agentIn = use => use.complete && use.counted === use.agents ? "agent" : "counted agent";
function noRecord({ agents, counted: known, codex }) {
  const others = agents - known - codex;
  return andOf([codex && counted(codex, "Codex agent"), others && (codex ? `${others} more` : counted(others, "agent"))].filter(Boolean));
}
export function guideScope(use, day) {
  const none = noRecord(use);
  return `${use.since ? `Since ${day(use.since)}` : "30 days"} · ${use.counted} of ${counted(use.agents, "agent")} counted.${none && ` No record: ${none}.`} The chief's openings are not counted yet.${use.complete ? "" : ` ${PART_UNREAD}`} The real numbers can be higher.`;
}
function requestScope(use) {
  const none = noRecord(use);
  return `${none && ` Only ${use.counted} of ${counted(use.agents, "agent")} ${verb(use.counted, "is", "are")} counted: ${none} ${verb(use.agents - use.counted, "has", "have")} no record.`}${use.complete ? "" : ` ${PART_UNREAD}`}`;
}
export const guideUsed = (guide, use, day) => `${counted(guide.used, agentIn(use))} started with it or opened it ${spanOf(use, day)}.`;
export function noGuideUse(use, day) {
  if (use.counted) return null;
  const text = "You can read each text now.";
  if (!use.complete) return [PART_UNREAD, text];
  if (!use.agents) return [use.ran ? "No agent ran here in 30 days." : "No agent ran here yet.", `The counts start with your ${use.ran ? "next" : "first"} task. ${text}`];
  return ["No record yet.", use.codex === use.agents ? `${counted(use.agents, "Codex agent")} ended here ${spanOf(use, day)}. sage counts only Claude agents now. ${text}` : `The counts start with the next Claude agent that ends. ${text}`];
}
export function guideTotal(use, day) {
  const unused = unusedIn(use.guides).length;
  return use.enough ? [unused, `guides are not in use: no role gets them, or no ${agentIn(use)} opened them ${spanOf(use, day)}`]
    : [use.guides.filter(({ state }) => state === "used").length, `guides have a use ${spanOf(use, day)}. It is too early to say that a guide is not in use${use.complete ? `: that needs ${GUIDES_ENOUGH} counted agents` : ", because the board cannot read a part of the record"}.`];
}
const EARLY = "It is too early to say that it has no use.";
export function guideNote({ state, why, since, after, later }, day) {
  if (state === "used") return null;
  if (state === "uncounted") return [NOT_COUNTED, why ?? "Agents start with it."];
  if (state === "new") return [NO_USE.new, `New since ${day(since)}. ${after === later ? `${counted(after, "agent")} ended after it.` : `${after} of ${counted(later, "agent")} that ended after it ${verb(after, "is", "are")} counted.`} ${EARLY}`];
  return state === "early" ? [NO_USE.early, [why, EARLY].filter(Boolean).join(" ")] : ["Not in use", why ?? "sage does not know why."];
}
export function guideRequest(act, guide, use, day) {
  const none = `No ${agentIn(use)} started with it or opened it ${spanOf(use, day)}.${requestScope(use)}`, [, note] = guideNote(guide, day) ?? [];
  const known = !use.counted ? "sage has no record of its use yet." : guide.state === "used" ? `${guideUsed(guide, use, day)}${requestScope(use)}` : guide.state === "uncounted" ? `Its use is not counted yet. ${note}` : `${none} ${cap(note)}`;
  const what = `the ${GUIDE_KINDS[guide.kind]} “${guide.title}” (${guide.name}, the file ${guide.file} of the plugin)`;
  return act === "remove" ? `Remove ${what} from sage. ${known} Before you remove it, find each text that names it. Show me what changes before you merge.`
    : `Update ${what} of sage.${use.counted && unusedIn([guide]).length ? ` ${known} Find out why, then propose the new text, or who gets it.` : `\nWhat I want to change: …\nIf I name no change, propose a clearer text. ${known}`} Show me the old and the new text side by side before you merge.`;
}

const ENDED_AS = { __proto__: null, merged: "The change was merged.", concluded: "The task ended with its report.", abandoned: "The task was stopped for good.", designing: "Its design started.", building: "Its build started.", reviewing: "Its review started.", verifying: "Its last checks started.", held: "The chief put it on hold." };
const problems = did => [`A problem was ${did}.`, count => `${count} problems were ${did}.`];
const DECIDED = [
  [/^task added$/, () => "The task was added."],
  [/^F-\S+ closed$/, () => problems("repaired")],
  [/^F-\S+ dismiss/, () => problems("set aside")],
  [/^F-\S+ (?:fix$|opened again|brief → fix|not confirmed)/, () => problems("sent to repair")],
  [/^F-\S+ moved to (T\d+)/, ([, id], nameOf) => problems(`moved to ${nameOf(id)}`)],
  [/^PR \S+ → ([1-9]\d*)$/, ([, number]) => `${prName(number)} was opened.`],
  [/^(?:state|walked .*→) (\w+)$/, ([, state]) => ENDED_AS[state]],
  [/^held → \w+:/, () => "It went on after your answer."],
  [/^waits .+ → none$/, () => "It waits for no other task now."],
  [/^waits .+ → (T[\dT,]+)$/, ([, ids], nameOf) => `It waits for ${andOf(ids.split(",").map(nameOf))}.`],
  [/^milestone .+ → (\S+)$/, ([, id]) => id === "none" ? "It left its milestone." : "It joined a milestone."],
  [/^(?:T\d+ (?:claimed|taken) by|pick-up from)/, () => "A chief took it up."],
  [/^T\d+ (?:unclaimed|offered)/, () => "Its chief offered it to another chief."],
  [/^round \d+ given/, () => "The chief gave it one more repair round."],
  [/^added arena/, () => "The chief asked for several designs to compare."],
  [/^added ([a-z-]+)$/, ([, step]) => `The chief added a step: ${[step, `${step}er`].map(role => AGENT[role]?.[2]).find(Boolean) ?? step}.`],
  [/^skipped the design/, () => "The chief skipped the design step."],
  [/^name (.+) → (.+)$/, ([, , name]) => `The chief gave it the name “${name}”.`],
  [/^(?!Autopilot merge)[A-Z](?!-)(?!-?\d)\S*(?: \S+){4}/, ([, ], nameOf, text) => `The chief decided: ${text.length > 200 ? `${text.slice(0, 200).replace(/\s+\S*$/, "")}…` : text}`],
];
export function decisionWords({ decision, why }, nameOf) {
  const text = String(decision ?? "").trim(), answer = /^(?:the user's|owner'?s?) (?:own words|answer$)/.test(why ?? "") && / → (.+)$/s.exec(text)?.[1];
  if (answer) return `You answered “${answer.split(" → ").at(-1)}”.`;
  for (const [form, say] of DECIDED) { const found = form.exec(text); if (found) return say(found, nameOf, text) ?? null; }
  return null;
}
const CHECKED = { __proto__: null, "review-clean": "The code review passed.", "security-clean": "The security review passed.", "ux-clean": "The screen review passed.", "evidence-clean": "The check of the report passed.", "qa-pass": "The test passed.", "qa-fail": "The test did not pass.", "checks-pass": "The automatic checks passed.", "checks-fail": "The automatic checks failed.", "lint-pass": "The quick checks passed.", findings: "A review found problems." };
export const checkWords = kind => CHECKED[kind] ?? null;
const RUN_END = { __proto__: null, failed: "stopped before the end", blocked: "could not go on", question: "ended with a question" };
export const runEnd = status => RUN_END[status] ?? "finished";

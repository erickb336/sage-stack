const BUILT = "built", MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const PHRASE = {
  __proto__: null,
  framed: f => f.agents ? `in ${f.step ?? "the plan"}` : "not started",
  designing: () => "in design",
  "awaiting-you": f => f.asked ? "in design" : "you answered; the chief moves it on",
  briefed: f => f.step ? `${f.step} starts next` : "briefed",
  building: f => `in ${f.step ?? "progress"}`,
  held: () => "held by the chief",
  reviewing: f => f.made === BUILT ? `built, in review${f.clean === null ? "" : `, ${f.clean} of ${f.required} ${f.required === 1 ? "cycle" : "cycles"} clean`}`
    : f.made ? `${f.made}, in the evidence review${f.clean === null || f.required < 2 ? "" : `, ${f.clean} of ${f.required} reviews clean`}` : "in review",
  repairing: f => f.made && f.step ? `${f.made}, in ${f.step}` : "in repair",
  replan: () => "the chief makes a new plan",
  verifying: f => f.step ? `the last checks before ${f.step}` : "the last checks",
  verified: f => f.review ? "waits for review" : f.made === BUILT ? "ready to merge" : f.made ? "ready to conclude" : "ready",
  "pr-ready": f => PHRASE.verified(f),
  merged: f => `merged${f.day}`,
  concluded: f => f.made === BUILT ? `closed with no merge${f.day}` : `concluded${f.day}`,
  abandoned: () => "stopped for good",
};
const ENDS = { __proto__: null, merged: "done", concluded: "done", abandoned: "stopped" };
const OPEN = Object.keys(PHRASE).filter(state => !ENDS[state]);
const cap = text => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const andOf = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] ?? "";
const dayOf = at => { const when = typeof at === "number" ? at : Date.parse(at); return Number.isFinite(when) ? ` ${new Date(when).getDate()} ${MONTHS[new Date(when).getMonth()]}` : ""; };
const factsOf = card => ({ asked: !!card?.reasons?.length, step: card?.loop?.name || null, made: card?.loop?.build ? BUILT : card?.loop?.investigate ? "report written" : null,
  clean: card?.loop?.cycles?.clean ?? null, required: card?.loop?.cycles?.required ?? 1, day: dayOf(card?.completedAt), agents: (card?.agents ?? []).length, review: !!card?.mergeCheck?.review });
export const MOVED_COPY = "the task moved to the shared logbook, and its work goes on there. This old copy is read-only";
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

export const NEEDS = {
  __proto__: null,
  gate: { rung: "question", word: "question", ask: r => r.breakdown ? "Needs your approval of the breakdown." : r.design ? "Needs your approval of the design." : r.replace ? "Needs your answer: hand it to another chief?" : "Needs your answer." },
  design: { rung: "question", word: "design", ask: () => "Needs your answer on the design." },
  merge: { rung: "question", word: "merge", ask: r => r.mode ? "Needs you to merge it: autopilot is off." : "Needs you to merge it: the board cannot tell if autopilot is on." },
  "merge-check": { rung: "question", word: "merge", waits: "its merge check", ask: () => "Needs you: the merge check is not checked.", say: task => `the merge check of ${task} is not checked.` },
  "review-wait": { rung: "question", word: "review", waits: "your review of its pull request", ask: () => "Needs your review of its pull request.", say: task => `${task} needs your review of its pull request.` },
  move: { rung: "question", word: "question" },
  "chief-unknown": { rung: "problem", word: "problem", ask: () => "Needs you: its chief may have stopped.", say: task => `the chief of ${task} may have stopped.` },
  lost: { rung: "problem", word: "problem" }, stuck: { rung: "problem", word: "problem" }, missing: { rung: "problem", word: "problem" },
  milestones: { rung: "problem", word: "problem" }, releases: { rung: "problem", word: "problem" }, orphan: { rung: "problem", word: "problem" },
  unread: { rung: "problem", word: "problem", unread: true }, logbook: { rung: "problem", word: "problem", unread: true },
  limit: { rung: "problem", word: "problem", unread: true, request: { label: "Copy the request for the chief", text: project => `The logbook of ${project} is larger than the board's read limit, so the board shows only a part of it. Open a task that raises the limit, then tell me what you changed.` } }, source: { rung: "problem", word: "problem", unread: true },
  "merge-refused": { rung: "chief", word: "repair" }, "checks-fail": { rung: "chief", word: "repair" }, "qa-fail": { rung: "chief", word: "repair" },
};
const OTHER_NEED = { rung: "question", word: "need" };
export const needRow = need => NEEDS[need?.kind] ?? OTHER_NEED;
export const needWord = need => need?.design ? "design" : needRow(need).word;
const needOf = reasons => !reasons.length ? null : reasons.length > 1 ? reasons.every(r => r.kind === "gate") ? `Needs your answers to ${reasons.length} questions.` : `Needs you for ${reasons.length} things.`
  : needRow(reasons[0]).ask?.(reasons[0]) ?? "Needs you.";
const neverOf = (wait, nameOf) => wait.odd ? "its waits cell is not a task id" : wait.breakdown ? `the breakdown of its milestone is ${wait.breakdown.state === "dropped" ? "dropped" : "lost"}`
  : wait.loop ? `its waits make a loop through ${nameOf(wait.id)}` : wait.state === null ? `${wait.id} is not in the logbook` : `${nameOf(wait.id)} was abandoned`;
function waitsOf(waits, nameOf) {
  const never = waits.filter(wait => wait.never);
  if (never.length) return `cannot start, because ${andOf(never.map(wait => neverOf(wait, nameOf)))}`;
  return `waits for ${andOf(waits.map(wait => wait.breakdown ? wait.breakdown.state === "changing" ? "the new breakdown" : "your approval of the breakdown" : nameOf(wait.id)))}`;
}
export const ROWS = { needs: ["needs you", "need"], work: ["in progress", "run"], waits: ["waiting", ""], done: ["done", "done"], stopped: ["stopped", ""] };
export const rowMark = row => ({ mark: MARKS[ROWS[row]?.[0]] ?? MARKS.unknown, tone: ROWS[row]?.[1] ?? "" });
export function taskSentence(card, nameOf = id => id, asks = card.state !== "abandoned") {
  const { word } = taskWord(card), reasons = asks ? card.reasons ?? [] : [], problems = card.problems ?? [], agents = ENDS[card.state] ? 0 : (card.agents ?? []).length;
  const waiting = !!word && !ENDS[card.state] && !!card.waitLine && ["framed", "briefed"].includes(card.state), never = waiting && !!card.waitLine.never;
  const says = `${!word ? `the board cannot read the state "${card.state}"` : waiting ? waitsOf(card.waitLine.waits ?? [], nameOf) : phraseOf(card)}${agents ? `, ${agents} ${agents === 1 ? "agent" : "agents"} at work` : ""}`;
  const need = needOf(reasons), flag = problems[0]?.text ?? null;
  const shown = rowMark(need ? "needs" : ENDS[card.state] === "stopped" ? "stopped" : ENDS[card.state] ? "done" : agents ? "work" : "waits");
  const mark = need ? shown.mark : flag ? MARKS.problem : never ? MARKS["cannot start"] : !word ? MARKS.unknown : !agents && card.state === "framed" && !waiting ? MARKS["not started"] : shown.mark;
  return { says, need, flag, mark, tone: !need && (flag || never) ? "fail" : shown.tone };
}

export function milestoneSentence(milestone, needs = []) {
  const { state, merged, total, abandoned = [], moving = 0, waiting = 0, cannotStart = [] } = milestone, asked = MILESTONE[state];
  const done = state === "done";
  const says = asked && asked[0] !== "needs you" ? asked[1].charAt(0).toLowerCase() + asked[1].slice(1, -1) : done ? `done, ${merged === total ? `all ${total}` : `${merged} of ${total}`} ${total === 1 ? "task" : "tasks"} merged${abandoned.length ? `, ${abandoned.length} abandoned` : ""}${dayOf(milestone.doneAt)}`
    : [`${merged} of ${total} ${total === 1 ? "task" : "tasks"} merged`, moving && `${moving} at work`, waiting && `${waiting} waiting`, cannotStart.length && `${cannotStart.length} cannot start`].filter(Boolean).join(", ");
  const need = [asked?.[0] === "needs you" && asked[1], needs.length && `${andOf(needs)} ${needs.length === 1 ? "needs" : "need"} you.`].filter(Boolean).join(" ") || null;
  return { says, need, mark: MARKS.milestone, tone: need ? "need" : done ? "done" : moving ? "run" : "" };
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
export const URGENCY = ["needs you", "in progress", "waiting", "not started", "done", "stopped"];
export const LOOK_AT_IT = "Look at it", STOPPED_NO_REPORT = "Stopped without a report", ACTIVITY_UNKNOWN = "activity unknown";
export const FLAGS = ["failed", "blocked", LOOK_AT_IT, STOPPED_NO_REPORT];
export const UNKNOWN = "unknown";
export const MARKS = { "not started": "○", waiting: "⧗", "needs you": "?", "in progress": "▶", done: "✓", stopped: "■", problem: "!", unknown: "◌", milestone: "◫", release: "◎", "cannot start": "⊘" };
export const FLAGGED = "with a problem flag";
export const KINDS = { design: ["◇", "Design"], ui: ["▢", "UI"], orchestration: ["⋈", "Orchestration"], optimization: ["↗", "Optimization"], "bug-fix": ["✱", "Bug fix"], logbook: ["≡", "Logbook"], docs: ["¶", "Docs"], security: ["▲", "Security"], providers: ["⊞", "Providers"], checks: ["⊨", "Checks"], eval: ["⌖", "Eval"] };

const each = (keys, word) => Object.fromEntries(keys.map(key => [key, [word]]));
const ended = Object.fromEntries(Object.entries(ENDS).map(([state, word]) => [state, [word]]));
const JOINS = /[\p{L}\p{M}]/u, NOT_JOINED = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u, PICTURE = /\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]?$/u;
const joined = (c, before, after) => JOINS.test(before.slice(-1)) && JOINS.test(after[0] ?? "") && !NOT_JOINED.test(before.slice(-1)) && !NOT_JOINED.test(after[0])
  || c === "\u200d" && PICTURE.test(before) && /^\p{Extended_Pictographic}/u.test(after);
export const markKept = (c, before, after) => /[\u200c\u200d]/.test(c) ? joined(c, before, after)
  : /[\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}]/u.test(c) && (/[\p{Extended_Pictographic}\p{Ideographic}]$/u.test(before) || /[#*0-9]$/.test(before) && after[0] === "\u20e3");
export const headingId = text => `h-${String(text).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "part"}`;
export const SCRIPT_PAGE_NOTE = "This page runs its own scripts in a sandbox. They cannot read the board, your files or other pages, but they can send the text of this page to another site.";
export const OBJECTS = {
  project: { label: "Project", states: {} },
  release: { label: "Release", states: {} },
  milestone: { label: "Milestone", states: Object.fromEntries(Object.entries(MILESTONE).map(([state, [word]]) => [state, [word]])) },
  task: { label: "Task", states: { ...each(OPEN, "in progress"), framed: ["not started"], ...ended } },
  agent: { label: "Agent", states: {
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
  const word = shown(Object.hasOwn(OBJECTS.agent.states, status) ? OBJECTS.agent.states[status] : undefined);
  return flag && word.word !== UNKNOWN ? { ...word, flag: flag.text, mark: flag.level === "calm" ? word.mark : MARKS.problem, text: `${word.text} · ${flag.text}` } : word;
};
export const prName = number => `PR ${number}`;
export const chiefName = (id, provider) => [provider && `${String(provider).charAt(0).toUpperCase()}${String(provider).slice(1)}`, id].filter(Boolean).join(" · ");

const counted = (count, one) => `${count} ${count === 1 ? one : `${one}s`}`;
const SESSION_NOT_CONFIRMED = "Program not confirmed: this session passes on only when it exits, or after 8 h with no action.";
const idleText = ms => { const m = Math.max(0, Math.floor(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`; };
const lostText = (count) => count ? `${counted(count, "run")} lost` : null;
const MOVED = [["tasks", "task"], ["gates", "question"], ["queued", "queued run"]];
const movedKinds = (counts) => MOVED.filter(([kind]) => counts[kind]).map(([kind, word]) => counted(counts[kind], word));
const moved = (counts) => andList(movedKinds(counts)) || "no task";
const pickupNotes = (chief, stamp) => [chief.pickedUp && [`picked up ${moved(chief.pickedUp)} at ${stamp(chief.pickedUp.at)}`, lostText(chief.pickedUp.lost)].filter(Boolean).join(", "),
  chief.passedOn && `passed on to ${chief.passedOn.to} at ${stamp(chief.passedOn.at)}`].filter(Boolean);
const andList = (list) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
export function pickupLine(pickup, clock) {
  const tasksOnly = !pickup.gates && !pickup.queued;
  const from = pickup.sources.map((source) => `${source.tasks && tasksOnly ? source.tasks : andList(movedKinds(source)) || "nothing open"} ${source.from ? `from ${chiefName(source.from, source.fromProvider)}` : "with no owning chief"}`);
  const lost = pickup.lost.length ? `${lostText(pickup.lost.length)}: ${pickup.lost.join(", ")}` : "no run lost";
  return `${clock(pickup.at)} · ${chiefName(pickup.to, pickup.toProvider)} picked up ${moved(pickup)}: ${andList(from)} · ${lost}`;
}

const DATED_AFTER_MS = 12 * 3_600_000;
export function sessionRow(chief, now, clock, dated = clock) {
  const stamp = (at) => (Date.parse(now) - Date.parse(at) < DATED_AFTER_MS ? clock(at) : dated(at));
  const row = sessionWords(chief, now, clock), notes = pickupNotes(chief, stamp);
  return notes.length ? { ...row, sub: [row.sub, ...notes].join(" · ") } : row;
}
export const stoppedAt = (chief) => chief.reason === "ended" ? chief.endedAt : chief.reason === "quiet-8h" ? new Date(Date.parse(chief.heartbeat) + 8 * 3_600_000).toISOString() : chief.heartbeat;
export const chiefMark = (chief) => chief.session === "stopped" ? chief.reason === "ended" ? "ended" : "stopped" : ["live", "quiet"].includes(chief.session) ? chief.session : UNKNOWN;
function sessionWords(chief, now, clock) {
  const head = `${chiefName(null, chief.provider) || "Chief"} · ${chief.id}`, holds = counted(chief.tasks, "task");
  if (chief.session === "stopped") {
    const word = chiefMark(chief);
    return { dot: "stopped", word, head: `${head} · ${word} ${clock(stoppedAt(chief))}`,
      sub: [holds, lostText(chief.lost), chief.reason === "quiet-8h" ? "8 h with no action" : null].filter(Boolean).join(" · ") };
  }
  if (chief.session === "quiet") return { dot: "quiet", word: "quiet", head: `${head} · no action for ${idleText(Date.parse(now) - Date.parse(chief.heartbeat))}`,
    sub: [holds, "no agent", chief.passOnAt ? `passes on at ${clock(chief.passOnAt)}` : "waits for your answer, so it keeps its tasks"].join(" · ") };
  if (chief.session === "live") return { dot: "live", word: "live", head: `${head} · since ${clock(chief.startedAt)}`,
    sub: [holds, counted(chief.agents, "agent"), chief.confirmed ? null : "program not confirmed"].filter(Boolean).join(" · "), note: chief.confirmed ? null : SESSION_NOT_CONFIRMED };
  return { dot: "unknown", word: UNKNOWN, head: `${head} · no record`, sub: `${holds} · the session sends no sign of life` };
}

export const DESIGN_OPTIONS = ["Approve", "Approve with your words", "New version"];
export const WORDS_MAX = 1000;
export const withWords = (words) => `${DESIGN_OPTIONS[1]}: ${words}`;
const ownWords = (option, answer) => option === DESIGN_OPTIONS[1] && String(answer ?? "").startsWith(withWords(""));
export const answerOption = (options, answer) => options.findIndex((option) => option === answer || ownWords(option, answer));
const ANSWER_CODE = /^([a-z0-9]{1,3})\s*[·:.)-]\s*/i, answerCode = (text) => ANSWER_CODE.exec(String(text).trim())?.[1].toLowerCase() ?? null;
export const answerNames = (label, answer, batch = false) => {
  const a = String(label).trim().toLowerCase(), b = String(answer ?? "").trim().toLowerCase(), own = answerCode(label);
  return ownWords(label, answer) || a === b || a.replace(ANSWER_CODE, "") === b || own !== null && (own === b || own === answerCode(answer) || batch && /\d/.test(own) && b.split(/[\s,;]+/).includes(own));
};

export const WHAT_IS_THIS = "sage runs AI agents on code projects. In each project a chief (an AI session) plans the tasks, agents build and review them, and you answer questions and approve merges.";
export const COLUMN_WORDS = { backlog: "Plan", design: "Plan", building: "Build", review: "Review", ready: "Ready", done: "Done" };
export const restartRequest = ({ project, task, run, live }) => run ? `In ${project}, the agent run ${run.id} (${run.role}) of task ${task.id} "${task.name}" stopped. Look at the run, then start the task again, or tell me why it cannot go on.`
  : `In ${project}, task ${task.id} "${task.name}" waits for a repair, and ${live === null ? "the board cannot tell if its chief is live" : "its chief is not live"}. Look at the task, then repair it, or tell me why it cannot go on.`;
export const repairRequest = project => `The board cannot read the logbook of ${project}. Repair the logbook, then tell me what you changed.`;
export const START_PHRASE = "sage mode";
const START_STEPS = [
  { title: "Type it as the whole message", text: "in a Claude Code or Codex session, in your project folder." },
  { title: "Ask for a change in your words", text: "For example: \"Add a share button to a list.\"" },
  { title: "Come back here", text: "The project shows in a few seconds. A question for you shows first, in large text." },
];

const thenLine = parts => (parts = parts.filter(Boolean)).length ? `Then: ${parts.join(" · ")}` : null;
const verb = (count, one, many) => count === 1 ? one : many;
const restarts = n => n && `${counted(n, "agent")} stopped, and ${verb(n, "its chief starts it", "their chiefs start them")} again`;
const repairs = n => n && `${counted(n, "task")} in repair by ${verb(n, "its chief", "their chiefs")}`;
const doneLine = ({ count, last }) => count ? `${counted(count, "task")} done in the last 7 days. The last one is ${last.name}.` : "No task is done in the last 7 days.";
const doneAction = ({ count }) => count ? { kind: "done", label: `See the ${count} done ${verb(count, "task", "tasks")}` } : null;
const isDesign = need => need.design || need.kind === "design";
const said = (need, task) => task ? needRow(need).say?.(task) ?? null : null;
const askOf = ({ need, name, task }) => {
  const own = !task ? null : need.kind === "merge" ? `merge ${task} into main?` : isDesign(need) ? `approve the design of ${task}?` : null, text = own ?? said(need, task) ?? need.question;
  if (!text) return `${name ?? "A project"} has a question for you.`;
  return name ? `${name}${own || need.kind === "gate" ? " asks:" : ":"} ${text}` : text;
};
const answerAction = need => {
  if (isDesign(need)) return { kind: "open-design", label: "Open the design", key: need.key };
  if (!need.gate && !need.task && !need.milestone) return null;
  const option = need.question && need.recommendation ? (need.options ?? []).indexOf(need.recommendation) : -1;
  return option >= 0 ? { kind: "answer", label: need.options[option], option: option + 1, key: need.key }
    : { kind: "open", label: needWord(need) === "question" ? "Open the question" : "Open", key: need.key };
};
const roleWord = role => String(role).replace(/-/g, " ").replace(/\b(qa|pe|ux)\b/g, word => word.toUpperCase());
const chiefLine = chief => !chief || chiefMark(chief) === UNKNOWN ? "The board has no record of its chief." : chiefMark(chief) === "quiet" ? "Its chief is quiet." : `Its chief ${chiefMark(chief)}.`;
const restartAction = item => ({ kind: "copy", label: "Copy a restart request for the chief", text: restartRequest({ project: item.name, task: item.task, run: item.run, live: item.live }) });
const openTask = task => ({ label: `Open ${task.name}`, key: task.key });
const SAW = { kind: "problems", label: "What the board saw" }, REPAIR = { label: "Copy the repair request", text: repairRequest };
const CANNOT_SEE = ["unread", "board"];
const names = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
const PROBLEM = {
  unread: ({ name, need, text }, request = needRow(need).request ?? REPAIR) => ({ say: name ? `The board cannot read ${name}, so it cannot say if ${name} needs you.` : `${need.question}, so the board cannot say what needs you.`,
    more: text, action: name ? { kind: "copy", label: request.label, text: request.text(name) } : SAW }),
  board: ({ text, read }) => ({ say: read ? "The board may be out of date, so it cannot say for sure what needs you." : "The board cannot read the logbooks, so it cannot say what needs you.",
    more: read ? `${text.replace(/[^.!?]$/, "$&.")} The board still reads the logbooks again from time to time.` : text, action: SAW }),
  run: ({ name, task, run, chief, live }) => ({ say: `${name}: the ${roleWord(run.role)} agent of ${task.name} ${run.status === "failed" ? "failed" : "stopped without a report"}, and ${live === null ? "the board cannot tell if a chief starts it again" : "no live chief starts it again"}.`,
    more: `Its ${roleWord(run.role)} agent ${run.id} shows: ${run.flag?.text ?? run.status}. ${chiefLine(chief)}`, action: restartAction({ name, task, run }), open: openTask(task) }),
  repair: ({ name, task, repair, chief, live }) => ({ say: `${name}: ${task.name} waits for a repair, and ${live === null ? "the board cannot tell if a chief repairs it" : "no live chief repairs it"}.`,
    more: [repair.text, chiefLine(chief)].filter(Boolean).join(" "), action: restartAction({ name, task, live }), open: openTask(task) }),
  need: ({ name, need, task, text }, own = said(need, task)) => ({ say: name ? `${name}: ${own ?? need.question}` : own ?? need.question, more: own ? need.question : text, action: { kind: "open", label: "Open", key: need.key } }),
};
const OLD_READ_AGAIN = {
  read: "It tries again by itself.",
  watch: "It tries again when a logbook folder that it still watches changes. If this stays, stop the board and type show board in a chief's chat.",
  changing: "It tries again by itself.",
};
const OLD_READ = {
  read: where => `The board cannot read ${where ?? "the logbooks"} now`,
  watch: () => "The board cannot watch the logbooks for changes now",
  changing: where => `The board saw ${where ?? "a logbook"} change during each new read`,
};
export const HEADLINE_LABELS = { behind: "Not updated", reading: "Reading", start: "Start", question: "Needs you", problem: "Problem", moving: "All is well", quiet: "All is quiet" };
export const oneOf = count => ` · 1 of ${count}`;
const L = HEADLINE_LABELS;
export const HEADLINE = {
  behind: f => {
    const old = !f.lost && !f.model?.saved && f.model?.oldRead || null, where = old?.projects.length ? names(old.projects) : null;
    return { label: L.behind, mark: MARKS.unknown, say: f.since !== null ? `Not updated since ${f.clock(f.since)}.` : f.model ? "Not updated." : "The board cannot reach its server.",
      more: f.lost ? "The board lost its link to the server on this Mac. It tries again by itself."
        : old ? `${OLD_READ[old.why](where)}, so it shows its last good read, and a new question may wait. ${OLD_READ_AGAIN[old.why]}`
        : "This is the read that the board saved. It reads the logbooks again now.", action: old && old.why !== "changing" ? SAW : null, then: null };
  },
  reading: () => ({ label: L.reading, mark: MARKS.unknown, say: "The board reads your projects.", more: "This takes a few seconds after the board starts. The answer shows here by itself.", action: null, then: null }),
  start: f => {
    const archived = f.model.projects.length;
    return { label: L.start, mark: MARKS["not started"], say: archived ? "Every project is archived. Start a chief in a project, and its work shows here." : "No project yet. Start a chief in a project, and its work shows here.",
      more: "A chief runs in Claude Code or Codex. It turns your requests into tasks and runs agents on them. This board only reads what the chiefs record on this Mac.",
      action: { kind: "copy", label: "Copy", text: START_PHRASE }, steps: START_STEPS, then: thenLine([archived && `${counted(archived, "archived project")} in the list below; open ${verb(archived, "it", "one")} to restore it`]) };
  },
  question: f => {
    const [first, ...others] = f.questions, { need, task } = first, own = need.kind === "merge" || isDesign(need);
    return { label: f.questions.length > 1 ? L.question + oneOf(f.questions.length) : L.question, mark: MARKS["needs you"], say: askOf(first), count: f.questions.length, key: need.key, at: need.askedAt ?? null,
      more: [own ? need.question : task ? `The task ${task} waits for ${needRow(need).waits ?? "this answer"}.` : first.text, need.recommendation && `The chief recommends ${need.recommendation}.`].filter(Boolean).join(" ") || null,
      action: answerAction(need), then: thenLine([others.length && `${others.length} more`, others.length && askOf(others[0]), f.problems.length && counted(f.problems.length, "problem"), restarts(f.restarts), repairs(f.repairs)]) };
  },
  problem: f => ({ label: L.problem, mark: MARKS.problem, ...PROBLEM[f.problems[0].kind](f.problems[0]),
    then: thenLine([f.problems.length > 1 ? `${f.problems.length - 1} more ${verb(f.problems.length - 1, "problem", "problems")}` : !CANNOT_SEE.includes(f.problems[0].kind) && "nothing else needs you",
      f.agents && `${counted(f.agents, "agent")} ${verb(f.agents, "works", "work")} in ${counted(f.working.length, "project")}`, restarts(f.restarts), repairs(f.repairs)]) }),
  moving: f => {
    const [one] = f.working, more = one?.tasks > 1 ? ` and ${counted(one.tasks - 1, "more task")}` : "";
    return { label: L.moving, mark: MARKS["in progress"], say: f.working.length === 1 ? `${one.name}: ${counted(one.agents, "agent")} ${verb(one.agents, "works", "work")} on ${one.task}${more}. Nothing needs you.`
      : `Nothing needs you. ${counted(f.agents, "agent")} ${verb(f.agents, "works", "work")} on ${counted(f.tasks, "task")} in ${counted(f.working.length, "project")}.`,
      more: doneLine(f.done), action: f.working.length === 1 && !f.project ? { kind: "open-project", label: `Open ${one.name}`, key: one.key } : doneAction(f.done), then: thenLine([restarts(f.restarts), repairs(f.repairs)]) };
  },
  quiet: f => ({ label: L.quiet, mark: MARKS["not started"], say: "Nothing moves and nothing needs you.", more: doneLine(f.done), action: doneAction(f.done), then: thenLine([restarts(f.restarts), repairs(f.repairs)]) }),
};

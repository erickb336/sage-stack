import { createHash } from "node:crypto";
import { basename, isAbsolute } from "node:path";
import { READ_LIMIT, githubRepository, hookProvider, outsideCounts } from "./board-reader.mjs";
import { HOLD_OPTIONS, LINE, PRIORITIES, TASK_KINDS, boardAnswer, findingMoveOf, gateDigest, openGate, maxAgents, mayRun, optionsOf, proposalOf, queueOrder } from "./logbook-fields.mjs";
import { ENDED, MET, breakdownGate, dead, endedByMerge, gateLines, lostWhy, milestoneName, milestoneWordOf, namedText, progressOf, progressText, releasesOf, shownGraph, shownMilestoneState, shownWaits, waitGraph, waitsOf } from "./milestone-rules.mjs";
import { MOVED_COPY, TABLE_FACTS, agentWord, chiefName, heldWords, isKnown, spentWords, taskWord } from "./state-words.mjs";
import { AGENT_QUIET_MS, agentFlag, agentFlagAt, flagRank, isSilent, needsLook, usualTop } from "./agent-flag.mjs";
import { boardChiefs } from "./chief-live.mjs";
import { SIDES, keptHold, toldTo } from "./pickup.mjs";
import { STOP_STATES } from "./routes.mjs";
import { checkoutLabel, plainName } from "./shared-root.mjs";
import { DESIGN_GATE } from "./design-copy.mjs";
import { WRITERS } from "./role-policy.mjs";
import { createStateTool } from "./state.mjs";
import { taskNames } from "./task-name.mjs";
import { time } from "./board-page.mjs";
const DONE = ["merged", "concluded"], DESIGN = ["designing", "awaiting-you"];
export const inDesign = task => DESIGN.includes(task.state);
const CLEAN = { __proto__: null, checks: "checks-pass", "code-review": "review-clean", "security-review": "security-clean", "ux-review": "ux-clean", qa: "qa-pass", "evidence-review": "evidence-clean" };
const FAILED = { __proto__: null, checks: ["checks-fail"], qa: ["qa-fail"], "code-review": ["findings"], "security-review": ["findings"], "ux-review": ["findings"], "evidence-review": ["findings"] };
const RUN_ROLE = { __proto__: null, "code-review": "code-reviewer", "security-review": "security-reviewer", "ux-review": "ux-reviewer" };
let scope = null;
const memo = fn => {
  let kept, at;
  return (...inputs) => {
    if (at !== scope) [kept, at] = [new WeakMap(), scope];
    const hit = kept.get(inputs[0]);
    if (hit?.inputs.every((input, i) => input === inputs[i])) return hit.value;
    const value = fn(...inputs);
    kept.set(inputs[0], { inputs, value });
    return value;
  };
};
const byTask = memo(list => { const index = new Map(); for (const row of list) (index.get(row.task) ?? index.set(row.task, []).get(row.task)).push(row); return index; });
const NONE = [];
const rows = (project, name, task) => byTask(project.tables[name] ?? NONE).get(task.id) ?? NONE;
const queueOf = memo(list => queueOrder(list.filter(run => /^R[1-9]\d*$/.test(run.id))));
const queuePlaces = memo(list => new Map(queueOf(list).map((run, i) => [run.id, i + 1])));
const runningIn = memo(list => list.filter(run => run.status === "running"));
const placesOf = memo(list => { const places = queuePlaces(list), index = new Map(); for (const run of list) if (places.has(run.id)) (index.get(run.task) ?? index.set(run.task, []).get(run.task)).push(run.id, places.get(run.id)); return index; });
const runRecords = memo(records => new Map(records.filter(record => record.kind === "run").map(record => [record.data.run, record])));
const movesOf = memo(decisions => {
  const from = new Map(), to = new Map();
  for (const row of decisions) {
    const move = findingMoveOf(row);
    if (!move) continue;
    (from.get(row.task) ?? from.set(row.task, []).get(row.task)).push({ row, move });
    (to.get(move.to) ?? to.set(move.to, []).get(move.to)).push({ row, move });
  }
  return { from, to };
});
const standIn = source => source.provider ?? source.label ?? source.id;
const standInOf = (source, project) => project.old?.provider ?? (project.shared ? "unknown" : standIn(source));
export const projectName = project => project.displayName ?? [project.upstream, project.repository].map(url => githubRepository(url)?.split("/").at(-1)).find(Boolean)
  ?? (project.checkout ? plainName(basename(project.checkout)) : project.name.replace(/-[0-9a-f]{6}$/, ""));
const rank = task => task.priority ? PRIORITIES.indexOf(task.priority) : PRIORITIES.length;
const positive = value => /^([1-9]\d*)$/.test(String(value)) ? Number(value) : null;

function latest(records, kind, accept = () => true) {
  return records.filter(record => record.kind === kind && accept(record.data)).reduce((best, record) => !best || Date.parse(record.observedAt) >= Date.parse(best.observedAt) ? record : best, null);
}

function briefFields(text) {
  const fields = {}; let field = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const match = /^(?:[ \t]|[*_#|>-])*([A-Z]+)\b[*_]*(?:[ \t]*:[*_ \t]*|[ \t]+|$)(.*)$/i.exec(line);
    if (match && ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].includes(match[1].toUpperCase())) { field = match[1].toUpperCase(); fields[field] = match[2]; }
    else if (field) fields[field] += `\n${line}`;
  }
  return { goal: fields.GOAL?.trim() || null, acceptance: fields.ACCEPTANCE?.trim() || null };
}
const ROLE_WORD = { __proto__: null, checks: "checks", "code-review": "code review", "security-review": "security review", "ux-review": "UX review", qa: "QA", "evidence-review": "evidence review" };
const PART = { __proto__: null, done: "done", failed: "fail", pending: "wait", unknown: "unknown" };
const PLANNING = ["framed", "designing", "awaiting-you"];
const BEFORE_REVIEW = [...PLANNING, "briefed", "building", "held", "replan"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const dayMonth = ms => { const at = new Date(ms); return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`; };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
const and = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] ?? "";
const STALE_MS = 86400000, NO_START = "start time unknown";
function clockOf(started, now, lastActivity) {
  const start = time(started);
  if (start === null) return { clock: { text: NO_START, stale: false }, until: Infinity };
  const minutes = Math.max(0, Math.floor((now - start) / 60000)), next = start + (minutes + 1) * 60000;
  if (minutes < 24 * 60) return { clock: { text: spentWords(minutes), stale: false }, until: next };
  const last = Math.max(start, time(lastActivity) ?? start), stale = now - last >= STALE_MS;
  return { clock: { text: `since ${dayMonth(start)}`, stale, ...(stale && { since: dayMonth(last) }) }, until: stale ? Infinity : last + STALE_MS };
}
export const runClock = (started, now, lastActivity) => clockOf(started, now, lastActivity).clock;

const PHASE = { __proto__: null,
  framed: ["plan", "agent", false], designing: ["plan", "agent", true], "awaiting-you": ["plan", "owner", true],
  briefed: ["build", "agent", false], building: ["build", "agent", true], held: ["build", "chief", true], replan: ["build", "chief", true],
  reviewing: ["review", "agent", true], repairing: ["repair", "agent", true], verifying: ["merge", "chief", false],
  verified: ["merge", "owner", false], "pr-ready": ["merge", "owner", false], merged: [null, "done"], concluded: [null, "done"], abandoned: [null, "done"],
};

const failedIn = ({ problems, failedRun }, runs) => runs.some(run => run.status === "running" && isSilent(run)) || !!failedRun || problems.some(({ kind }) => kind !== "merge-refused");
const waitsForChief = f => f.merge ? f.merge.refused || !f.merge.review && f.autopilot === true : f.started && !f.works;
const ACTS = [
  ["ended", "nobody", f => f.moved || f.state === "abandoned" || f.ended && !f.asked],
  ["asked", "owner", f => f.asked],
  ["odd", "chief", f => !isKnown(f.state)],
  ["held", "nobody", f => f.told],
  ["never", "chief", f => f.waitLine?.never],
  ["waits", "task", f => f.waitLine],
  ["offered", "chat", f => f.offer && !f.running],
  ["left", "chief", f => f.gone && waitsForChief(f)],
  ["stuck", "chief", f => waitsForChief(f) && (f.silent || !f.merge && f.failed && !f.live && !STOP_STATES.includes(f.state))],
  ["refused", "chief", f => f.merge?.refused],
  ["review", "teammate", f => f.merge?.review],
  ["merges", "chief", f => f.merge && f.autopilot === true],
  ["checks", "board", f => f.merge?.reading && f.autopilot !== true],
  ["merge", "owner", f => f.merge && f.autopilot === false],
  ["unsure", "owner", f => f.merge && f.autopilot === null],
  ["works", "agent", f => f.works],
  ["idle", "chief", f => f.started],
  ["next", "nobody", () => true],
];
function actOf(task, runs) {
  const { state, moved, waitLine, offer, mergeCheck: merge, boss } = task, running = runs.filter(run => run.status === "running"), works = running.some(run => !isSilent(run));
  const facts = { state, moved, waitLine, offer, merge, works, running: running.length, told: task.told, asked: task.reasons.some(({ kind }) => kind !== "merge"), ended: ENDED.includes(state), started: state !== "framed", failed: failedIn(task, runs),
    autopilot: boss.autopilot, silent: boss.silent, gone: ["stopped", "none"].includes(boss.state), live: boss.state === "live" && (works || !running.length || boss.beats) };
  const [name, who] = ACTS.find(([, , when]) => when(facts)), chief = boss.silent || name === "merges" && !boss.beats ? "quiet" : boss.state;
  return { case: name, who, ...(name === "held" && { words: task.told }), ...(name === "offered" && { to: offer }), ...(chief !== "live" && { chief }) };
}

function stepLine(task, runs) {
  const { cycles, reasons, problems, mergeCheck: merge, gateRows: gates, ledger, maxRounds: rounds, currentHead: head } = task, route = task.route.split(",").filter(Boolean);
  const required = cycles.length, judged = !route.includes("build") || !!head, { act } = task, byItself = act.case === "merges";
  const state = PHASE[task.state] ? task.state : "abandoned", build = route.includes("build"), sha = head ? head.slice(0, 7) : null;
  const [gate] = task.gates, answered = !gate && gates.length && (gates.at(-1).answer || boardAnswer(gates.at(-1))) ? gates.at(-1) : null;
  const kept = keptHold(task, gates);
  const running = runs.filter(run => run.status === "running"), live = running.filter(run => !needsLook(run.flag)), queued = runs.filter(run => run.place);
  const flagged = running.filter(run => needsLook(run.flag)).sort((a, b) => flagRank(a.flag) - flagRank(b.flag));
  const partOfRun = run => !needsLook(run?.flag) ? "run" : run.flag.level === "red" ? "lost" : "stale";
  const round = Number(task.round) || 1;
  const reviewing = task.state === "reviewing";
  const clean = cycle => cycle.steps.every(step => step.status === "done");
  const at = Math.max(0, cycles.findIndex(cycle => !clean(cycle)));
  const allClean = reviewing && judged && cycles.every(clean);
  const failed = reviewing && judged && !allClean ? cycles[at].steps.filter(step => step.status === "failed").map(step => ROLE_WORD[step.role] ?? step.role) : [];
  const designOpen = state === "briefed" && theTool().lateDesign(task, task.decisionRows, gates);
  let [step, who, started] = PHASE[designOpen ? "framed" : state === "held" && act.case === "works" ? "building" : state];
  if (allClean) [step, who, started] = ["merge", "chief", false];
  if (["verified", "pr-ready"].includes(state) && !reasons.length) who = "chief";
  if (state === "awaiting-you" && answered) who = "chief";
  if (gate && who !== "done") who = "owner";
  else if ((problems.length || task.moved) && who === "owner") who = "chief";

  const reviewName = i => build ? `review cycle ${i} of ${required}` : required > 1 ? `evidence review ${i} of ${required}` : "the evidence review";
  const NAME = { __proto__: null, plan: task.state === "designing" || designOpen ? "the design" : "the plan", build: build ? "the build" : "the investigation", review: reviewName(at + 1), repair: `repair round ${round} of ${rounds}`, merge: build ? "the merge" : "the conclusion" };
  const actor = list => and([...new Set(list.map(run => `the ${agentWord(run.role)}`))]);
  const ago = run => { const clock = run.clock.text; return clock.startsWith("since ") ? `on ${clock.slice(6)}` : clock === NO_START ? "at a time that is not recorded" : `${clock} ago`; };
  const runText = run => needsLook(run.flag) ? `For the ${agentWord(run.role)} (run ${run.id}), ${run.flag.why}${/[.?!]$/.test(run.flag.why) ? "" : "."}`
    : `The ${agentWord(run.role)} (${run.evidence?.data.provider ? `${run.evidence.data.provider}, ` : ""}run ${run.id}) is at work. It started ${ago(run)}.${run.flag ? ` ${cap(run.flag.why)}.` : ""}`;
  const queueText = run => `The ${agentWord(run.role)} (run ${run.id}) waits for an agent slot: place ${run.place} in the project's queue. It starts when a running agent ends.`;
  const heldAt = gate ? `Held at gate ${gate.id} (the question above).` : task.moved ? MOVED : null;
  const status = who === "owner" ? "need" : problems.length ? "blocked" : failed.length ? "fail" : who === "agent" ? flagged.length ? partOfRun(flagged[0]) : live.length ? "run" : started ? "idle" : "wait" : who === "chief" ? "idle" : "done";
  const agentDetail = idle => flagged.length ? runText(flagged[0]) : live.length ? runText(live[0]) : queued.length ? queueText(queued[0]) : idle;

  const steps = [];
  const order = s => ["plan", "build", "review", "repair", "merge"].indexOf(s);
  const place = key => step === null ? (state === "abandoned" && key !== "plan" ? "after" : "before") : order(key) < order(step) ? "before" : order(key) > order(step) ? "after" : "at";
  const mark = (key, done = "done") => ({ before: done, at: status, after: "wait" })[place(key)];

  const pe = running.find(run => run.role === "pe");
  const planDetail = place("plan") === "before" ? "Framed and briefed." : heldAt ?? (state === "framed" ? "In the backlog. No agent works on it."
    : designOpen ? agentDetail("Briefed. A design joined the route, and it did not run yet.")
    : state === "awaiting-you" ? answered ? `You answered gate ${answered.id}. The chief moves the design on.` : "The design waits for your answer."
    : agentDetail("No agent works on the design now."));
  const designPart = place("plan") === "before" ? "done" : state === "framed" ? "wait" : pe && !designOpen ? "done" : status;
  steps.push({ key: "plan", label: "Plan", status: mark("plan"), detail: planDetail,
    parts: [["framed", "done"], ...(route.includes("design") ? [["design", designPart]] : []),
      ...(route.includes("pe") ? [["PE check", pe ? partOfRun(pe) : PLANNING.includes(state) || task.peOpen ? "wait" : "done"]] : []),
      ["briefed", PLANNING.includes(state) ? "wait" : "done"]] });

  const doneBuild = build ? task.pr ? `PR ${task.pr}${sha ? `, last commit ${sha}` : ""}.` : task.size === "fix" ? "No pull request." : "Built." : "The report is written.";
  const buildDetail = { before: doneBuild, after: "" }[place("build")] ?? heldAt ?? (state === "held" && act.case !== "works" ? task.hold === "round" ? `Held after ${plural(Number(task.round) || 0, "repair round")} that did not make it clean.` : "Held by the chief."
    : state === "replan" ? "It needs a new plan." : agentDetail(state === "briefed" ? "Briefed. No agent took the brief yet." : `No agent works on ${NAME.build} now.`));
  steps.push({ key: "build", label: build ? "Build" : "Investigate", status: mark("build"), detail: buildDetail });

  const why = required > 1 ? task.risk ? `A risk flag (${task.risk.replace(/,/g, ", ")}) needs ${required} clean cycles.` : task.size === "large" ? `A large task needs ${required} clean cycles.` : `The project needs ${required} clean cycles.` : "";
  const reviewLabel = number => build ? `Review ${number} of ${required}` : required > 1 ? `Evidence review ${number} of ${required}` : "Evidence review";
  const partOf = item => item.status === "running" ? partOfRun(runs.find(run => run.id === item.run)) : PART[item.status] ?? "unknown";
  const waiting = cycle => cycle.steps.map(item => [ROLE_WORD[item.role] ?? item.role, "wait"]);
  if (task.state === "repairing") {
    const fails = ledger.filter(row => String(row.pr) === task.pr && ["findings", "checks-fail", "qa-fail"].includes(row.kind)), last = fails.at(-1);
    const what = last ? { "checks-fail": "The checks failed", "qa-fail": "QA failed" }[last.kind] ?? `The ${ROLE_WORD[(runs.find(run => run.id === last.run)?.role ?? "").replace(/er$/, "")] ?? "review"} found problems` : "A review found problems";
    steps.push({ key: "review", label: last && positive(last.cycle) ? reviewLabel(positive(last.cycle)) : build ? "Review" : "Evidence review", status: "fail", detail: `${what}${last?.sha && build ? ` on ${String(last.sha).slice(0, 7)}` : ""}.` });
    steps.push({ key: "repair", label: `Repair, round ${round} of ${rounds}`, status, detail: heldAt ?? agentDetail("No agent works on the repair now.") },
      { key: "again", label: "Review again", status: "wait", detail: build ? `A new commit starts again from cycle 1 of ${required}.` : "The evidence review starts again.", parts: cycles[0] ? waiting(cycles[0]) : [] });
  } else for (const [i, cycle] of cycles.entries()) {
    if (place("review") === "before" && !clean(cycle)) continue;
    const where = place("review"), pos = where === "at" ? i < at ? "before" : i > at ? "after" : "at" : where;
    const first = build ? task.pr ? "Starts when the build is done." : "Starts when the PR opens." : "Starts when the report is written.";
    const runningRun = cycle.steps.map(item => runs.find(run => run.id === item.run)).find(Boolean);
    const detail = pos === "before" ? build && sha ? `Clean on ${sha}.` : "Clean."
      : pos === "after" ? where === "after" && i === 0 && BEFORE_REVIEW.includes(task.state) ? first : why
      : heldAt ?? (failed.length ? `${cap(and(failed))} failed${sha ? ` on ${sha}` : ""}.` : `${build ? sha ? `On the last commit (${sha}).` : "The board does not know the PR's last commit, so it shows no verdicts yet." : "The evidence review checks the report."}${running.length ? ` ${runText(runningRun ?? flagged[0] ?? live[0])}` : ""}`);
    const parts = pos === "before" ? cycle.steps.map(item => [ROLE_WORD[item.role] ?? item.role, "done"]) : BEFORE_REVIEW.includes(task.state) ? waiting(cycle) : cycle.steps.map(item => [ROLE_WORD[item.role] ?? item.role, partOf(item)]);
    steps.push({ key: `review-${i + 1}`, label: reviewLabel(i + 1), status: { before: "done", at: status, after: "wait" }[pos], detail, parts });
  }

  const mergeDetail = { before: build ? task.state === "concluded" ? "Closed with no merge." : "Merged." : "The report went to you.", after: build ? `After ${plural(required, "clean cycle")}${required > 1 ? " on one commit" : ""}.` : "The report goes to you." }[place("merge")]
    ?? (heldAt && merge && !merge.ok ? `${merge.text} ${heldAt}` : heldAt) ?? (!build ? "The chief concludes it." : task.state === "verifying" || allClean ? "The chief checks the verdicts first." : merge && !merge.ok ? merge.text
      : `${merge ? `${merge.text} ` : ""}${byItself ? "Autopilot merges it." : act.case === "merge" ? "Autopilot is off, so the merge waits for you." : act.case === "unsure" ? "The board cannot tell if autopilot is on, so the merge waits for you." : ""}`.trim());
  steps.push({ key: "merge", label: build ? "Merge" : "Conclude", status: mark("merge"), detail: mergeDetail });

  const name = step === "review" ? NAME.review : NAME[step] ?? "";
  const needs = reasons.length ? reasons.map(reason => `${reason.text}${reason.recommendation ? `${reason.text.includes(LINE) ? LINE : " "}I recommend: ${reason.recommendation}` : ""}`).join(reasons.some(reason => reason.text.includes(LINE)) ? LINE : " ") : null;
  const CHIEF = { __proto__: null,
    held: () => `${task.hold === "round" ? `Held after ${plural(Number(task.round) || 0, "repair round")} that did not make it clean.` : "Held by the chief."}${kept ? ` You answered gate ${kept.id}: ${HOLD_OPTIONS[2]}.` : answered ? ` You answered gate ${answered.id}, so the chief moves it on.` : ""}`,
    replan: () => `The last repair round did not fix its findings, so the task needs a new plan.${answered ? ` You answered gate ${answered.id}.` : ""}`,
    "awaiting-you": () => `You answered gate ${answered.id}. The chief moves the design on.`,
    verifying: () => build ? "The chief checks the verdicts before the merge." : "The chief checks the evidence review before the conclusion.",
    verified: () => merge && !merge.ok ? merge.text : build ? `Verified.${byItself ? ` Autopilot merges ${task.pr ? `PR ${task.pr}` : "it"}.` : ""}` : "Verified. The chief concludes it.",
  };
  CHIEF["pr-ready"] = CHIEF.verified;
  const IDLE = { __proto__: null, framed: "In the backlog. No agent works on it.", briefed: `Briefed. No agent works on ${designOpen ? "the design that joined the route" : NAME.build} yet.` };
  const noHead = build && reviewing && !head ? " The board does not know the PR's last commit." : "";
  const nowText = who === "done" ? { merged: build ? "Merged." : "Done.", concluded: build ? "Closed with no merge." : "Concluded. The report went to you.", abandoned: "Abandoned." }[state]
    : problems.length ? problems.map(problem => problem.text).join(" ")
    : task.moved ? MOVED
    : act.case === "held" && !kept ? `${cap(heldWords(act))}.`
    : allClean ? build ? `The reviews are done, with ${plural(required, "clean cycle")} on ${sha}.` : "The evidence review is done."
    : failed.length ? `${cap(and(failed))} failed${sha ? ` on ${sha}` : ""}.`
    : who === "chief" ? CHIEF[state]()
    : running.length ? [live.length && `${cap(actor(live))} ${new Set(live.map(run => run.role)).size > 1 ? "are" : "is"} at work on ${name}.${noHead}`, ...flagged.map(run => `${run.flag.text}. ${runText(run)}`)].filter(Boolean).join(" ")
    : queued.length ? queueText(queued[0])
    : `${IDLE[state] ?? `No agent works on ${name} now.`}${noHead}`;

  const pending = reviewing && judged ? cycles[at].steps.find(item => item.status === "pending") : null;
  const after = at + 1 < required ? reviewName(at + 2) : NAME.merge;
  const NEXT = { __proto__: null,
    framed: route.includes("design") ? "The design." : `${cap(NAME.build)}.`,
    designing: "The design goes to you. It waits for your answer only when it changes what you see or data that you keep.",
    "awaiting-you": answered ? `The chief briefs ${NAME.build}.` : `${cap(NAME.build)} is briefed after your answer.`,
    briefed: designOpen ? "The design." : `${cap(NAME.build)}.`,
    building: build ? `Review cycle 1 of ${required}, ${task.pr ? "on the PR's last commit" : "when the PR opens"}.` : `${cap(reviewName(1))}.`,
    held: kept ? "It waits for you." : answered ? `${cap(NAME.build)} goes on, or the chief briefs it again.` : "The chief decides how it goes on. If it needs you, its question shows in Needs you.",
    replan: "The chief briefs it again.",
    reviewing: allClean ? build ? "The chief checks the verdicts, then the merge." : "The chief checks the evidence review, then the conclusion."
      : failed.length ? build ? "A repair round, then the reviews start again at cycle 1." : "A repair round, then the evidence review starts again."
      : !build ? at + 1 < required ? `${cap(reviewName(at + 2))}.` : "The conclusion. The report comes to you."
      : !head ? "The review cycles on the PR's last commit, then the merge."
      : pending ? `${cap(ROLE_WORD[pending.role] ?? pending.role)}, then ${after}.` : `${cap(after)}.`,
    repairing: build ? "The reviews start again at cycle 1 on the new commit." : "The evidence review starts again.",
    verifying: build ? "The merge." : "The conclusion. The report comes to you.",
    verified: build ? "Done after the merge." : "The conclusion. The report comes to you.",
  };
  NEXT["pr-ready"] = NEXT.verified;
  const AFTER = { __proto__: null, replan: "The chief briefs it again after your answer.", "awaiting-you": `${cap(NAME.build)} is briefed after your answer.` };
  const next = who === "done" || task.moved ? null : gate ? AFTER[state] ?? `${cap(name)} ${started ? "goes on" : "starts"} after your answer.` : NEXT[state];
  const made = { build, investigate: route.includes("investigate") };
  if (!route.length || state !== task.state) return { steps: [], current: null, name: null, ...made, cycles: null, now: needs ? { needs: true, text: needs } : { needs: false, stale: false, text: route.length ? taskWord(task).reason : NO_ROUTE }, next: null };
  return { steps, current: step, name: name || null, ...made, cycles: { clean: judged ? cycles.filter(clean).length : null, required }, now: needs ? { needs: true, text: needs } : { needs: false, stale: ["stale", "lost"].includes(status), text: nowText }, next };
}
const NO_ROUTE = "The logbook records no route for this task, so the board shows no steps.";
const MOVED = `${cap(MOVED_COPY)}.`;


const taskRows = memo(tasks => tasks.filter(task => /^T[1-9]\d*$/.test(task.id)));
const namesOf = memo(tasks => taskNames(taskRows(tasks)));
const graphIn = memo((tasks, milestones, gates, decisions) => shownGraph(waitGraph(taskRows(tasks), milestones, gates, decisions), gates));
const graphOf = ({ tables }) => graphIn(tables.tasks ?? NONE, tables.milestones ?? NONE, tables.gates ?? NONE, tables.decisions ?? NONE);
const waitsIn = memo(() => new Map());
const movedFroms = memo(tasks => taskRows(tasks).map(task => [movedIn({ shared: true }, task).movedFrom, task.id]).filter(([from]) => from));
const cardWaits = (task, graph) => { const kept = waitsIn(graph); if (!kept.has(task.id)) kept.set(task.id, waitsFor(task, graph)); return kept.get(task.id); };
const LOST_FIX = id => `ask the chief to repair the logbook, or to propose ${id} again.`;
const gateGraph = (gate, graph) => {
  const breakdown = breakdownGate(gate, graph.milestones) ?? null;
  return { breakdown, name: breakdown && graph.milestones.get(breakdown).name, lost: (graph.byGate.get(gate.id) ?? NONE).filter(milestone => milestone.state === "lost").map(milestone => `${lostWhy(milestone)}: ${LOST_FIX(milestone.id)}`) };
};
const waitsFor = (task, graph) => shownWaits(task, graph).map(wait =>
  wait.odd ? { odd: true, met: false, never: true }
  : wait.milestone ? { breakdown: { id: wait.milestone.id, gate: wait.milestone.gate ?? null, pilot: wait.milestone.pilot, state: wait.milestone.state, gateFound: !!wait.milestone.gateFound, ...(wait.milestone.missing && { missing: true }), ...(wait.milestone.named !== undefined && { named: wait.milestone.named }) }, met: false, never: ["dropped", "lost"].includes(wait.milestone.state) }
  : { id: wait.id, state: wait.state ?? null, pilot: !!wait.pilot, met: MET.includes(wait.state), never: dead(wait.state) || !!wait.loop, ...(wait.loop && { loop: true }) });
const BREAKDOWN_WAIT = { __proto__: null,
  proposed: (id, gate) => `your approval of ${milestoneName({ id }, true)} (gate ${gate})`,
  changing: (id, gate) => `the new breakdown of ${milestoneName({ id }, true)}: you asked for changes (gate ${gate})`,
  dropped: (id, gate) => `the breakdown of ${milestoneName({ id }, true)}, which you dropped (gate ${gate})`,
};
const waitName = wait => wait.breakdown ? BREAKDOWN_WAIT[wait.breakdown.state]?.(wait.breakdown.id, wait.breakdown.gate) ?? `the breakdown of ${milestoneName({ id: wait.breakdown.id }, true)}, ${wait.breakdown.missing ? "which is not in the logbook" : !wait.breakdown.gate ? "whose milestone names no breakdown gate" : wait.breakdown.named !== undefined ? `whose gate ${wait.breakdown.gate} ${namedText(wait.breakdown.named, wait.breakdown.id)}` : wait.breakdown.gateFound ? `whose gate ${wait.breakdown.gate} is not a breakdown gate` : `whose gate ${wait.breakdown.gate} is not in the logbook`}`
  : `${wait.id}${wait.pilot || wait.word ? ` (${[wait.pilot && "pilot", wait.word].filter(Boolean).join(", ")})` : ""}`;
function namedWaits(task, byKey) {
  if (!task.waits.length) return { waits: task.waits, waitLine: task.waitLine };
  const waits = task.waits.map(wait => wait.id ? { ...wait, word: `${wait.state === null ? "not in the logbook" : byKey.get(`${task.project}/${wait.id}`)?.word ?? wait.state}${wait.loop ? ", in a loop" : ""}` } : wait);
  return { waits, waitLine: task.waitLine && waitLine(task, waits) };
}
function waitLine(task, waits) {
  const unmet = ENDED.includes(task.state) ? [] : waits.filter(wait => !wait.met), breakdown = unmet.some(wait => wait.breakdown);
  const open = [...unmet.filter(wait => wait.never), ...unmet.filter(wait => !wait.never && (!breakdown || wait.breakdown))];
  if (!open.length) return null;
  const never = open.some(wait => wait.never), named = open.filter(wait => !wait.odd), odd = named.length < open.length ? " Its waits cell has text that is not a task id: the chief sets its waits again." : "";
  const loop = open.some(wait => wait.loop) ? " Its waits make a loop, which never ends: the chief sets its waits again." : "";
  if (!named.length) return { never, waits: open, text: `It cannot start.${odd}` };
  return { never, waits: open, text: `Waits for ${and(named.map(waitName))}${never ? ": it cannot start." : "."}${odd}${loop}${!never && inDesign(task) ? " Design and PE may run." : ""}` };
}

let stateTool;
const theTool = () => stateTool ??= createStateTool({ defaultRoot: () => { throw new Error("the board names each root"); } });
const carried = new Map();
function carryOver(checkout, task, head, rows) {
  const key = ENDED.includes(task.state) && checkout && JSON.stringify([checkout, task.id, task.route, head, rows.length]);
  if (key && carried.has(key)) return carried.get(key);
  const missed = outsideCounts().misses, result = theTool().carryOver(checkout, task, head, rows);
  if (key && outsideCounts().misses === missed) carried.set(key, result);
  return result;
}

function card(source, project, group, task, now, graph, landing, waits, moved, boss) {
  let until = Infinity, outside = false;
  const used = outsideCounts().uses;
  const soon = at => { if (at > now && at < until) until = at; };
  const records = (byTask(project.observations?.records ?? NONE).get(task.id) ?? NONE).filter(record => { const at = time(record.observedAt); soon(at); return at !== null && at <= now; });
  const pr = latest(records, "pr", data => String(data.number) === task.pr);
  const completion = latest(records, "completion", data => data.state === task.state);
  const files = latest(records, "files");
  const ledger = rows(project, "ledger", task);
  const times = [...rows(project, "runs", task).flatMap(run => [run.started, run.ended]), ...ledger.map(row => row.at), ...rows(project, "decisions", task).map(row => row.at)].map(time).filter(at => at !== null);
  const lastActivity = times.length ? new Date(Math.max(...times)).toISOString() : null;
  const shared = !!project.shared, chiefs = project.chiefs ?? NONE, chiefOf = id => chiefs.find(chief => chief.id === id);
  const goneCheckouts = project.goneCheckouts ?? NONE, unchecked = project.uncheckedCheckouts ?? NONE;
  const where = checkout => shared && checkout?.startsWith("/") ? { checkoutName: checkoutLabel(project.checkouts ?? NONE, checkout), checkoutGone: unchecked.includes(checkout) ? null : goneCheckouts.includes(checkout) } : {};
  const runs = rows(project, "runs", task).map(({ checkout, ...run }) => { const evidence = latest(records, "run", data => data.run === run.id); const chief = shared ? chiefOf(run.chief) : null, provider = evidence?.data.provider ?? (chief ? title(chief.provider) : null), running = run.status === "running" && clockOf(run.started, now, lastActivity); if (running) soon(running.until); return { ...run, ...where(checkout), evidence, provider, clock: running ? running.clock : null, flag: null, place: queuePlaces(project.tables.runs ?? NONE).get(run.id) ?? null }; });
  const writer = runs.filter(run => WRITERS.includes(run.role) && String(run.branch ?? "").toLowerCase() === String(task.branch ?? "").toLowerCase() && /^R[1-9]\d*$/.test(run.id)).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).at(-1);
  const agents = runs.filter(run => run.status === "running").map(run => ({ id: run.id, role: run.role, provider: run.provider, evidence: run.evidence, recordedStatus: run.status, stale: run.clock.stale }));
  const label = id => chiefOf(id) ? chiefName(id, chiefOf(id).provider) : id;
  const allGates = rows(project, "gates", task).map(gate => !gate.answer && endedByMerge(gate, task, rows(project, "decisions", task)) ? { ...gate, ended: true } : gate), gates = allGates.filter(gate => openGate(gate, task) && !gate.ended);
  const gateOwner = gate => ownerOf(gate, task);
  const reasons = gates.map(gate => {
    const { breakdown, name, lost } = gateGraph(gate, graph);
    return { kind: "gate", ...(gate.kind === DESIGN_GATE && { design: true }), key: `${project.key}/${gate.id}`, text: gate.kind === "replace" ? OLD_TAKEOVER : [...gateLines(gate, graph.milestones), ...lost].join(LINE), recommendation: gate.kind !== "replace" && gate.recommendation || null, gateId: gate.id, options: optionsOf(gate), digest: gateDigest(gate), due: project.dues?.[gate.id], owner: shared ? gateOwner(gate) : null, logbook: project.key,
      breakdown: breakdown ? { key: `${project.key}/${breakdown}`, id: breakdown, name } : null };
  });
  const milestoneOf = gate => { const { breakdown } = gateGraph(gate, graph); return breakdown && `${project.key}/${breakdown}`; };
  const boardAnswers = allGates.filter(boardAnswer).map(gate => ({ key: `${project.key}/${gate.id}`, gateId: gate.id, logbook: project.key, milestone: milestoneOf(gate), question: String(gate.question ?? "").split(LINE)[0], answer: boardAnswer(gate).answer, at: boardAnswer(gate).at, owner: shared ? gateOwner(gate) : null, ...(gate.kind === DESIGN_GATE && { design: true }) }));
  if (task.state === "awaiting-you" && !gates.length && !allGates.at(-1)?.answer && !boardAnswer(allGates.at(-1))) reasons.push({ kind: "design", text: "The design waits for your answer." });
  const round = Number(task.round || 0), repairing = task.state === "repairing";
  const verdicts = task.pr ? ledger.filter(row => String(row.pr) === task.pr && /^[0-9a-f]{40}$/.test(row.sha)) : [];
  const rounds = verdicts.map(row => { const run = runs.find(run => run.id === row.run); return run ? Number(run.round || 0) : null; });
  const first = verdicts.findLastIndex((row, i) => verdicts.findIndex(other => other.sha === row.sha) === i);
  const known = round === 0 || rounds.some(r => r !== null && r <= round);
  const reviewed = !repairing && known && first > rounds.findLastIndex(r => r !== null && r < round) ? verdicts[first].sha : null;
  const head = pr?.data.head ?? reviewed;
  const headBasis = pr?.data.head ? "observed" : head ? "ledger" : null;
  const route = task.route.split(",").filter(Boolean), build = route.includes("build");
  const judged = !cannotRead(project, "ledger") && (!build || !!head);
  const verified = ["verified", "pr-ready"].includes(task.state) && build;
  const checked = verified && head && landing ? landing(source.id, head, task.pr, project) : null;
  outside ||= !!checked;
  const projectCheck = checked?.scope === "project" ? checked : null;
  const checkName = projectCheck ? "The project check" : "The merge check";
  const merge = !verified ? null : !head ? { ok: false, text: `The merge check is not checked, because the board does not know ${task.pr ? `the last commit of PR ${task.pr}` : "the task's PR"}.` }
    : !checked ? { ok: false, text: `The merge check is not checked on ${head.slice(0, 7)}, because this board cannot run it.` }
    : checked.unread ? { ok: false, ...(checked.reading && { reading: true }), text: `${checkName} is not checked yet on ${head.slice(0, 7)}: ${checked.reason}.` }
    : checked.review ? { ok: false, review: true, text: `Waits for review: clean on ${head.slice(0, 7)}, and a teammate approves PR ${task.pr} on GitHub.` }
    : checked.ok ? { ok: !projectCheck, text: `${checkName} passes on ${head.slice(0, 7)}. ${projectCheck ? "The global merge check is not checked. " : ""}The board does not check the PR's head branch.` }
    : { ok: false, refused: true, text: `${checkName} refuses ${head.slice(0, 7)}. ${cap(checked.reason.trim()).replace(/[^.!?]$/, "$&.")}` };
  const checkout = isAbsolute(project.checkout ?? "") ? project.checkout : undefined, carry = !repairing && build && head ? carryOver(checkout, task, head, ledger) : null;
  outside ||= !!carry && !!checkout && !ENDED.includes(task.state);
  const current = repairing ? [] : build ? carry?.rows ?? [] : ledger.filter(row => !row.sha);
  const steps = [...(build ? ["checks"] : []), ...route.filter(block => CLEAN[block])];
  const required = Math.max(positive(source.config?.["cycles.small"]) ?? 1, task.size === "large" ? Math.max(2, positive(source.config?.["cycles.large"] ?? source.config?.autopilot_cycles) ?? 2) : 1, task.risk ? Math.max(2, positive(source.config?.["cycles.risk"]) ?? 2) : 1);
  const count = Math.min(Math.max(required, ...ENDED.includes(task.state) ? current.map(row => positive(row.cycle) ?? 0) : []), 10);
  const verdict = (role, number) => current.filter(row => (role === "checks" || positive(row.cycle) === number) && (row.kind === CLEAN[role] || (FAILED[role] ?? []).includes(row.kind) && (row.kind !== "findings" || runs.some(run => run.id === row.run && run.role === (RUN_ROLE[role] ?? role))))).at(-1) ?? null;
  const problems = merge?.refused ? [{ kind: "merge-refused", text: merge.text }] : [];
  const cycles = Array.from({ length: count }, (_, i) => ({ number: i + 1, steps: steps.map(role => {
    const last = verdict(role, i + 1);
    const open = Array.from({ length: count }, (_, j) => j + 1).find(number => !verdict(role, number));
    const running = runs.find(run => run.status === "running" && run.role === (RUN_ROLE[role] ?? role) && (run.evidence ? (run.evidence.data.head ?? null) === head && run.evidence.data.cycle === i + 1 : open === i + 1));
    return { role, status: !judged ? "unknown" : last ? last.kind === CLEAN[role] ? "done" : "failed" : running ? "running" : "pending", evidence: last, run: running?.id ?? null };
  }) }));
  for (const [index, row] of current.entries()) {
    if (!["checks-fail", "qa-fail"].includes(row.kind)) continue;
    const newer = current.slice(index + 1).find(other => other.kind === (row.kind === "checks-fail" ? "checks-pass" : "qa-pass") && (row.kind === "checks-fail" || other.cycle === row.cycle));
    if (!newer && !merge?.ok) problems.push({ kind: row.kind, text: `${row.kind === "checks-fail" ? "Checks" : "QA"} failed on the recorded PR head; the chief repairs it.`, evidence: row });
  }
  const worker = project.shared ? NO_SLOT_NOTES.includes(String(chiefOf(task.chief)?.provider ?? "").toLowerCase()) : task.branch.startsWith("codex/");
  const inferred = pr?.data.state === "open" && worker && !agents.length;
  const failedRun = runs.find(run => run.status === "failed" && failedNow(run, runs, now)) ?? null;
  if (failedRun) soon(time(failedRun.ended) + DAY_MS + 1);
  const oldCopyAsksNothing = moved || !!project.old && ENDED.includes(task.state);
  const milestone = task.milestone ? graph.milestones.get(task.milestone) : null;
  const completionDecision = rows(project, "decisions", task).filter(row => row.decision === `state ${task.state}`).at(-1);
  const completedAt = completion ? time(completion.data.at) : ["merged", "concluded", "abandoned"].includes(task.state) ? time(completionDecision?.at) : null;
  const brief = project.contents?.[latest(records, "artifact", data => data.type === "brief")?.id]?.text ?? null;
  const moves = movesOf(project.tables.decisions ?? NONE);
  const found = (to, key) => rows(project, "findings", { id: to }).find(row => row.key === key);
  const findings = [
    ...rows(project, "findings", task).map(row => ({ ...row, movedFrom: (moves.to.get(task.id) ?? NONE).find(({ move }) => move.key === row.key)?.row.task ?? null })),
    ...(moves.from.get(task.id) ?? NONE).map(({ row, move }) => ({ severity: move.severity ?? "", summary: row.decision.slice(row.decision.indexOf(":") + 1).trim(), ...found(move.to, move.key), run: move.from ?? "", task: task.id, key: move.was, status: "moved", reason: "", movedTo: move.to })),
  ];
  const result = { key: `${project.key}/${task.id}`, source: source.id, sourceLabel: source.label, providerStandIn: standInOf(source, project), repository: githubRepository(pr?.data.repository) ?? githubRepository(project.repository), lastActivity, headBasis, project: project.key, group: group.key, projectName: group.name, archived: group.archived, milestone: task.milestone ? { key: `${project.key}/${task.milestone}`, id: task.milestone, name: milestone?.name ?? null, pilot: milestone?.pilot === task.id } : null, waits, waitLine: moved ? null : waitLine(task, waits), priority: PRIORITIES.includes(task.priority) ? task.priority : "", kind: TASK_KINDS.includes(task.kind) ? task.kind : "", ...Object.fromEntries(["id", "title", "size", "risk", "route", "state", "branch", "pr", "round", "keys", "hold", "approvals", "request"].map(field => [field, task[field] ?? ""])), prEvidence: pr, currentHead: head, completedAt, boardAnswers, visible: !DONE.includes(task.state) || completedAt !== null && completedAt <= now && completedAt >= now - DONE_MS, agents, inferredWork: inferred, cycles, carriedFrom: carry?.from ?? null, requiredCycles: required, maxRounds: positive(source.config?.max_rounds) ?? 3, reasons: oldCopyAsksNothing ? NONE : reasons, problems, failedRun: failedRun?.id ?? null, boss, told: toldWords(task, rows(project, "decisions", task), allGates), offer: SIDES.includes(task.offer) && task.offer !== chiefOf(task.chief)?.provider ? task.offer : null, runs, ledger, gates: oldCopyAsksNothing ? NONE : gates, findings, decisions: rows(project, "decisions", task).slice(-10), decisionRows: rows(project, "decisions", task), gateRows: allGates, peOpen: theTool().peOpen(task, rows(project, "decisions", task), runs), brief, briefFields: briefFields(brief), projectCheck, mergeCheck: merge, loop: null, changedFiles: files && { ...files.data, observedAt: files.observedAt }, mayConflict: [], runClocks: Object.fromEntries(runs.filter(run => run.status === "running").map(run => [run.id, run.clock])), goneRun: writer?.checkoutGone ? writer.id : null, artifacts: records.filter(record => record.kind === "artifact").map(record => ({ ...record, content: project.contents?.[record.id] ?? null })), diagnostics: [...project.diagnostics], ...holderOf(project, task, label), ...movedIn(project, task), ...(moved && { moved }) };
  if (DONE.includes(task.state) && completedAt !== null) { soon(completedAt); soon(completedAt + DONE_MS + 1); }
  result.act = actOf(result, runs);
  if (["merge", "unsure"].includes(result.act.case)) result.reasons = [...result.reasons, { kind: "merge", unchecked: !merge.ok, at: verdicts.at(-1)?.at, text: `${result.act.case === "merge" ? "Autopilot is off" : "The board cannot tell if autopilot is on"}, so the merge waits for you.${merge.ok ? "" : ` ${merge.text}`}` }];
  result.word = taskWord(result).word;
  return { base: result, until: outsideCounts().uses > used ? now : outside ? Math.min(until, now + OUTSIDE_MS) : until };
}
const DONE_MS = 7 * 86400000, OUTSIDE_MS = 60_000;

export const failedNow = (run, runs, now) => { const ended = time(run.ended); return ended !== null && ended > now - DAY_MS && ended <= now && !runs.some(other => other.role === run.role && time(other.started) > time(run.started)); };
const TOLD_MAX = 160, textCut = text => { const points = [...text]; return points.length > TOLD_MAX ? `${points.slice(0, TOLD_MAX - 1).join("").trimEnd()}…` : text || null; };
function toldWords(task, decisions, gates) {
  const said = toldTo(task, decisions).map(row => row.decision);
  if (!said.length && keptHold(task, gates)) said.push(HOLD_OPTIONS[2]);
  return textCut(said.join(" · ").replace(/\s+/gu, " ").trim());
}
const chiefTag = owner => chiefName(owner.id, owner.provider);
function conflictsOf(tasks) {
  const open = tasks.filter(task => task.owner && task.changedFiles && !ENDED.includes(task.state)), found = new Map();
  const add = (task, other, paths) => (found.get(task.key) ?? found.set(task.key, []).get(task.key)).push({ key: other.key, id: other.id, chief: chiefTag(other.owner), paths });
  for (const [i, a] of open.entries()) {
    const mine = new Set(a.changedFiles.paths);
    for (const b of open.slice(i + 1)) {
      const paths = a.project === b.project && a.owner.id !== b.owner.id ? b.changedFiles.paths.filter(path => mine.has(path)) : NONE;
      if (!paths.length) continue;
      add(a, b, paths); add(b, a, paths);
    }
  }
  return found;
}

function holderOf(project, task, label) {
  if (project.old) {
    const provider = project.old.provider;
    return { old: { provider, label: `Old · ${title(provider)} · read-only`, finished: ENDED.includes(task.state) }, who: provider, holder: `Old · ${title(provider)} · read-only` };
  }
  if (!project.shared) return {};
  const chief = task.chief ? (project.chiefs ?? NONE).find(row => row.id === task.chief) ?? null : null;
  const owner = task.chief ? { id: task.chief, provider: chief?.provider ?? null, label: label(task.chief), ...(!chief && project.chiefs && { unlisted: true }) } : null;
  return { shared: true, owner, who: String(owner?.provider ?? "").toLowerCase(), holder: owner ? owner.label : "Unclaimed" };
}

const ownerOf = (gate, task) => (gate.kind === "replace" && gate.chief) || task.chief || gate.chief || null;
const OLD_TAKEOVER = "An older sage asked to move this task to another chief. An answer only closes the question and moves nothing. To move the task, tell any chat to take it.";
const title = value => String(value ?? "").charAt(0).toUpperCase() + String(value ?? "").slice(1);
function movedIn(project, task) {
  if (!project.shared) return {};
  try {
    const record = JSON.parse(task.adoption || "null");
    return record?.version === 2 && /^[a-z][a-z0-9-]*$/.test(record.provider ?? "") && /^T[1-9]\d*$/.test(record.task ?? "") ? { was: `was ${title(record.provider)} ${record.task}`, movedFrom: `${record.provider} ${record.task}` } : {};
  } catch {
    return {};
  }
}
export const isOpen = task => !ENDED.includes(task.state) && !task.moved;
export const rowState = task => task.state === "abandoned" ? "done" : task.reasons.length ? "needs" : !isOpen(task) ? "done" : task.agents.length ? "work" : "waits";
const gateNumber = gate => Number(gate.slice(1));
function approvedDesigns(sources, byKey) {
  const found = new Map();
  for (const project of sources.flatMap(source => source.projects)) for (const design of project.designs ?? NONE) {
    const key = `${project.key}/${design.task}`, was = found.get(key);
    if (byKey.has(key) && (!was || time(design.at) > time(was.at) || time(design.at) === time(was.at) && gateNumber(design.gate) > gateNumber(was.gate))) found.set(key, { key: `${key}/${design.gate}`, ...design });
  }
  return found;
}
const DAY_MS = 86400000, ACTIVE_DAYS = 14, OLDER_DAYS = 30;
const PROBLEM_NEEDS = ["logbook", "limit", "milestones", "releases", "missing", "source", "unread", "orphan"];
const bookLast = memo((decisions, gates) => [...decisions.map(row => row.at), ...gates.flatMap(gate => [gate.at, boardAnswer(gate)?.at])].map(time).reduce((last, at) => at === null ? last : Math.max(last, at), 0));
const logbookLabel = ({ source }) => source.provider ? source.label ?? source.provider : "shared";
function archiveFacts(books) {
  let archivedAt = null;
  for (const { project } of books) {
    for (const row of project.tables.decisions ?? NONE) if (!row.task && row.decision === "project archived" && time(row.at) !== null) archivedAt = Math.max(archivedAt ?? 0, time(row.at));
  }
  const count = name => books.reduce((n, { project }) => n + (project.tables[name] ?? NONE).filter(row => name !== "gates" || row.answer).length, 0);
  return { logbooks: books.map(book => book.project.key), kept: { milestones: count("milestones"), findings: count("findings"), answers: count("gates") }, archivedAt: archivedAt === null ? null : new Date(archivedAt).toISOString() };
}
const listOf = (archived, needsOwner, last, at) => archived ? "archived" : needsOwner ? "needs" : last && at - last > OLDER_DAYS * DAY_MS ? "older" : last && at - last <= ACTIVE_DAYS * DAY_MS ? "active" : "quiet";
const repoPath = url => githubRepository(url)?.slice("https://github.com/".length) ?? null;
const unique = list => list.filter((item, i) => item && list.indexOf(item) === i);

function projectGroups(sources) {
  const byName = new Map(), groups = [], notes = [];
  for (const source of sources) for (const project of source.projects) if (!project.old) byName.set(project.name, [...(byName.get(project.name) ?? []), { source, project }]);
  const keys = books => books.map(book => book.project.key).join(" and ");
  const note = (books, message) => notes.push({ source: books.map(book => book.source.id).join(" + "), project: books[0].project.name, message });
  for (const books of byName.values()) {
    if (unique(books.map(book => book.project.checkout)).length > 1) {
      note(books, `Two projects: ${keys(books)} have one logbook key but name different checkouts, so the board keeps them apart.`);
      for (const book of books) groups.push({ key: book.project.key, books: [book] });
      continue;
    }
    const unknown = books.filter(book => !book.project.checkout);
    if (books.length > 1 && unknown.length) note(books, `One project: the checkout of ${keys(unknown)} is not known, and the logbook key is the same.`);
    groups.push({ key: books[0].project.name, books });
  }
  for (const source of sources) for (const project of source.projects.filter(project => project.old)) {
    const group = groups.find(group => group.books.some(book => book.project.key === project.old.of));
    if (group) group.books.push({ source, project }); else groups.push({ key: project.key, books: [{ source, project }] });
  }
  for (const group of groups) {
    const own = group.books.filter(book => !book.project.old), known = own.filter(book => book.project.checkout), trusted = known.length ? known : own.length ? own : group.books;
    const projects = trusted.map(book => book.project), first = field => projects.map(project => project[field]).find(Boolean) ?? null;
    const names = unique(projects.map(project => project.displayName));
    if (names.length > 1) note(trusted, `Two display names: the board shows "${names[0]}" (the first source), not ${names.slice(1).map(other => `"${other}"`).join(", ")}.`);
    const archived = trusted.filter(book => book.project.archived);
    if (archived.length && archived.length < trusted.length) note(trusted, `Archived in ${keys(archived)} only: the board does not archive the project.`);
    const merged = { name: projects[0].name, displayName: first("displayName"), upstream: first("upstream"), repository: first("repository"), checkout: first("checkout") };
    const full = repoPath(merged.upstream) ?? repoPath(merged.repository), folder = merged.checkout ? plainName(basename(merged.checkout)) : null;
    const all = group.books.map(book => book.project), problem = all.flatMap(project => project.diagnostics)[0] ?? null;
    const remote = full ? `${full}${!merged.displayName && repoPath(merged.upstream) ? " (upstream)" : ""}` : null, unread = projects.some(project => project.remoteUnread);
    const linked = own.flatMap(book => book.project.checkouts ?? NONE), live = linked.filter(item => !item.gone);
    const where = live.length > 1 ? `${live.length} checkouts: ${live.map(item => checkoutLabel(linked, item.root)).join(", ")}` : folder && `folder ${folder}`;
    for (const book of own) for (const name of book.project.foreignCheckouts ?? NONE) note([book], `A checkout named ${name} is linked to this logbook, but it has no first commit in common with it. sage does not use that link: commands in ${name} stop and offer a new link. Ask the chief in ${name}.`);
    const remoteText = remote ?? (unread ? "GitHub remote not read yet" : "no GitHub remote"), sub = merged.checkout || remote ? [remoteText, where] : [`logbook ${merged.name}`];
    Object.assign(group, {
      name: projectName(merged),
      remoteText, path: merged.checkout ?? null,
      archived: archived.length > 0 && archived.length === trusted.length, problem: problem && plainProblem(problem),
      mixed: archived.length > 0 && archived.length < trusted.length ? { archived: archived.map(logbookLabel), shown: trusted.filter(book => !book.project.archived).map(logbookLabel) } : null,
      providers: unique(group.books.flatMap(book => book.project.old ? [title(book.project.old.provider)] : book.project.shared ? (book.project.chiefs ?? []).map(chief => title(chief.provider)) : [title(standIn(book.source))])),
      sub: unique(sub).join(" · "),
      terms: unique([...names, repoPath(merged.upstream), ...all.map(project => repoPath(project.repository)), folder, ...linked.map(item => plainName(basename(item.root))), merged.name, ...all.map(project => project.key)]),
      paths: unique([...all.map(project => project.checkout), ...linked.map(item => item.root)]),
    });
  }
  const lines = new Map(groups.map(group => [group, `${group.name}\n${group.sub}`])), line = group => lines.get(group);
  const twins = groups.filter(group => group.path && groups.some(other => other !== group && line(other) === line(group)));
  for (const group of twins) {
    const others = twins.filter(other => other !== group && line(other) === line(group)), parts = group.path.split(/[\\/]/).filter(Boolean);
    const end = n => parts.slice(-n).join("/"), clone = [group, ...others].map(item => item.key).sort().indexOf(group.key) + 1;
    let n = 1; while (n < parts.length && others.some(other => other.path.split(/[\\/]/).filter(Boolean).slice(-n).join("/") === end(n))) n++;
    Object.assign(group, { sub: `clone ${clone} · ${group.remoteText}`, pathSub: `…/${end(n)} · ${group.remoteText}` });
  }
  return { groups, notes };
}

const PLAIN = { __proto__: null, EACCES: "has no read permission", EPERM: "has no read permission", ENOENT: "is missing", EISDIR: "is a folder, not a file", ELOOP: "is a link, which the board does not follow", EMFILE: "cannot open now, because too many files are open" };
function plainProblem(message) {
  const coded = /^([a-z][\w .-]*): (E[A-Z]+)$/.exec(message) ?? /^()(E[A-Z]+)$/.exec(message);
  if (!coded) return message;
  return `${coded[1] ? `its ${coded[1]} file` : "its folder"} ${PLAIN[coded[2]] ?? "cannot be read"}`;
}

const NO_SLOT_NOTES = ["codex"];
const sha256 = text => createHash("sha256").update(text).digest("hex");

function slotOf(slot) {
  const mark = prefix => slot.marks.find(name => name.startsWith(prefix))?.slice(prefix.length);
  const hex = value => /^[0-9a-f]{64}$/.test(value ?? "") ? value : null;
  const helper = /^([0-9a-f]{64})\.(R[1-9]\d*)$/.exec(mark("helper-") ?? "");
  return { name: slot.name, at: slot.at, ok: slot.marks.includes("ok"), project: /^[a-z0-9][a-z0-9-]*$/.test(mark("project-") ?? "") ? mark("project-") : null,
    role: /^sage_[a-z-]+$/.test(mark("role-") ?? "") ? mark("role-").slice(5) : null, run: /^R[1-9]\d*$/.test(mark("run-") ?? "") ? mark("run-") : null,
    bound: hex(mark("bound-")), parent: hex(mark("parent-")), logbook: hex(mark("logbook-")), lead: helper?.[1] ?? null };
}

function agentsOf(sources, groups, groupOf, cards, at, stoppedChiefs, flags, booted) {
  const rows = [], problems = [];
  const bare = name => name.replace(/-[0-9a-f]{6}$/, "");
  const groupNamed = name => groups.find(group => group.books.some(book => bare(book.project.name) === name));
  const hooked = sources.map(source => {
    const hooks = source.hooks ?? { present: false, slots: [], helpers: [], problem: null };
    return { source, hooks, writer: String(hookProvider(source) ?? standIn(source)).toLowerCase(), slots: hooks.slots.map(slotOf), known: hooks.present && !hooks.problem };
  });
  const runs = sources.flatMap(source => source.projects.filter(book => !book.old).flatMap(book => runningIn(book.tables.runs ?? NONE).filter(run => /^R[1-9]\d*$/.test(run.id)).map(run => ({ source, book, run }))));
  const leadKey = item => sha256(`${item.book.logbook}:${item.run.id}`);
  const providerOf = item => runRecords(item.book.observations?.records ?? NONE).get(item.run.id)?.data.provider ?? (item.book.shared ? (item.book.chiefs ?? NONE).find(chief => chief.id === item.run.chief)?.provider : null) ?? standInOf(item.source, item.book);
  const notesOf = (item, prov) => item.source.shared ? hooked.find(entry => !entry.source.shared && entry.writer === prov) : hooked.find(entry => entry.source === item.source);
  const taken = new Set();
  const row = (source, item, extra) => {
    const group = item ? groupOf.get(item.book.key) : groupNamed(extra.slot?.project);
    const card = item ? cards.get(`${item.book.key}/${item.run.task}`) : null;
    rows.push({ key: `${source.id}/${item ? `${item.book.name}/${item.run.id}` : extra.slot.name}`, source: source.id, logbook: item?.book.key ?? null, runId: item?.run.id ?? extra.slot?.run ?? null, run: item?.run ?? null,
      group: group?.key ?? `slot:${extra.slot?.project ?? "other"}`, groupName: group?.name ?? extra.slot?.project ?? "other",
      provider: String(item ? providerOf(item) : source.provider ?? standIn(source)), role: item?.run.role ?? extra.slot?.role ?? "agent", model: item?.run.model || null,
      task: card ? { key: card.key, id: card.id, title: card.title, kind: card.kind, priority: card.priority } : item ? { key: null, id: item.run.task, title: "", kind: "", priority: "" } : null,
      lead: null, children: [], ...extra });
  };
  for (const { source, hooks, slots } of hooked) {
    if (hooks.problem) problems.push({ source: source.id, message: plainProblem(hooks.problem) });
    for (const slot of slots.filter(slot => slot.ok)) {
      const match = slot.run ? runs.filter(item => (item.source === source || item.source.shared) && item.run.id === slot.run && bare(item.book.name) === slot.project && (!slot.logbook || item.book.logbook === slot.logbook)) : [];
      const own = match.filter(item => item.source === source), found = own.length ? own : match;
      const item = found.length === 1 ? found[0] : null;
      if (item) taken.add(item);
      row(source, item, { slot, activity: slot.at, leadKey: item && slot.role === "lead" ? leadKey(item) : null, helperOf: slot.lead });
    }
  }
  for (const item of runs.filter(item => !taken.has(item))) {
    const prov = String(providerOf(item)).toLowerCase(), entry = notesOf(item, prov);
    const note = (entry?.hooks.helpers ?? NONE).filter(note => note.run === item.run.id && runs.some(lead => lead.book === item.book && lead.run.role === "lead" && leadKey(lead) === note.lead));
    const stopped = note.find(note => note.stopped);
    const how = NO_SLOT_NOTES.includes(prov) ? "logbook" : !entry?.known ? "unknown" : stopped ? "stopped" : "noslot";
    row(entry?.source ?? item.source, item, { slot: null, activity: null, how, stoppedAt: stopped?.at ?? null, leadKey: item.run.role === "lead" ? leadKey(item) : null, helperOf: note[0]?.lead ?? null });
  }
  for (const child of rows) {
    const lead = rows.find(other => other !== child && other.source === child.source && (child.slot?.parent && other.slot?.bound === child.slot.parent || child.helperOf && other.leadKey === child.helperOf));
    if (lead) { child.lead = lead.runId ?? lead.key; lead.children.push(child); }
  }
  const usual = new Map();
  const usualOf = (group, role) => {
    const key = `${group}\n${role}`;
    if (usual.has(key)) return usual.get(key);
    const lists = (groups.find(item => item.key === group)?.books ?? []).map(book => durationsOf(book.project.tables.runs ?? NONE).get(role)).filter(Boolean);
    usual.set(key, lists.length === 1 ? topOf(lists[0]) : usualTop(lists.flat()));
    return usual.get(key);
  };
  let next = Infinity;
  const soon = ms => { if (ms !== null && ms > at) next = Math.min(next, ms); };
  const rowed = new Set();
  for (const agent of rows) {
    const started = time(agent.run?.started), helpers = agent.children.filter(child => child.slot), run = agent.run && cards.get(agent.task?.key)?.runs.find(item => item.id === agent.runId), clock = run?.clock;
    agent.running = started === null ? null : Math.max(0, at - started);
    const facts = { at, provider: agent.provider, role: agent.role, chiefStopped: agent.run?.chief && stoppedChiefs.has(`${agent.logbook}/${agent.run.chief}`) ? agent.run.chief : null,
      ended: agent.how === "stopped", endedAt: agent.stoppedAt, noSlot: agent.how === "noslot", stale: !!clock?.stale, since: clock?.since ?? null,
      noteAt: agent.activity, startedAt: started, usual: agent.run ? usualOf(agent.group, agent.run.role) : null, waits: !!agent.slot && helpers.length > 0 };
    agent.state = facts.waits ? "wait" : "work";
    agent.flag = agentFlag(facts);
    if (run) { flags.set(run, agent.flag); rowed.add(run); }
    agent.why = agent.flag?.why ?? (facts.waits ? `${helpers.filter(child => at - child.activity < AGENT_QUIET_MS).length} of ${agent.children.length} helper${agent.children.length === 1 ? "" : "s"} working` : "");
    if (!agent.flag) soon(agentFlagAt(facts));
  }
  for (const card of cards.values()) for (const run of card.runs) if (run.status === "running" && !rowed.has(run)) flags.set(run, agentFlag({ at, provider: run.provider ?? card.providerStandIn, role: run.role, stale: run.clock.stale, since: run.clock.since }));
  const order = agent => flagRank(agent.flag) * 2 + (agent.state === "wait" ? 0 : 1);
  const sort = list => list.sort((a, b) => order(a) - order(b) || (b.running ?? 0) - (a.running ?? 0));
  for (const agent of rows) sort(agent.children);
  const byGroup = new Map(), limits = limitsOf(sources, groups, booted);
  for (const agent of rows) byGroup.set(agent.group, [...(byGroup.get(agent.group) ?? []), agent]);
  const projects = [...byGroup.entries()].map(([key, list]) => {
    const name = list[0].groupName, group = groups.find(item => item.key === key);
    return { key, name, sub: group?.sub ?? "", pathSub: group?.pathSub ?? null, agents: sort(list.filter(agent => !agent.lead)), count: list.length, look: list.filter(agent => needsLook(agent.flag)).length, worst: Math.min(...list.map(order)) };
  }).sort((a, b) => a.worst - b.worst || b.count - a.count || a.name.localeCompare(b.name));
  const providers = [...new Set(rows.map(agent => title(agent.provider.toLowerCase())))].map(name => ({ name, count: rows.filter(agent => title(agent.provider.toLowerCase()) === name).length }));
  return { count: rows.length, limits, queues: limits.filter(queue => queue.running || queue.queued.length), look: rows.filter(agent => needsLook(agent.flag)).length, providers, projects,
    problems, unmatched: rows.filter(agent => agent.how === "noslot").map(agent => ({ run: agent.runId, project: agent.groupName })), next: Number.isFinite(next) ? next : null };
}

const topOf = memo(usualTop);
const durationsOf = memo(runs => {
  const byRole = new Map();
  for (const run of runs) if (run.status === "done" && time(run.started) !== null && time(run.ended) !== null) (byRole.get(run.role) ?? byRole.set(run.role, []).get(run.role)).push(time(run.ended) - time(run.started));
  return byRole;
});

function limitsOf(sources, groups, booted) {
  const books = groups.flatMap(group => group.books.filter(({ project }) => !project.old).map(({ project }) => ({ project, group: group.key, held: (project.tables.runs ?? NONE).filter(run => mayRun(run, booted)).map(run => run.id) })));
  const live = books.reduce((n, { project, held }) => n + (project.archived ? 0 : held.length), 0), limit = maxAgents(sources.find(source => source.shared)?.config);
  return books.map(({ group, project, held }) => {
    const runs = project.tables.runs ?? NONE, mac = live + (project.archived ? held.length : 0);
    const chiefOf = run => (project.chiefs ?? NONE).find(chief => chief.id === run.chief);
    const queued = queueOf(runs).map((run, i) => ({ run: run.id, task: run.task, role: run.role, chief: run.chief || null, chiefProvider: chiefOf(run)?.provider ?? null, place: i + 1, since: run.started || null }));
    return { key: project.key, group, shared: !!project.shared, held, running: held.length, mac, limit, queued, text: `${mac} of ${limit} agents on this Mac${queued.length ? ` · ${queued.length} queued` : ""}` };
  });
}

function milestoneOrder(milestone, own) {
  const byId = new Map(own.map(task => [task.id, task])), depth = new Map(), open = new Set();
  const pilot = byId.has(milestone.pilot);
  const upsOf = task => task.id === milestone.pilot ? [] : waitsOf(task).ids.filter(id => byId.has(id));
  for (const start of own) {
    if (depth.has(start.id)) continue;
    const stack = [[start, upsOf(start), 0]];
    open.add(start.id);
    while (stack.length) {
      const top = stack.at(-1), [task, ups] = top;
      const next = ups[top[2]++];
      if (next !== undefined) {
        if (!depth.has(next) && !open.has(next)) { open.add(next); stack.push([byId.get(next), upsOf(byId.get(next)), 0]); }
        continue;
      }
      const values = [...ups.map(id => depth.get(id) ?? 0), ...(pilot && task.id !== milestone.pilot ? [0] : [])];
      depth.set(task.id, values.length ? 1 + Math.max(...values) : 0);
      open.delete(task.id);
      stack.pop();
    }
  }
  const number = id => Number(id.slice(1));
  return own.map(task => [task, depth.get(task.id)]).sort((a, b) => a[1] - b[1] || number(a[0].id) - number(b[0].id));
}

function milestonesOf(source, project, group, graph, cards) {
  const gates = new Map((project.tables.gates ?? []).map(gate => [gate.id, gate]));
  const questions = new Map();
  for (const gate of gates.values()) { const id = proposalOf(gate, graph.renamed); if (id) questions.set(id, [...questions.get(id) ?? [], gate.question]); }
  const was = new Map([...graph.renamed].map(([old, id]) => [id, old]));
  return [...graph.milestones.values()].map(milestone => {
    const own = graph.byMilestone.get(milestone.id) ?? [], progress = progressOf(own), pilotState = graph.byId.get(milestone.pilot)?.state;
    const state = shownMilestoneState(milestone, graph);
    const layered = milestoneOrder(milestone, own), ordered = layered.map(([task]) => task), card = task => cards.get(`${project.key}/${task.id}`);
    const open = ordered.filter(task => !ENDED.includes(task.state)).map(card).filter(Boolean);
    const moving = open.filter(item => item.waits.every(wait => wait.met)), waiting = open.filter(item => item.waitLine);
    const first = state === "active" ? moving[0] : null;
    const unread = { stuck: "tasks", lost: "gates" }[state], damaged = unread && cannotRead(project, unread);
    const need = damaged ? { kind: "unread", title: `${milestoneName(milestone)}: its state cannot be read`, text: `The board cannot read ${unread}.tsv. Ask the chief to repair the logbook.` }
      : state === "stuck" ? { kind: "stuck", title: `${milestoneName(milestone)} is stuck`, text: `The pilot ${milestone.pilot} ${pilotState ? "was abandoned" : "is not in the logbook"}. Choose a new pilot, or drop the milestone.` }
      : state === "lost" && !(gates.get(milestone.gate) && !gates.get(milestone.gate).answer && inNeeds(card({ id: gates.get(milestone.gate).task }))) ? { kind: "lost", title: lostWhy(milestone), text: title(LOST_FIX(milestone.id)) }
      : null;
    return { key: `${project.key}/${milestone.id}`, id: milestone.id, name: milestone.name, goal: milestone.goal, pilot: milestone.pilot, pilotState: pilotState ?? null, gate: milestone.gate, gateFound: milestone.gateFound, questions: questions.get(milestone.id) ?? [], ...(milestone.named !== undefined && { named: milestone.named }), ...(was.has(milestone.id) && { was: was.get(milestone.id) }), open: open.length,
      source: source.id, sourceLabel: project.old ? `Old ${title(project.old.provider)}` : source.label, project: project.key, group: group.key, projectName: group.name, archived: group.archived,
      state, ...wordOf(milestoneWordOf(milestone, graph, task => card(task)?.word)), progress, progressText: progressText(progress), tasks: ordered.map(task => `${project.key}/${task.id}`),
      next: first ? { key: first.key, id: first.id, word: first.word, pilot: first.id === milestone.pilot } : null,
      waiting: waiting.filter(item => !item.waitLine.never).length, cannotStart: waiting.filter(item => item.waitLine.never).map(item => item.id),
      need: need && { ...need, key: `${project.key}/${milestone.id}`, milestone: milestone.id, source: source.id, sourceLabel: source.label, projectName: group.name, group: group.key, archived: group.archived } };
  }).filter(milestone => !project.old || ["done", "dropped"].includes(milestone.state) && !milestone.open);
}

const wordOf = ({ word, reason }) => ({ word, reason });
const cannotRead = (project, name) => !project.tables[name] || project.diagnostics.some(message => message.startsWith(`${name}: `) || name === "milestones" && message.startsWith("programs: "));
const RELEASE_TABLES = ["releases", "milestones", "tasks"];
const releasesHidden = project => !project.old && RELEASE_TABLES.some(name => cannotRead(project, name))
  && (cannotRead(project, "releases") || project.tables.releases.length > 0 || [...project.tables.milestones ?? [], ...project.tables.tasks ?? []].some(row => row.release));
function releasesOfBook(project, group, graph, byKey, release) {
  if (project.old || RELEASE_TABLES.some(name => cannotRead(project, name))) return null;
  const releases = releasesOf(project.tables.releases ?? [], graph, task => byKey.get(`${project.key}/${task.id}`)?.word);
  if (!releases.length) return null;
  const key = id => `${project.key}/${id}`, ids = new Set(), names = new Map();
  const out = releases.map(release => {
    for (const task of release.singles) names.set(task.id, release.name);
    for (const milestone of release.milestones) ids.add(milestone.id);
    return { name: release.name, goal: release.goal ?? "", ...(release.missing && { missing: true }), word: release.state, done: release.done, stopped: release.stopped, total: release.total,
      milestones: release.milestones.map(milestone => key(milestone.id)), singles: release.singles.map(task => key(task.id)) };
  });
  const singles = [...graph.byId.values()].filter(task => !task.milestone);
  for (const task of singles) if (byKey.has(key(task.id))) release.set(key(task.id), names.get(task.id) ?? null);
  return { key: project.key, group: group.key, projectName: group.name, archived: group.archived, releases: out,
    loose: { milestones: [...graph.milestones.keys()].filter(id => !ids.has(id)).map(key), singles: singles.filter(task => !names.has(task.id)).map(task => key(task.id)) } };
}

const inNeeds = card => !!card?.visible && isKnown(card.state);
function missingMilestones(source, project, group, graph) {
  const items = [];
  for (const [id, own] of graph.byMilestone) {
    const live = own.filter(task => !ENDED.includes(task.state)).map(task => task.id);
    if (graph.milestones.has(id) || !live.length) continue;
    const one = live.length === 1, names = id === "?" ? `The milestone cell of ${and(live)} ${one ? "is" : "are"} not a milestone id` : `${and(live)} ${one ? "names" : "name"} ${id}`;
    items.push({ kind: "missing", title: id === "?" ? "A milestone cell is not a milestone id" : `The milestone ${id} is not in the logbook`,
      text: `${names}, so ${one ? "it cannot" : "they cannot"} go on. Ask the chief to repair the logbook, or to take ${one ? "the task" : "each task"} out of the milestone.`,
      key: `${project.key}/${id}`, milestone: id, source: source.id, sourceLabel: source.label, projectName: group.name, group: group.key, archived: group.archived });
  }
  return items;
}
const folderProblems = source => (source.diagnostics ?? NONE).filter(message => message !== "ENOENT" && !message.startsWith("config: "));
function sourceNeeds(source) {
  const problems = folderProblems(source);
  return problems.length ? [{ kind: "source", title: `The ${title(source.label)} logbooks cannot be read`, text: `${problems.map(message => title(plainProblem(message))).join(". ")}. The board shows no ${title(source.label)} logbook. Check that the board can read the folder.`,
    key: `${source.id}/source`, source: source.id, sourceLabel: source.label, projectName: "every project", group: null, archived: false }] : [];
}

const TABLE_NAMES = Object.keys(TABLE_FACTS);
const TABLE_FILE = new RegExp(`^(${[...TABLE_NAMES, "releases", "programs"].join("|")}): (.*)$`);
const unreadable = project => project.diagnostics.filter(message => !/^(milestones|programs|releases|observations|checkout|bindings|chiefs|sources|artifact [^:]*): /.test(message));
function reasonOf(message) {
  const [, name, rest] = TABLE_FILE.exec(message) ?? [];
  if (!name) return title(plainProblem(message));
  return /^E[A-Z]+$/.test(rest) ? `${name}.tsv ${PLAIN[rest] ?? "cannot be read"}` : /^line \d/.test(rest) ? `${name}.tsv ${rest}` : `${name}.tsv: ${rest}`;
}
function logbookNeeds(source, project, group) {
  const item = (kind, needTitle, text, hidesReleases = false) => ({ kind, title: needTitle, text, key: `${project.key}/${kind}`, source: source.id, sourceLabel: source.label, projectName: group.name, group: group.key, archived: group.archived, ...(hidesReleases && { hidesReleases }) });
  const milestones = project.diagnostics.filter(message => /^(milestones|programs): /.test(message)), lost = unreadable(project);
  const releases = project.old ? null : project.diagnostics.find(message => message.startsWith("releases: "));
  const others = group.books.filter(book => book.project !== project && !cannotRead(book.project, "tasks")).map(book => title(book.source.label));
  const tables = lost.map(message => TABLE_FILE.exec(message)?.[1]).filter(Boolean);
  const noTasks = cannotRead(project, "tasks"), why = [...lost, ...(noTasks ? milestones : [])], hides = releasesHidden(project);
  const shows = noTasks ? others.length ? `The board shows only the ${others.join(" and ")} logbook of ${group.name}.` : `The board shows no task of ${group.name}.`
    : `The board shows its tasks without the rows of ${tables.map(name => `${name}.tsv`).join(", ")}.`;
  const codes = new Set(why.map(message => TABLE_FILE.exec(message)?.[2]));
  const folder = TABLE_NAMES.every(name => why.some(message => message.startsWith(`${name}: `))) && codes.size === 1 && /^E[A-Z]+$/.test([...codes][0]) ? `Its folder ${PLAIN[[...codes][0]] ?? "cannot be read"}` : null;
  const moves = project.old ? [] : (project.tables.gates ?? []).filter(gate => !gate.answer && !gate.task && /^move · plan [0-9a-f]{8}$/.test(String(gate.question ?? "").split(LINE)[0]));
  const ids = new Set((project.tables.tasks ?? NONE).map(task => task.id)), orphan = row => !project.old && !noTasks && row.task && !ids.has(row.task);
  const orphans = [
    ...(project.tables.gates ?? NONE).filter(gate => orphan(gate) && !gate.answer && !boardAnswer(gate)).map(gate => ({ ...item("orphan", `The question ${gate.id} is on ${gate.task}, which is not in the logbook`,
      `${title(String(gate.question ?? "").split(LINE)[0]).replace(/[^.?!]$/, "$&.")} The board cannot show it with its task. Answer it in the chief's chat, and ask the chief to repair the logbook.`), key: `${project.key}/${gate.id}` })),
    ...(project.tables.runs ?? NONE).filter(run => orphan(run) && run.status === "running").map(run => ({ ...item("orphan", `The agent run ${run.id} works on ${run.task}, which is not in the logbook`,
      "The board cannot show the run with its task, so it counts no agent for it. Ask the chief to repair the logbook."), key: `${project.key}/${run.id}` })),
  ];
  return [
    ...orphans,
    ...moves.map(gate => ({ ...item("move", String(gate.question).split(LINE)[1] ?? "Move the project into one shared logbook?", ""), key: `${project.key}/${gate.id}` })),
    ...(milestones.length && !noTasks ? [item("milestones", "The milestones table cannot be read", `${milestones.map(reasonOf).join(". ")}. The board shows the tasks without their milestones. Ask the chief to repair the logbook.`, hides)] : []),
    ...(releases && !noTasks ? [item("releases", "The releases table cannot be read", `${reasonOf(releases)}. The board shows the tasks without their releases. Ask the chief to repair the logbook.`, hides)] : []),
    ...(lost.length ? [item("logbook", `The ${title(source.label)} logbook cannot be read`, `${folder ?? why.map(reasonOf).join(". ")}. ${shows} Ask the chief to repair the logbook.`, hides && why.some(message => /^(tasks|programs|milestones): /.test(message)))] : []),
    ...(project.overLimit ? [item("limit", `The ${bookName(source, project)} logbook of ${group.name} is too large to read`, `The logbook ${overLimitText(project)} The other projects stay current.`, hides)] : []),
  ];
}
const bookName = (source, project) => project.old ? `old ${title(project.old.provider)}` : title(source.label);
const mib = bytes => `${Math.ceil(bytes / 1048576 * 10) / 10} MiB`;
function overLimitText(project) {
  const files = project.overLimit.filter(file => file.size > READ_LIMIT.file), left = TABLE_NAMES.filter(name => cannotRead(project, name));
  const over = files.length ? `holds ${and(files.map(file => `${file.name} (${mib(file.size)})`))}, over the board's read limit of ${mib(READ_LIMIT.file)} for one file` : `is larger than the board's read limit of ${mib(READ_LIMIT.logbook)} for one logbook`;
  return `${over}, so the board ${left.length ? `does not show ${and(left.map(name => TABLE_FACTS[name]))}` : "shows only the part that fits"}. Ask the chief to open a task that raises the limit.`;
}
const withoutMilestones = project => !cannotRead(project, "milestones") || !project.tables.tasks ? project : { ...project, tables: { ...project.tables, milestones: undefined, tasks: project.tables.tasks.map(task => ({ ...task, milestone: "" })) } };

function changingOf(sources, groupOf) {
  const seen = new Map();
  for (const source of sources) for (const project of source.projects) if (project.changing) {
    const name = groupOf.get(project.key)?.name ?? project.name, item = seen.get(name) ?? { project: name, at: project.changing.at };
    const dropped = [...(item.dropped ?? []), ...(project.changing.dropped ?? [])];
    seen.set(name, { ...item, ...(dropped.length && { dropped }) });
  }
  return [...seen.values()];
}

export const cardCache = () => ({ entries: new Map(), contexts: new Map(), built: 0 });
const recent = memo(task => task.lastActivity ? Date.parse(task.lastActivity) : 0);
const byShown = (a, b) => (b.reasons.length > 0) - (a.reasons.length > 0) || rank(a) - rank(b) || recent(b) - recent(a);
export function buildBoardModel(input, { now = new Date().toISOString(), landing = null, cards = null, booted } = {}) {
  const at = time(now);
  if (at === null) throw new TypeError("board time must be an ISO date");
  scope = cards ?? {};
  const sources = input.map(source => ({ ...source, projects: source.projects.map(withoutMilestones) }));
  const chiefsIn = new Map(sources.flatMap(source => source.projects.filter(project => project.shared && !project.old).map(project => [project.key, chiefsOf(project, at)])));
  const { groups, groupOf, notes, entries, tasks: before, byKey, milestones, releases, milestoneNeeds, liveNeeds } = cardsOf(sources, at, landing, cards, chiefsIn);
  const LISTS = ["needs", "active", "quiet", "older", "archived"];
  const shownBefore = before.filter(inNeeds);
  const projects = groups.map(group => {
    const own = before.filter(task => task.group === group.key), live = shownBefore.filter(task => task.group === group.key);
    const last = Math.max(0, ...own.map(recent), ...group.books.map(book => bookLast(book.project.tables.decisions ?? NONE, book.project.tables.gates ?? NONE))), extra = milestoneNeeds.filter(need => need.group === group.key), needsOwner = live.filter(task => rowState(task) === "needs").length + extra.length;
    const chiefs = group.books.flatMap(({ project }) => chiefsIn.get(project.key) ?? NONE);
    return { key: group.key, name: group.name, sub: group.sub, pathSub: group.pathSub ?? null, path: group.path, terms: group.terms, paths: group.paths, books: group.books.map(book => book.project.key), providers: group.providers, chiefs, archived: group.archived, mixed: group.mixed, problem: group.problem, unread: group.books.map(book => ({ logbook: bookName(book.source, book.project), tables: TABLE_NAMES.filter(name => cannotRead(book.project, name)), ...(book.project.overLimit && { overLimit: `its ${bookName(book.source, book.project)} logbook ${overLimitText(book.project)}` }) })).filter(book => book.tables.length || book.overLimit), tasks: own.length, needsOwner, problems: extra.filter(need => PROBLEM_NEEDS.includes(need.kind)).length, agents: live.reduce((n, task) => n + task.agents.filter(agent => !agent.stale).length, 0), lastActivity: last ? new Date(last).toISOString() : null,
      list: listOf(group.archived, needsOwner, last, at), ...archiveFacts(group.books.filter(book => !book.project.old)) };
  }).sort((a, b) => LISTS.indexOf(a.list) - LISTS.indexOf(b.list) || (a.list === "needs" ? b.needsOwner - a.needsOwner : 0) || (Date.parse(b.lastActivity ?? 0) || 0) - (Date.parse(a.lastActivity ?? 0) || 0) || a.name.localeCompare(b.name));
  const archived = projects.filter(project => project.archived).map(project => ({ key: project.key, name: project.name, tasks: project.tasks, needsOwner: project.needsOwner }));
  const flags = new Map();
  const agents = agentsOf(sources, groups, groupOf, byKey, at, new Set(projects.flatMap(project => project.chiefs.filter(chief => chief.stopped).map(chief => chief.key))), flags, booted);
  const tasks = entries.map(entry => finished(entry, flags)), shown = tasks.filter(task => inNeeds(task) && !task.archived).sort(byShown);
  const needsOwner = shown.filter(task => rowState(task) === "needs");
  const moved = sources.flatMap(source => source.projects.filter(project => project.movedAt && at - Date.parse(project.movedAt) >= 0 && at - Date.parse(project.movedAt) <= 7 * 86400000 && !groupOf.get(project.key)?.archived)
    .map(project => ({ project: groupOf.get(project.key)?.name ?? project.name, folder: project.name, at: project.movedAt, tasks: tasks.filter(task => task.project === project.key && task.was && !DONE.includes(task.state)).length, finished: tasks.filter(task => task.project === project.key && task.was && DONE.includes(task.state)).length })));
  return { at: new Date(at).toISOString(), tasks, milestones, releases, milestoneNeeds: liveNeeds, projects, notes, agents, moved, shown, needsOwner, archived, counts: { tasks: shown.length, needsOwner: needsOwner.length + liveNeeds.length, recordedAgents: shown.reduce((n, task) => n + task.agents.filter(agent => !agent.stale).length, 0), inferredWork: shown.filter(task => task.inferredWork).length }, sources: sources.map(source => ({ id: source.id, label: source.label, standIn: standIn(source), diagnostics: source.diagnostics, ...(source.shared && { shared: true }) })), changing: changingOf(sources, groupOf), diagnostics: sources.flatMap(source => [...source.diagnostics.map(message => ({ source: source.id, message: plainProblem(message) })), ...source.projects.flatMap(project => project.diagnostics.map(message => ({ source: source.id, project: project.key, message: plainProblem(message) })))]), warnings: sources.flatMap(source => source.projects.flatMap(project => (project.warnings ?? []).map(message => ({ source: source.id, project: project.key, message: plainProblem(message) })))) };
}

function chiefsOf(project, now) {
  const { tasks = NONE, gates = NONE } = project.tables, open = new Map(taskRows(tasks).filter(task => !ENDED.includes(task.state)).map(task => [task.id, task]));
  const waits = gates.filter(gate => { const task = open.get(gate.task); return task && (openGate(gate, task) || boardAnswer(gate)); }).map(gate => ownerOf(gate, open.get(gate.task)));
  return boardChiefs({ rows: project.chiefs ?? NONE, live: project.chiefLive, names: project.chiefNames, runs: runningIn(project.tables.runs ?? NONE), waits, owners: [...open.values()].map(task => task.chief), now }).map(chief => ({ key: `${project.key}/${chief.id}`, ...chief }));
}
const NO_BOSS = { state: null, autopilot: null, beats: false, silent: false };
function bossOf(project, task, chiefs) {
  if (!chiefs || !project.chiefs) return NO_BOSS;
  if (task.chief) { const own = chiefs.find(chief => chief.id === task.chief); return own ? { state: own.session, autopilot: own.lastAutopilot, beats: own.beats, silent: own.silent } : NO_BOSS; }
  const of = state => chiefs.some(chief => chief.session === state);
  return { ...NO_BOSS, state: of("live") ? "live" : chiefs.every(chief => chief.stopped) ? "none" : of("quiet") ? "quiet" : null };
}

const plainObject = value => Object.getPrototypeOf(value) === Object.prototype;
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!plainObject(a) || !plainObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}
const contextOf = (source, project, group) => JSON.stringify([source.id, source.label, source.provider, source.config, project.key, project.shared, project.old, project.checkout, project.repository, project.chiefs, project.goneCheckouts, project.uncheckedCheckouts, project.checkouts, project.diagnostics, group.key, group.name, group.archived]);
const TASK_TABLES = ["runs", "ledger", "decisions", "gates", "findings"];
function inputsOf(project, task, graph, waits, context, moved, boss) {
  const records = byTask(project.observations?.records ?? NONE).get(task.id) ?? NONE, moves = movesOf(project.tables.decisions ?? NONE), from = moves.from.get(task.id) ?? NONE;
  const milestone = task.milestone ? graph.milestones.get(task.milestone) : null, open = rows(project, "gates", task).filter(gate => !gate.answer);
  return [context, task, boss, ...TASK_TABLES.map(name => rows(project, name, task)), records,
    placesOf(project.tables.runs ?? NONE).get(task.id) ?? NONE, moves.to.get(task.id) ?? NONE, from, from.length ? from.map(({ move }) => rows(project, "findings", { id: move.to }).find(row => row.key === move.key)) : NONE,
    waits, moved, milestone?.name, milestone?.pilot, open.length ? open.map(gate => [gateGraph(gate, graph), project.dues?.[gate.id]]) : NONE];
}
function withValues(entry, values) {
  if (!(entry.mid && entry.midOf === entry.base && Object.keys(values).every(key => same(entry.mid[key], values[key])))) [entry.mid, entry.midOf] = [{ ...entry.base, ...values }, entry.base];
  return entry.mid;
}
function finished(entry, flags) {
  const { mid, final } = entry, flag = run => flags.has(run) ? flags.get(run) : run.flag;
  if (final && entry.finalOf === mid && mid.runs.every((run, i) => same(flag(run), final.runs[i].flag))) return final;
  const runs = mid.runs.map(run => same(flag(run), run.flag) ? run : { ...run, flag: flag(run) });
  entry.finalOf = mid;
  const task = { ...mid, runs, act: actOf(mid, runs) };
  return entry.final = { ...task, loop: stepLine(task, runs) };
}

function cardsOf(sources, at, landing, cache, chiefsIn) {
  const { groups, notes: joined } = projectGroups(sources);
  const groupOf = new Map(groups.flatMap(group => group.books.map(book => [book.project.key, group])));
  const notes = [...joined, ...sources.flatMap(source => [...(source.notes ?? NONE).map(message => ({ source: source.id, project: title(source.label), message })),
    ...source.projects.flatMap(project => (project.notes ?? NONE).map(message => ({ source: source.id, project: groupOf.get(project.key)?.name ?? project.name, message })))])];
  const graphs = new Map(sources.flatMap(source => source.projects.map(project => [project.key, graphOf(project)])));
  const kept = cache?.entries, contexts = new Map(), entries = [], names = [];
  const movedOut = new Map(sources.flatMap(source => source.projects.filter(project => project.shared).flatMap(project => movedFroms(project.tables.tasks ?? NONE).map(([from, id]) => [`${groupOf.get(project.key)?.key} ${from}`, `${project.key}/${id}`]))));
  let built = 0;
  for (const source of sources) for (const project of source.projects) {
    const group = groupOf.get(project.key), graph = graphs.get(project.key), named = namesOf(project.tables.tasks ?? NONE);
    const checks = new Map();
    const forPr = landing && ((sourceId, head, pr, project) => {
      const key = `${pr}/${head}`;
      if (!checks.has(key)) checks.set(key, landing(sourceId, head, pr, project));
      return checks.get(key);
    });
    let context = kept && contextOf(source, project, group);
    if (kept) contexts.set(project.key, context = cache.contexts.get(project.key) === context ? cache.contexts.get(project.key) : context);
    for (const task of taskRows(project.tables.tasks ?? NONE)) {
      const waits = cardWaits(task, graph), moved = project.old ? movedOut.get(`${group?.key} ${project.old.provider} ${task.id}`) : undefined;
      const boss = bossOf(project, task, chiefsIn.get(project.key)), inputs = kept && inputsOf(project, task, graph, waits, context, moved, boss), old = kept?.get(`${project.key}/${task.id}`);
      let entry = old && old.at <= at && at < old.until && same(old.inputs, inputs) ? Object.assign(old, { inputs }) : null;
      if (!entry) {
        built++;
        const made = card(source, project, group, task, at, graph, forPr, waits, moved, boss);
        entry = old && same(old.base, made.base) ? { ...old, inputs, at, until: made.until } : { ...made, inputs, at };
      }
      entries.push(entry); names.push(named.get(task.id));
    }
  }
  if (cache) Object.assign(cache, { entries: new Map(entries.map(entry => [entry.base.key, entry])), contexts, built });
  const bases = entries.map(entry => entry.base), baseOf = new Map(bases.map(task => [task.key, task]));
  const conflicts = conflictsOf(bases), designs = approvedDesigns(sources, baseOf), release = new Map();
  const releases = sources.flatMap(source => source.projects.map(project => releasesOfBook(project, groupOf.get(project.key), graphs.get(project.key), baseOf, release)).filter(Boolean));
  const tasks = entries.map((entry, i) => { const task = entry.base; return withValues(entry, { name: names[i].name, named: names[i].given, ...namedWaits(task, baseOf), mayConflict: conflicts.get(task.key) ?? task.mayConflict, design: designs.get(task.key), release: release.get(task.key) }); });
  const byKey = new Map(tasks.map(task => [task.key, task]));
  const milestones = sources.flatMap(source => source.projects.flatMap(project => milestonesOf(source, project, groupOf.get(project.key), graphs.get(project.key), byKey)));
  const milestoneNeeds = [...milestones.filter(milestone => milestone.need).map(milestone => milestone.need),
    ...sources.flatMap(source => source.projects.flatMap(project => missingMilestones(source, project, groupOf.get(project.key), graphs.get(project.key)))),
    ...sources.flatMap(source => [...sourceNeeds(source), ...source.projects.flatMap(project => logbookNeeds(source, project, groupOf.get(project.key)))])], liveNeeds = milestoneNeeds.filter(need => !need.archived);
  return { groups, groupOf, notes, entries, tasks, byKey, milestones, releases, milestoneNeeds, liveNeeds };
}

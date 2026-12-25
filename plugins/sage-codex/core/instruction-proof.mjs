import { createHash } from "node:crypto";
import { fieldsOf } from "./report-reader.mjs";
import { BACKS, REPORT_FIELDS } from "./report.mjs";

export const reportDigest = text => createHash("sha256").update(text).digest("hex");
const CASE_FORM = "one command: cd <absolute path of the checkout of the head> && node --test --test-reporter=tap <suite path from that checkout's root> " +
  "(or the command of a tests row of .sage/instruction-inputs.json in place of node --test ...). The checkout is a worktree of the project, not a clone: " +
  "git -C <project checkout> worktree add --detach <new folder> <head>";

function passedNames(output) {
  if (typeof output !== "string" || !/^TAP version (?:13|14)\r?$/m.test(output) || /^\s*(?:Bail out!|not ok\b)/m.test(output)) return [];
  const lines = output.split(/\r?\n/), plan = lines.filter(line => /^1\.\.\d+$/.test(line));
  const path = [], children = [], names = [];
  let top = 0;
  for (const line of lines) {
    const subtest = /^((?: {4})*)# Subtest: (.*)$/.exec(line);
    if (subtest) {
      path.length = subtest[1].length / 4;
      path.push(subtest[2].trim());
      continue;
    }
    const result = /^((?: {4})*)ok \d+ - (.*)$/.exec(line);
    if (!result) continue;
    const depth = result[1].length / 4, leaf = !children[depth + 1], parts = [...path.slice(0, depth), result[2].trim()];
    children[depth + 1] = 0;
    children[depth] = (children[depth] ?? 0) + 1;
    if (!depth) top++;
    if (leaf && parts.length === depth + 1 && !parts.includes(undefined) && !/(?:^|[^\\])#/.test(parts[depth]))
      names.push(parts.map(part => part.replace(/\\([\\#])/g, "$1")).join(" > "));
  }
  return plan.length === 1 && Number(plan[0].slice(3)) === top ? names : [];
}

export const passedCases = (output, suite) => passedNames(output).map(name => reportDigest(JSON.stringify([suite, name])));
const id = value => typeof value === "string" && /^R[1-9]\d*$/.test(value);
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const named = value => typeof value === "string" && value.trim().length > 0 && value.length <= 4096;
const writers = new Set(["implementer", "designer", "arena-judge"]);
const need = (ok, message) => { if (!ok) throw Error(message); };

function evidenceLines(report) {
  const evidence = fieldsOf(report.text, REPORT_FIELDS).filter(field => field.name === "EVIDENCE")
    .flatMap(field => [field.rest, ...field.lines]).map(line => line.trim()).filter(line => line.startsWith("Instruction {"));
  return evidence.map(line => {
    try { return JSON.parse(line.slice(12)); }
    catch (error) { throw Error("the EVIDENCE line " + JSON.stringify(line.length > 200 ? line.slice(0, 200) + "…" : line) + " of " + report.run + " is not one JSON object (" + error.message + ")"); }
  });
}

function entry(report, binding, type, context) {
  const rows = evidenceLines(report).filter(item => item && item.duty === binding.duty && item.type === type);
  need(rows.length === 1, "the retained report must give one " + type + " entry for this duty: one EVIDENCE line that starts with \"Instruction {\" " +
    "(the word, one space and one JSON object on the same line)");
  const [row] = rows, alias = { project: context.sameProject, main: context.sameMain };
  for (const key of ["project", "task", "pr", "base", "main", "head", "duty"]) need(row[key] === binding[key] || !!alias[key]?.(row[key]),
    "the report names a different " + key + ": write \"" + key + "\":" + JSON.stringify(binding[key]) + (key === "project" ? " (the logbook id) or the project's checkout path" : ""));
  return row;
}

function studyPlan(plan) {
  need(named(plan.claim) && named(plan.measure) && named(plan.controlInstruction) && named(plan.treatmentInstruction) &&
    plan.controlInstruction !== plan.treatmentInstruction && Number.isFinite(plan.minimumGain) && plan.minimumGain > 0 &&
    Array.isArray(plan.pairs) && plan.pairs.length >= 2 && plan.pairs.length <= 50, "register the claim, measure, positive minimum paired gain and at least two pairs");
  const labels = new Set();
  for (const [i, pair] of plan.pairs.entries()) {
    need(named(pair.task) && Array.isArray(pair.labels) && pair.labels.length === 2 && pair.treatment === i % 2,
      "give each pair two anonymous labels and alternate the treatment position");
    for (const label of pair.labels) {
      need(/^[a-f0-9]{16}$/.test(label) && !labels.has(label), "use distinct anonymous labels");
      labels.add(label);
    }
  }
}

function studyResult(row, prior, binding, get, checkIndependent, context) {
  const { briefOf } = context;
  need(prior, "record the study plan before the first assigned run starts");
  const registration = get(prior.run, prior.digest), plan = entry(registration, binding, "plan", context);
  studyPlan(plan);
  need(row.claim === plan.claim && row.measure === plan.measure && named(row.uncertainty) &&
    Array.isArray(row.work) && row.work.length === plan.pairs.length * 2, "provide the planned claim, measure, assignments and uncertainty");
  const judge = get(row.judge?.run, row.judge?.digest);
  const scores = blindEntry(judge, "scores");
  need(Object.hasOwn(BACKS, judge.role) && judge.actor !== registration.actor && Array.isArray(scores.scores) &&
    scores.scores.length === row.work.length && scores.measure === plan.measure && scores.blinded === true,
    "use a separate judge with anonymous scores for the planned measure");
  const audit = get(row.audit?.run, row.audit?.digest);
  need(audit.role === "qa" && audit.actor !== judge.actor && audit.actor !== registration.actor && Date.parse(audit.ended) >= Date.parse(judge.ended),
    "an independent QA run must review exposure after grading");
  const exposure = entry(audit, binding, "exposure", context);
  const judgeBrief = briefOf(judge.run) ?? "";
  need(exposure.judge === judge.run && exposure.blinded === true && exposure.isolated === true && named(exposure.observation) &&
    judge.brief === reportDigest(judgeBrief) && exposure.judgeBrief === judge.brief && judgeBrief.length > 0 &&
    ![binding.text, plan.controlInstruction, plan.treatmentInstruction].some(text => judgeBrief.includes(text)) &&
    !plan.pairs.some(pair => pair.labels.some(label => judgeBrief.includes(label))),
    "check the judge's inputs and the separation of treatment metadata");
  const people = new Set([judge.actor, registration.actor, audit.actor]);
  const outputs = new Set();
  for (const pair of plan.pairs) {
    const values = [];
    for (const label of pair.labels) {
      const assignment = row.work.find(work => work.label === label);
      const worker = get(assignment?.run, assignment?.digest);
      const registered = !prior.started.includes(worker.run) && Date.parse(worker.started) >= Math.floor(Date.parse(prior.at) / 1000) * 1000;
      need(worker.role === "implementer" && !people.has(worker.actor) && registered
        && Date.parse(judge.started) >= Date.parse(worker.ended), "register before each independent assignment, then grade its output");
      people.add(worker.actor);
      const output = blindEntry(worker, "output");
      need(output.label === label && output.taskCase === pair.task && named(output.artifact), "match the assigned task and anonymous artifact");
      const hash = reportDigest(output.artifact);
      need(!outputs.has(hash), "each scored artifact must identify one assignment");
      outputs.add(hash);
      const score = scores.scores.find(score => score.artifact === hash);
      need(Number.isFinite(score?.value) && Object.keys(score).sort().join() === "artifact,value", "each blind score must name only the artifact digest and score");
      const checked = exposure.assignments?.find(item => item.run === worker.run), brief = briefOf(worker.run) ?? "";
      const treatment = label === pair.labels[pair.treatment];
      const [own, other] = treatment ? [plan.treatmentInstruction, plan.controlInstruction] : [plan.controlInstruction, plan.treatmentInstruction];
      const rest = other.includes(own) ? brief : brief.split(own).join("\0");
      need(checked?.artifact === hash && checked.treatment === treatment && checked.clean === true &&
        brief.includes(own) && !rest.includes(other) &&
        !plan.pairs.some(pair => pair.labels.some(other => other !== label && brief.includes(other))) &&
        worker.brief === reportDigest(brief) && checked.brief === worker.brief && brief.includes(pair.task) && brief.includes(label) &&
        judgeBrief.includes(hash) && judgeBrief.includes(output.artifact),
        "audit what each assigned agent actually received");
      values.push(score.value);
    }
    need(values[pair.treatment] - values[1 - pair.treatment] >= plan.minimumGain, "the scores miss the registered minimum paired gain");
  }
  checkIndependent(judge);
}

function blindEntry(report, type) {
  const rows = evidenceLines(report).filter(r => r?.type === type);
  const keys = type === "output" ? ["type", "label", "taskCase", "artifact"] : ["type", "measure", "blinded", "scores"];
  need(rows.length === 1 && Object.keys(rows[0]).every(key => keys.includes(key)), "the anonymous report contains treatment metadata or lacks its artifact");
  return rows[0];
}

export function validateInstructionRecord(binding, reference, context, previous) {
  const { runs, retained, actorOf, verdicts } = context;
  const get = (run, hash) => {
    need(id(run) && digest(hash), "give a run and its retained report SHA-256");
    const record = runs.find(r => r.id === run), kept = record && retained(run), receipt = record && actorOf(run);
    need(record?.task === binding.task && record.status === "done" && kept?.run === run && kept.role === record.role &&
      kept.task === binding.task && kept.sha === binding.head && receipt?.sha === binding.head && digest(receipt.actor) && reportDigest(kept.text) === hash,
      "the completed assignment, actor, tested head or retained report digest does not match");
    return { ...kept, started: record.started, ended: record.ended, actor: receipt.actor, brief: receipt.brief };
  };
  const doc = get(reference.run, reference.digest);
  const independent = review => {
    need(Object.hasOwn(BACKS, review.role), "a completed independent review must classify this duty");
    const builder = !!context.builder?.(binding.task);
    const authors = runs.filter(r => r.task === binding.task && (writers.has(r.role) || (builder && r.role === "lead")) && r.status === "done" && actorOf(r.id));
    need(authors.some(r => reference.author === undefined || r.id === reference.author) &&
      authors.every(r => digest(actorOf(r.id).actor) && actorOf(r.id).actor !== review.actor),
      "the reviewer must be another agent than each implementer, designer or arena-judge run of " + binding.task + (builder ? " and than its builder, whose lead run counts once it is done" : "") + ", and --author, when given, names one of them (" +
      (authors.map(r => r.id).join(", ") || "none is done") + ")");
  };
  independent(doc);
  const kind = reference.type;
  const row = entry(doc, binding, kind, context);
  need(row.claim === binding.text, "the evidence must assess the delivered text");
  if (kind === "plan") return studyPlan(row);
  need(verdicts.some(v => v.run === doc.run && v.task === binding.task && v.sha === binding.head &&
    v.pr === binding.pr && ["review-clean", "security-clean", "ux-clean", "qa-pass", "evidence-clean"].includes(v.kind)),
    "record the completed independent review verdict for this pull request and head: a review whose verdict is findings or qa-fail backs no evidence, so give the duty to a review run that ends clean");
  if (kind === "judgment" || kind === "editorial") {
    need([row.decision, row.consequence, row.reason].every(named),
      "explain the concrete decision, its effect on the user and why a mechanical check cannot decide it");
    return;
  }
  if (kind === "efficacy") return studyResult(row, previous, binding, get, independent, context);
  need(kind === "executable", "classify the evidence as executable, judgment, editorial, plan or efficacy");
  const qa = get(row.result?.run, row.result?.digest);
  need(qa.role === "qa" && qa.actor !== doc.actor, "use the independently retained QA result for the reviewed test");
  independent(qa);
  const result = entry(qa, binding, "case", context);
  need(named(result.test) && named(result.input) && named(result.expected) && named(row.relevance) &&
    named(result.suite) && row.suite === result.suite && row.test === result.test && row.input === result.input &&
    row.expected === result.expected && result.observed === result.expected,
    "match the executed case, triggering input and observed result to the reviewed duty");
  need(actorOf(qa.run)?.cases?.includes(reportDigest(JSON.stringify([result.suite, result.test]))),
    "the named case must have executed and passed in a command whose output the QA run kept for the reviewed head; skipped, TODO or unrelated cases supply no proof. " +
    "Else the test did not run as its own command in a clean checkout of that head, or the checkout changed after the test started. " +
    "In a new QA run, run it as " + CASE_FORM + ", change nothing in that checkout, then write the QA report");
}

export const instructionBinding = (project, task, pr, exposure, duty) =>
  ({ project, task, pr, base: exposure.base, main: exposure.main, head: exposure.head, duty: duty.id, text: duty.text });

export const dutyPlace = place => place.path + ":" + place.from + (place.to > place.from ? "-" + place.to : "") +
  " (" + [place.provider, place.role, place.scope, place.selector, place.bindingSource].filter(Boolean).join(", ") + ")";
export const dutyPaths = duty => duty.places.flatMap(place => [place.path, place.bindingSource]).filter(Boolean);

export function* dutiesWithoutEvidence(exposure, records, project, pr, tasks, context) {
  const ours = records.filter(r => r.project === project && tasks.has(r.task) && r.pr === pr);
  for (const duty of exposure.duties) {
    const paths = dutyPaths(duty);
    const keeps = to => main => main === to || !!context.mainKeeps?.(main, to, paths);
    const mine = ours.filter(r => r.duty === duty.id);
    const groups = [[mine.filter(r => r.base === exposure.base && r.head === exposure.head && keeps(exposure.main)(r.main)), () => exposure, () => keeps(exposure.main)]];
    for (const head of new Set(mine.map(r => r.head)))
      if (head !== exposure.head && context.carries?.(head, exposure.head, tasks)) groups.push([mine.filter(r => r.head === head), r => r, r => keeps(r.main)]);
    let why = "use sage evidence to record the applicable passing test, independent judgment or registered comparison. " +
      "A text that claims a measured gain (in performance, speed, cost or quality) needs a registered comparison: a plan, then an efficacy result. A judgment does not clear it";
    const proved = groups.some(([matches, at, sameMain]) => {
      const plan = matches.find(r => r.type === "plan");
      if (plan) why = "complete the registered comparison with blind scores and the exposure audit";
      return matches.some(r => {
        if (r.type === "plan" || (plan && r.type !== "efficacy")) return false;
        try {
          validateInstructionRecord(instructionBinding(project, r.task, pr, at(r), duty), r, { ...context, sameMain: sameMain(r) },
            matches.find(p => p.task === r.task && p.base === r.base && p.type === "plan"));
          return true;
        } catch (error) { why = error.message; return false; }
      });
    });
    if (!proved) yield { duty, why };
  }
}

export function missingInstruction(exposure, records, project, pr, tasks, context) {
  if (exposure.error) return exposure.error;
  if (exposure.unresolved?.length) return exposure.unresolved.join("; ") + ".";
  const { value: first } = dutiesWithoutEvidence(exposure, records, project, pr, tasks, context).next();
  if (!first) return "";
  const { duty, why } = first, more = duty.places.length - 1;
  return dutyPlace(duty.places[0]) + (more ? " and " + more + " more place" + (more > 1 ? "s" : "") : "") + " " + JSON.stringify(duty.text.length > 480 ? duty.text.slice(0,480) + "…" : duty.text) + " needs instruction evidence: " + why + ". Duty " + duty.id + "; base " +
    exposure.base + "; main " + exposure.main + "; head " + exposure.head + "; project " + project + ". merge-check --sha " + exposure.head + " --pr " + pr + " --duties lists every such duty in full.";
}

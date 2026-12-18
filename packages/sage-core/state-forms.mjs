const TASK = /^T[1-9]\d*$/;
const task = (word) => TASK.test(word ?? "");
const none = (opt, ...keys) => keys.every((key) => opt[key] === undefined);
const one = (pos) => pos.length === 1;

const READ = { kind: "read" }, ANY = { kind: "any" }, NEW = { kind: "new" }, OWNER = { kind: "owner" }, MILESTONE = { kind: "milestone" };
const FREE = { kind: "free" };
const onTask = (id) => ({ kind: "task", task: id });

export const FORMS = [
  { form: "preview --json <request>", when: () => true, need: { kind: "artifact" } },
  { form: "help", when: () => true, need: READ },
  { form: "status", when: (pos) => !pos.length, need: READ },
  { form: "logbook", when: (pos) => !pos.length, need: READ },
  { form: "standing [--all] [--role <role>]", when: (pos) => !pos.length, need: READ },
  { form: "config", when: (pos) => !pos.length, need: READ, scoped: true },
  { form: "task <T>", when: (pos, opt) => one(pos) && task(pos[0]) && none(opt, "why"), need: READ, scoped: true },
  { form: "log <T>", when: (pos, opt) => one(pos) && (task(pos[0]) || pos[0] === "-") && none(opt, "why"), need: READ },
  { form: "finding show <T> <key>", when: ([sub, id, key, ...more]) => sub === "show" && task(id) && key !== undefined && !more.length, need: READ },
  { form: "pages <T>", when: (pos, opt) => one(pos) && task(pos[0]) && none(opt, "run", "text"), need: READ },
  { form: "merge-check --sha <sha>", when: (pos) => !pos.length, need: READ },
  { form: "board <T> --view task", when: (pos, opt) => one(pos) && task(pos[0]) && opt.view === "task" && none(opt, "name-hex"), need: READ, scoped: true },
  { form: "stats [--task <T>]", when: (pos) => !pos.length, need: READ },
  { form: "worktrees", when: (pos) => !pos.length, need: READ },
  { form: "storage [plan]", when: (pos) => !pos.length || (one(pos) && pos[0] === "plan"), need: READ },
  { form: "prior-art [<topic>]", when: (pos, opt) => pos.length <= 1 && none(opt, "file", "rows"), need: READ },
  { form: "sandbox [entries]", when: (pos) => !pos.length || (one(pos) && pos[0] === "entries"), need: READ },
  { form: "trial list", when: (pos) => one(pos) && pos[0] === "list", need: READ },
  { form: "scorecard", when: (pos) => !pos.length, need: READ },
  { form: "stable", when: (pos) => !pos.length, need: READ },

  { form: "run add <T>", when: ([sub]) => sub === "add", need: ([, id]) => onTask(id), lead: "run add" },
  { form: "run done <R>", when: ([sub]) => sub === "done", need: ([, id]) => ({ kind: "task", run: id }), lead: "run done" },
  { form: "run usage <R>", when: ([sub]) => sub === "usage", need: ANY },
  { form: "finding add <T>", when: ([sub]) => sub === "add", need: ([, id]) => onTask(id), lead: "finding add" },
  { form: "finding close <T> <key>", when: ([sub]) => sub === "close", need: ([, id]) => onTask(id), lead: "finding close" },
  { form: "finding triage <T> <key> <decision>", when: ([sub]) => sub === "triage", need: ([, id]) => onTask(id), lead: "finding triage" },
  { form: "finding move <T> <key>", when: ([sub]) => sub === "move", need: ([, id]) => onTask(id) },
  { form: "verdict <T>", when: () => true, need: ([id]) => onTask(id), lead: "verdict" },
  { form: "evidence <T>", when: one, need: ([id]) => onTask(id), lead: "evidence" },
  { form: "lint <T>", when: () => true, need: ([id]) => onTask(id), lead: "lint" },
  { form: "round <T>", when: () => true, need: ([id]) => onTask(id), lead: "round" },
  { form: "task <T> set <key=value>", when: ([, sub]) => sub === "set", need: ([id]) => onTask(id), lead: "task set" },
  { form: "pages <T> record <file>", when: ([, sub]) => sub === "record", need: ([id]) => ({ ...ANY, task: id }), lead: "pages" },
  { form: "task add", when: ([sub]) => sub === "add", need: NEW },
  { form: "task names", when: ([sub]) => sub === "names", need: NEW },
  { form: "task-adopt <T>", when: () => true, need: ([id]) => onTask(id) },
  { form: "init", when: () => true, need: ANY },
  { form: "logbook repair", when: ([sub]) => sub === "repair", need: OWNER },
  { form: "standing add|retire|chief", when: ([sub]) => ["add", "retire", "chief"].includes(sub), need: ANY },
  { form: "milestone <M> set release=<name>", when: ([, sub]) => sub === "set", need: ANY },
  { form: "milestone propose [<M>]", when: ([sub]) => sub === "propose", need: MILESTONE },
  { form: "release add", when: ([sub]) => sub === "add", need: ANY },
  { form: "gate add [<T>]", when: ([sub]) => sub === "add", need: ([, id]) => (id === undefined ? ANY : onTask(id)) },
  { form: "gate answer|undo|give", when: ([sub]) => ["answer", "undo", "give"].includes(sub), need: OWNER },
  { form: "gate replace <T>", when: ([sub]) => sub === "replace", need: ANY },
  { form: "log <T> <decision> --why <why>", when: () => true, need: ([id]) => (task(id) ? onTask(id) : ANY) },
  { form: "observe <T>", when: () => true, need: ([id]) => ({ ...ANY, task: id }) },
  { form: "config archived=<yes|no>", when: (pos) => one(pos) && pos[0].startsWith("archived="), need: OWNER },
  { form: "config <key=value>", when: () => true, need: ANY },
  { form: "projects rebuild", when: () => true, need: OWNER },
  { form: "move", when: () => true, need: OWNER },
  { form: "link", when: () => true, need: OWNER },
  { form: "unclaim <T>", when: () => true, need: ([id]) => onTask(id) },
  { form: "pickup", when: () => true, need: ANY },
  { form: "chief name <C> [<name>]", when: ([sub]) => sub === "name", need: OWNER },
  { form: "storage clean <token>", when: ([sub]) => sub === "clean", need: ANY },
  { form: "message <T>", when: () => true, need: FREE },
  { form: "misses", when: () => true, need: FREE },
  { form: "worktrees prune --yes", when: ([sub]) => sub === "prune", need: FREE },
  { form: "stable move --sha <sha>", when: () => true, need: ANY },
  { form: "board", when: () => true, need: FREE },
  { form: "prior-art <topic> add", when: () => true, need: FREE },
  { form: "trial start|stop <T>", when: () => true, need: ANY },
];

const HELP = ["help", "--help"];
const commandOf = (row) => row.form.split(" ")[0];
const UNLISTED = { form: "", ...ANY };

export function formOf(cmd, pos = [], opt = {}) {
  const word = HELP.includes(cmd) ? "help" : cmd === "program" ? "milestone" : cmd;
  const row = FORMS.find((r) => commandOf(r) === word && r.when(pos, opt));
  if (!row) return UNLISTED;
  const { when, need, ...rest } = row;
  return { ...rest, ...(typeof need === "function" ? need(pos) : need) };
}
export const writerClass = formOf;
export const namesNoChief = (kind) => kind === "read" || kind === "free";

export const READ_FORMS = FORMS.filter((r) => r.need === READ).map((r) => r.form);
export const READ_LIST = `${READ_FORMS.slice(0, -1).join(", ")} or ${READ_FORMS.at(-1)}`;
export const LEAD_COMMANDS = [...new Set(FORMS.flatMap((r) => (r.lead ? [r.lead] : [])))];
export const FORM_COMMANDS = [...new Set(FORMS.map(commandOf))];

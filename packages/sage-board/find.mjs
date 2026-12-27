import { setImmediate as turn } from "node:timers/promises";
import { agentWord, cap, find, pageTaskFolder, placeOf } from "../sage-core/index.mjs";
import { isListed, listNames } from "./pages.mjs";

const LOOK_AGAIN_MS = 20_000, IN_DESIGN = /^designs\/[^/]+\//;

export const findRow = task => JSON.stringify([task.key, task.project.slice(task.project.indexOf("/") + 1), task.id, [task.name, task.projectName].filter(Boolean).join(" · "),
  task.runs.filter(run => !["running", "queued"].includes(run.status)).map(run => [run.id, run.role, Date.parse(run.started) || 0])]);

function placesOf(row, { names }) {
  const [key, , , from, runs] = JSON.parse(row), place = (group, thing, name, at, more) => placeOf({ group, key: `${key}/${thing}`, name, from, at, ...more });
  const files = names.filter(({ name }) => !IN_DESIGN.test(name)), design = names.filter(({ name }) => IN_DESIGN.test(name)).map(({ at }) => at);
  return [...design.length ? [place("Files", "design", "Design", Math.max(...design))] : [], ...files.map(({ name, at }) => place("Files", name, name, at)),
    ...runs.map(([id, role, at]) => place("Earlier agents", id, `${cap(agentWord(role))}, ${id}`, at, { id: id.toLowerCase() }))];
}

export function filesAndAgents(ended) {
  let rows = [], read = null, tasks = new Map(), places = [], lookedAt = 0, reading = null;
  async function readNames() {
    const now = rows, at = Date.now(), look = at - lookedAt >= LOOK_AGAIN_MS, next = new Map();
    for (const row of now) {
      const [key, logbook, id] = JSON.parse(row), was = tasks.get(key);
      let files = was?.files;
      if (!was || look) {
        const folder = pageTaskFolder(logbook, id);
        if (files?.folder !== folder || !isListed(files)) files = { folder, ...listNames(folder) };
        await turn();
        if (ended()) return;
      }
      next.set(key, was?.row === row && was.files === files ? was : { row, files, places: placesOf(row, files) });
    }
    tasks = next; read = now;
    if (look) lookedAt = at;
    places = [...tasks.values()].flatMap(task => task.places).sort((a, b) => b.at - a.at);
  }
  return {
    hold(next) { rows = next; },
    async find(words) {
      if (read !== rows || Date.now() - lookedAt >= LOOK_AGAIN_MS) await (reading ??= readNames().finally(() => { reading = null; }));
      return find(places, words)[0].map(({ group, key, name, from }) => ({ group, key, name, from }));
    },
  };
}

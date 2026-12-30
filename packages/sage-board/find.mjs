import { setImmediate as turn } from "node:timers/promises";
import { agentWord, cap, endOf, find, matchesOf, pageTaskFolder, placeOf } from "../sage-core/index.mjs";
import { changedAt, isListed, listNames } from "./pages.mjs";
import { gotFiles, gotLine, logbookDir } from "./reader.mjs";

const LOOK_AGAIN_MS = 20_000, IN_DESIGN = /^designs\/[^/]+\//;

const folderOf = task => pageTaskFolder(task.project.slice(task.project.indexOf("/") + 1), task.id);

export function gotTexts(configured) {
  const kept = new Map();
  return task => {
    const dir = logbookDir(configured, task), folder = folderOf(task), at = gotFiles(dir, folder, task).map(file => `${file} ${changedAt(file)}`).join(), was = kept.get(task.key);
    if (was?.at === at) return was.text;
    const text = gotLine(dir, folder, task);
    if (text) kept.set(task.key, { at, text });
    return text;
  };
}

export const findRow = task => JSON.stringify({ key: task.key, project: task.project, source: task.source, old: task.old, id: task.id, state: task.state, done: task.completedAt, name: task.name, from: task.projectName, runs: task.runs.map(({ id, role, status, started }) => ({ id, role, status, started })) });

function placesOf({ key, name, from, done, runs }, { names }, got) {
  const place = (group, thing, name, at, more) => placeOf({ group, key: `${key}/${thing}`, name, at, ...more }), about = [name, from].filter(Boolean).join(" · ");
  const files = names.filter(({ name }) => !IN_DESIGN.test(name)), design = names.filter(({ name }) => IN_DESIGN.test(name)).map(({ at }) => at);
  return [...got ? [placeOf({ group: "What you got", key, name: `${name}: ${got}`, from, known: about, at: done ?? 0 })] : [],
    ...design.length ? [place("Files", "design", "Design", Math.max(...design), { from: about })] : [], ...files.map(({ name, at }) => place("Files", name, name, at, { from: about })),
    ...runs.filter(run => !["running", "queued"].includes(run.status)).map(({ id, role, started }) => place("Earlier agents", id, `${cap(agentWord(role))}, ${id}`, Date.parse(started) || 0, { from: about, id: id.toLowerCase() }))];
}

export function filesAndAgents(configured, ended) {
  const gotOf = gotTexts(configured);
  let rows = [], read = null, tasks = new Map(), places = [], lookedAt = 0, reading = null;
  async function readNames() {
    const now = rows, at = Date.now(), look = at - lookedAt >= LOOK_AGAIN_MS, next = new Map();
    for (const row of now) {
      const task = JSON.parse(row), was = tasks.get(task.key), same = was?.row === row;
      let { files, got } = was ?? {};
      if (!same || look) {
        const folder = folderOf(task);
        if (!was || look && (files.folder !== folder || !isListed(files))) files = { folder, ...listNames(folder) };
        got = endOf(task) === "done" ? gotOf(task) : null;
        await turn();
        if (ended()) return;
      }
      next.set(task.key, same && was.files === files && was.got === got ? was : { row, files, got, places: placesOf(task, files, got) });
    }
    tasks = next; read = now;
    if (look) lookedAt = at;
    places = [...tasks.values()].flatMap(task => task.places).sort((a, b) => b.at - a.at);
  }
  return {
    hold(next) { rows = next; },
    async find(words, gone, onlyGot) {
      if (read !== rows || Date.now() - lookedAt >= LOOK_AGAIN_MS) await (reading ??= readNames().finally(() => { reading = null; }));
      await turn();
      if (gone()) return null;
      if (onlyGot) return matchesOf(places.filter(({ known }) => known), words).map(({ key }) => key);
      const [found, total] = find(places, words);
      return { total, places: found.map(({ group, key, name, from, known, at }) => ({ group, key, name, from, ...known && { at } })) };
    },
  };
}

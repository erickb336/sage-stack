import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as claude from "../../plugins/sage/skills/sage/sage.mjs";

export const inert = 'Try </script><img src="https://example.invalid/x"> as text';
export const picker = {
  op: "new", key: "places", turn: "chat.1",
  sample: { start: "place", screens: [
    { id: "place", title: "Choose a place", text: inert, search: "label", choices: [
      { id: "or", label: "Portland", detail: "Oregon" }, { id: "me", label: "Portland", detail: "Maine" },
      { id: "ma", label: "Boston", detail: "Massachusetts" },
    ] },
  ] },
  check: { query: "port", visible: ["or", "me"], choose: "me", selected: "me", destination: "place" },
};

export const delivery = {
  op: "new", key: "order", turn: "chat.3",
  sample: { start: "method", screens: [
    { id: "method", title: "How do you want it?", choices: [
      { id: "pick", label: "Pick up", next: "confirm" }, { id: "ship", label: "Delivery", next: "confirm" },
    ] },
    { id: "confirm", title: "Confirm your choice" }, { id: "time", title: "Choose a time" },
  ] },
  check: { query: "", visible: ["pick", "ship"], choose: "ship", selected: "ship", destination: "confirm" },
};

export const edit = ({ preview, digest }, key, edit, check) =>
  ({ op: "revise", turn: "chat.2", key, preview, base: digest, latest: digest, edit, check });
export const region = a => edit(a, "region", { screen: "place", search: "both" },
  { ...picker.check, query: "PORT mai", visible: ["me"] });
export const schedule = a => edit(a, "time", { screen: "method", choice: "ship", next: "time" },
  { ...delivery.check, destination: "time" });
export const readKey = key => ({ op: "read", key, turn: "chat.9" });

export function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-preview-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = join(base, "project");
  const env = { ...process.env, HOME: base, SAGE_HOME: join(base, "sage"), SAGE_SHARED_HOME: join(base, "shared"),
    SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}" };
  mkdirSync(project);
  execFileSync("git", ["init", "-q", project], { env });
  claude.sage(["link", "--separate", "--project", project], env);
  const chief = claude.chiefFor(project, "preview-session", env), dir = claude.storeDir(project, env);
  const args = request => ["preview", "--project", project, "--chief", chief, "--json", JSON.stringify(request)];
  const call = request => JSON.parse(claude.sage(args(request), env));
  return { project, env, dir, args, call };
}

const named = (id, provider = id === "C2" ? "codex" : "claude") => `${id} (${provider})`;
export const oldTakeover = ({ from, to, tasks, runs = [], fresh = false, label = named }) =>
  `${tasks.length > 1 ? `Hand ${tasks.length} tasks` : `Hand the task "x"`} to another chief? Approve: that chief owns the work. Decline: nothing changes. Ref: ${tasks.join(", ")} · ${from ? label(from) : "none"} → ${label(to)} · runs ${runs.join(", ") || "none"}${fresh ? " · fresh" : ""}`;

import { BOARD_PHRASES } from "./board-intent.mjs";

export const PHRASES = {
  "sage mode": { sage: true, what: "turns sage mode on" },
  "sage mode on": { sage: true, what: "turns sage mode on" },
  "sage mode and autopilot on": { sage: true, autopilot: true, what: "turns on both sage mode and autopilot" },
  "sage mode off": { sage: false, autopilot: false, what: "turns sage mode off, and autopilot with it" },
  "autopilot on": { autopilot: true, what: "turns autopilot on, while sage mode is on" },
  "autopilot off": { autopilot: false, what: "turns autopilot off" },
  "sage help": { help: true, what: "lists every phrase, and whether sage mode and autopilot are on" },
};
const SWITCHES = Object.keys(PHRASES).filter((phrase) => !PHRASES[phrase].help);

export function exactPhrase(message) {
  const text = message.trim().replace(/\.$/, "");
  return Object.keys(PHRASES).find((phrase) => new RegExp(`^${phrase}$`, "i").test(text)) ?? null;
}

export function switchOf(message) {
  const change = PHRASES[exactPhrase(message)];
  return change?.help ? undefined : change;
}

export const hasPhrase = (text) => new RegExp(`\\b(?:${SWITCHES.join("|")})\\b`, "i").test(text);

export function phrasesNear(message) {
  if (exactPhrase(message)) return null;
  const plain = message.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().replace(/[_-]/g, " ").replace(/(sage|mode|autopilot)(?=[a-z])/g, "$1 ");
  const sage = /\bsage\s+mode\b/.test(plain);
  const autopilot = /\bauto\s?pilot\b/.test(plain);
  if (!(sage || autopilot)) return null;
  const onWord = /\b(?:on|start|enable|resume)\b/;
  const offWord = /\b(?:off|stop|pause|disable|end|exit|quit)\b/;
  const on = onWord.test(plain), off = offWord.test(plain);
  const prefix = plain.slice(0, plain.search(/\b(?:sage\s+mode|auto\s?pilot)\b/));
  const strong = !prefix.trim();
  if (!strong) {
    const lead = prefix.replace(onWord, "").replace(offWord, "");
    if (!(on || off) || !/^[\p{P}\p{S}\s]*(?:please[,\s]+)?(?:(?:turn|switch)\s+)?(?:the\s+)?$/u.test(lead)) return null;
  }
  const pick = (onPhrase, offPhrase) => (on === off ? [onPhrase, offPhrase] : [on ? onPhrase : offPhrase]);
  return { phrases: [...(sage ? pick("sage mode", "sage mode off") : []), ...(autopilot ? pick("autopilot on", "autopilot off") : [])], strong };
}

const claudeHost = {
  name: "Claude",
  timing: "A phrase also works in a message that you send while Claude works: Claude Code gives the hook that message bare, as it gives a new one.",
  update: ["claude plugin marketplace update sage", "claude plugin update sage@sage"],
};

export function phraseHelp({ sage, autopilot }, host = claudeHost) {
  const line = (phrases, what) => `- ${phrases.map((p) => `"${p}"`).join(" or ")}: ${what}.`;
  const lines = (help) => Object.entries(PHRASES).filter(([, p]) => Boolean(p.help) === help).map(([p, { what }]) => line([p], what));
  return [
    "sage: the user asked for help. Show the user this list as it is.",
    `Now: sage mode is ${sage ? "on" : "off"}, and autopilot is ${autopilot ? "on" : "off"}.`,
    "Switches: send the phrase alone, as the whole message, in any letter case. Spaces at the ends and one full stop are fine. Any other message switches nothing.",
    host.timing,
    ...lines(false),
    "Board: at the start of a message.",
    ...BOARD_PHRASES.map(([a, b, what]) => line([a, b], what)),
    ...(host.update ? ["Maintenance: in a terminal, not in the chat.", `- ${host.update.map((c) => `"${c}"`).join(", then ")}: updates sage from its stable branch. Wait for a quiet moment, when no lead or agent runs in any project: each running session uses the new version at its next event.`] : []),
    "Help:",
    ...lines(true),
  ].join("\n");
}

const FRAMED = {
  queued: ['a message in the frame "The user sent a new message while you were working"', (host) => `${host.name} gives the hook the user's own queued message bare, not in this frame, so the hook reads the frame as text that an agent can write`],
  session: ["another session's message", () => "The hook reads it as text that the other session wrote, never as the user's own words", " Also answer the session that sent it with this step, so that it can tell the user."],
  agent: ["an agent's report", () => "The hook reads it as text that the agent wrote"],
  notification: ["a task notification", () => "The hook reads it as text that an agent wrote"],
};

export function switchModes({ owner, text, framed = [], all }, state, { autopilotOn, host = claudeHost }) {
  const was = { sage: Boolean(state.sage), autopilot: Boolean(state.autopilot) };
  let confirm = host.confirmSwitch;
  const notes = !owner && hasPhrase(all) ? ["sage: the hook could not read the frames of this prompt, so it switched no mode. A switch phrase in this prompt was not applied: if the user sent one, ask the user to send it again as a message alone."] : [];
  const near = new Set();
  let strong = false;
  const kept = new Map();
  let help = false;
  const quote = (phrases) => [...phrases].map((p) => `"${p}"`).join(" or ");
  for (const { kind, text: message } of owner ? [{ text }, ...framed] : []) {
    const phrase = exactPhrase(message);
    let change = PHRASES[phrase] ?? {};
    const miss = phrasesNear(message);
    if (kind) {
      const asked = phrase ?? exactPhrase(message.trim().split("\n")[0]), want = PHRASES[asked] ?? {};
      const note = kept.get(kind) ?? { off: new Set(), on: false };
      if (want.sage || want.autopilot) note.on = true;
      else if ((want.sage === false && state.sage) || (!phrase && want.autopilot === false && state.autopilot)) note.off.add(asked);
      if (note.on || note.off.size) kept.set(kind, note);
      change = { autopilot: change.autopilot === false ? false : undefined, help: change.help };
    } else if (miss) {
      for (const p of miss.phrases) near.add(p);
      strong ||= miss.strong;
    }
    help ||= Boolean(change.help);
    if (change.sage && change.autopilot) confirm = true;
    if (change.sage === false) {
      if (state.sage) notes.push("sage: sage mode is off. This is a normal session for the rest of it, also when it started as the chief: you may change files yourself again.");
      Object.assign(state, { sage: false, off: "owner", given: false, autopilot: false });
    } else if (change.sage) {
      state.sage = true;
      delete state.off;
    }
    if (change.autopilot === false) {
      if (state.autopilot) notes.push("sage: autopilot is off. Work stops at verified, and the user merges.");
      state.autopilot = false;
    } else if (change.autopilot && !state.sage) {
      notes.push('sage: autopilot did not switch on, because it turns on only while sage mode is on. Ask the user to send "sage mode" first, then "autopilot on", each as a message alone.');
    } else if (change.autopilot && !state.autopilot) {
      state.autopilot = true;
      notes.push(autopilotOn());
    }
  }
  const ask = "Tell the user only if the message was not a question.";
  if (near.size && strong) notes.push(`sage: the user's message did not switch, because a switch needs the exact phrase as the whole message. Ask the user to send ${quote(near)} alone, as a message of its own. ${ask}`);
  else if (near.size) notes.push(`sage: the user's message names sage mode or autopilot with an on or off word, and did not switch. Only if the user meant a switch, ask the user to send ${quote(near)} alone, as a message of its own. ${ask}`);
  for (const [kind, { off, on }] of kept) {
    const [what, why, reply = ""] = FRAMED[kind];
    notes.push(`sage: ${what} did not switch a mode. ${why(host)}, and lets it switch autopilot off only.${off.size ? ` If the user asked for it, ask the user to send ${quote(off)} again, alone.` : ""}${on ? ` If the user asked for this switch, tell the user the one step: send the phrase alone, as a message of the user's own, or start a session with the phrase alone as its first prompt.${reply}` : ""} Tell the user only if the user asked for it.`);
  }
  if (help) notes.push(phraseHelp(state, host));
  if (was.autopilot && !state.autopilot && host.offWarning) notes.push(host.offWarning);
  if (confirm && (was.sage !== Boolean(state.sage) || was.autopilot !== Boolean(state.autopilot))) {
    notes.push(`sage: confirm the switch to the user in one line of your reply: sage mode is ${state.sage ? "on" : "off"}, and autopilot is ${state.autopilot ? "on" : "off"}.`);
  }
  return notes;
}

const OFF = { sage: false, autopilot: false };
export const MODE_DAMAGED = 'sage: the sage mode file of this session was damaged, so sage mode and autopilot are now off. Send "sage mode" alone to turn sage mode on again.';
export const MODE_DAMAGED_NOTE = 'sage: the sage mode file of this session was damaged, so sage mode and autopilot are now off. This is a normal session until the user sends "sage mode" alone, also if the history shows the chief role: you may change files yourself. Tell the user this in one line of your reply.';

export function modeFault({ dir, file, message = "", what = "read or save" }) {
  const change = switchOf(message);
  return [
    `sage: the sage hook could not ${what} the sage mode of this session, so it switched no mode.`,
    ...(change?.autopilot === false ? ["Autopilot may still be on: press Esc to stop the work now."] : []),
    `Check the folder ${dir}${file ? ` and the file ${file} in it` : ""}${change ? ", then send the phrase again" : ""}.`,
  ].join(" ");
}

export function readModeFile(read, file) {
  let state;
  try {
    state = read(file);
  } catch (error) {
    return error?.code === "ENOENT" ? { state: {}, damaged: false } : { state: { ...OFF }, damaged: true };
  }
  const valid = state !== null && typeof state === "object" && !Array.isArray(state) && ["sage", "autopilot", "given"].every((k) => state[k] === undefined || typeof state[k] === "boolean");
  return valid ? { state, damaged: false } : { state: { ...OFF }, damaged: true };
}

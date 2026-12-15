export const HOST_LIMITS = Object.freeze({ claude: 10, codex: 30 });
export const DEADLINE_SHARE = 0.8;
export const GH_READ_MS = 3000;
export const GIT_READ_MS = 2000;
export const PUSH_DRY_RUN_MS = 5000;

export class SlowRead extends Error {}
export class LateRead extends SlowRead {}

let deadline;

export function startDeadline(host, started = Date.now()) {
  if (!Object.hasOwn(HOST_LIMITS, host)) throw new TypeError(`no hook limit for ${host}`);
  const seconds = HOST_LIMITS[host] * DEADLINE_SHARE;
  deadline = { seconds, end: started + seconds * 1000 };
  return deadline.end;
}

export function endDeadline() {
  deadline = undefined;
}

export const timeLeft = (cap) => (deadline ? Math.max(0, Math.min(cap, Math.floor(deadline.end - Date.now()))) : cap);

export function readTime(cap, what) {
  const left = timeLeft(cap);
  if (left <= 0) throw new LateRead(`the hook's ${deadline.seconds} s deadline ran out before ${what}`);
  return left;
}

export function timedOut(what, cap, given) {
  return deadline && given < cap
    ? new LateRead(`the hook's ${deadline.seconds} s deadline ran out during ${what}`)
    : new SlowRead(`${what} did not answer in ${cap / 1000} seconds`);
}

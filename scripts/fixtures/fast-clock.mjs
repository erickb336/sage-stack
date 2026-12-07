const SPEED = 600;
const realNow = Date.now.bind(Date), start = realNow(), realTimeout = globalThis.setTimeout;
Date.now = () => start + (realNow() - start) * SPEED;
globalThis.setTimeout = (fn, ms = 0, ...args) => realTimeout(fn, Math.max(0, Number(ms) || 0) / SPEED, ...args);

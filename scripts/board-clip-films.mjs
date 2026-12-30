import { APP, LENS } from "./board-clip-stage.mjs";
import { ease as curve, mix } from "./board-film.mjs";
import { HERO } from "./fixtures/board-clip-data.mjs";

const ease = p => curve(Math.min(1, Math.max(0, p)));
const CREW = { planner: { name: "planner", tone: "#6d7590" }, builder: { name: "builder", tone: "#2f7bd8" }, reviewer: { name: "reviewer", tone: "#c2417a" }, chief: { name: "chief", tone: "#0f8a73" } };

const FIT = LENS.width / APP.width;
export const WHOLE = { x: APP.width / 2, y: APP.height / 2, z: 1 };
const inside = (at, size, z) => Math.min(size - size / 2 / z, Math.max(size / 2 / z, at));
const place = ({ x, y, z }) => ({ s: FIT * z, tx: LENS.width / 2 - inside(x, APP.width, z) * FIT * z, ty: LENS.height / 2 - inside(y, APP.height, z) * FIT * z });

export function director({ page, board, book, fps, shot }) {
  const st = { t: 0, cam: place(WHOLE), cap: { text: "", a: 0 }, you: { x: 520, y: 480, a: 0, press: false, label: "you" }, ring: null };
  let camera = { ...WHOLE }, moves = {}, pointer = null, caption = null;
  const tick = async () => {
    st.t += 1 / fps;
    for (const [axis, m] of Object.entries(moves)) { const p = ease((st.t - m.t) / m.dur); camera[axis] = axis === "z" ? Math.exp(mix(Math.log(m.from), Math.log(m.to), p)) : mix(m.from, m.to, p); if (p >= 1) delete moves[axis]; }
    st.cam = place(camera);
    if (pointer) { const p = ease((st.t - pointer.t) / pointer.dur); st.you.x = mix(pointer.from.x, pointer.to.x, p); st.you.y = mix(pointer.from.y, pointer.to.y, p) - Math.sin(Math.PI * p) * 14; st.you.a = mix(pointer.from.a, pointer.to.a, Math.min(1, p * 2)); if (p >= 1) pointer = null; }
    if (caption) { const q = (st.t - caption.t) / 0.22; if (q < 1) st.cap.a = st.cap.text ? Math.min(st.cap.a, 1 - q) : 0; else { st.cap.text = caption.text; st.cap.a = caption.text ? Math.min(1, q - 1) : 0; if (q >= 2) caption = null; } }
    if (st.ring) { const p = (st.t - st.ring.t) / 0.4; if (p >= 1) st.ring = null; else Object.assign(st.ring, { r: mix(6, 26, 1 - (1 - p) ** 2), a: 1 - p }); }
    await shot(st);
  };
  const d = {
    st,
    async play(seconds) { const end = Math.round((st.t + seconds) * fps); while (Math.round(st.t * fps) < end) await tick(); },
    cam(to, dur) { for (const axis of Object.keys(to)) moves[axis] = { from: camera[axis], to: to[axis], t: st.t, dur }; },
    say(text) { caption = { text, t: st.t }; },
    you(to, dur) { pointer = { from: { x: st.you.x, y: st.you.y, a: st.you.a }, to: { a: 1, ...to }, t: st.t, dur }; },
    press() { st.you.press = true; st.ring = { x: st.you.x + 2, y: st.you.y + 2, r: 6, a: 1, t: st.t }; },
    lift() { st.you.press = false; },
    windowPoint: ({ x, y }, cam = camera) => { const c = place(cam); return { x: c.tx + x * c.s, y: c.ty + y * c.s }; },
    async click(locator) { await locator.click(); await page.mouse.move(2, 2); },
    async box(locator) { const base = await page.locator("#app").boundingBox(), r = await locator.boundingBox(), k = place(camera).s; return { x: (r.x - base.x) / k, y: (r.y - base.y) / k, w: r.width / k, h: r.height / k }; },
    async dissolve(changes, dur) {
      await board.evaluate(([t, dur]) => window.film.dissolve(t, dur), [st.t, dur]);
      await d.change(changes, { still: true });
    },
    async change(changes, { fly = {}, settle, still } = {}) {
      const flights = {};
      await board.evaluate(() => window.film.before());
      const steps = Object.entries(changes).filter(([, change]) => change.step).map(([name, { step }]) => [name, { plan: "Plan", ask: "Plan", answered: "Plan", build: "Build", review: "Review", done: "Done" }[step]]);
      book.set(changes);
      const asks = Object.entries(changes).find(([, change]) => change.step === "ask");
      await board.waitForFunction(([steps, asks]) => steps.every(([name, column]) => !column ? ![...document.querySelectorAll(".kan:not(.old) [data-task] b")].some(b => b.textContent === name) : [...document.querySelectorAll(`.kcol:not(.old)[data-column="${column}"] [data-task]`)].some(card => card.querySelector("b").textContent === name && (asks !== name || card.classList.contains("asks")))), [steps, asks?.[0] ?? null], { polling: 20, timeout: 15000 });
      await board.waitForTimeout(120);
      const keys = await board.evaluate(() => Object.fromEntries([...document.querySelectorAll(".kan [data-task]")].map(card => [card.querySelector("b").textContent, card.dataset.task])));
      for (const [name, flight] of Object.entries(fly)) flights[keys[name]] = flight;
      await board.evaluate(([t, options]) => window.film.after(t, options), [st.t, { fly: flights, settle, still }]);
    },
    card: name => board.locator(".kan [data-task]", { hasText: name }).first(),
  };
  return d;
}

const START = { "Order tracking": { step: "review", ago: 34 }, "Faster checkout": { step: "build", ago: 28, pr: "" }, "Split the costs": { step: "plan", ago: 19 } };

export async function story(context) {
  const d = director(context), { board, page, book, onAnswer } = context, who = name => ({ who: CREW[name] });
  onAnswer(() => book.set({ [HERO]: { step: "answered" } }));
  await d.play(0.1);
  d.say("You ask for gift cards");
  d.cam({ x: 560, y: 370, z: 1.12 }, 2.3);
  await d.change({ [HERO]: { step: "plan" } }, { fly: { [HERO]: { ...who("planner"), dur: 1.15, from: { x: 330, y: -150 }, arc: 0, tilt: 4, linger: 0.2 } } });
  await d.play(0.3);
  await d.change({ "Order tracking": { step: "done", ago: 2 } }, { fly: { "Order tracking": { ...who("chief"), dur: 1.05 } } });
  await d.play(0.35);
  await d.change({ "Faster checkout": { step: "review", pr: "42" } }, { fly: { "Faster checkout": { ...who("reviewer"), dur: 1.05 } } });
  await d.play(0.2);
  d.say("Agents work side by side");
  await d.play(0.15);
  await d.change({ "Split the costs": { step: "build" } }, { fly: { "Split the costs": { ...who("builder"), dur: 1.05 } } });
  await d.play(1.1);
  await d.change({ [HERO]: { step: "ask" } }, { settle: 0.35 });
  d.say("One question needs you");
  const card = await d.box(d.card(HERO)), near = { x: card.x + card.w, y: card.y + card.h / 2 + 10, z: 2.05 };
  d.cam(near, 0.9);
  await d.play(0.4);
  d.you(d.windowPoint({ x: card.x + card.w * 0.78, y: card.y + card.h * 0.78 }, near), 0.8);
  await d.play(0.95);
  d.press(); await d.play(0.1); d.lift();
  await d.click(d.card(HERO));
  const answer = board.locator(".panel .askbox .btns button").first();
  await answer.waitFor();
  await board.waitForTimeout(250);
  const ask = { x: 850, y: 352, z: 1.34 };
  d.cam(ask, 0.75); d.you({ x: 690, y: 372 }, 0.75);
  await d.play(0.75);
  const button = await d.box(answer);
  await d.play(0.45);
  d.you(d.windowPoint({ x: button.x + button.w * 0.72, y: button.y + button.h * 0.55 }, ask), 0.6);
  await d.play(0.7);
  d.press(); d.say("One click answers it"); await d.play(0.1); d.lift();
  await d.click(answer);
  await board.waitForFunction(() => !document.querySelector(".panel .askbox .btns button.first"));
  await d.play(0.6);
  await board.evaluate(t => window.film.closePanel(t), d.st.t);
  d.you({ x: 640, y: 480, a: 0 }, 0.7);
  d.cam({ x: 560, y: 370, z: 1.4 }, 0.95);
  await d.play(0.45);
  await page.keyboard.press("Escape");
  await board.waitForSelector("dialog.panel", { state: "detached" });
  await board.evaluate(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); document.activeElement.blur(); });
  await d.play(0.15);
  d.say("Agents build it");
  await d.change({ [HERO]: { step: "build", pr: "43" } }, { fly: { [HERO]: { ...who("builder"), dur: 1.15 } } });
  await d.play(1.3);
  d.say("Other agents review it");
  d.cam({ x: 780, y: 370, z: 1.4 }, 1.15);
  await d.change({ [HERO]: { step: "review" } }, { fly: { [HERO]: { ...who("reviewer"), dur: 1.15 } } });
  await d.play(1.3);
  d.say("Merged");
  d.cam(WHOLE, 1.3);
  await d.change({ [HERO]: { step: "done", ago: 0 } }, { fly: { [HERO]: { ...who("chief"), dur: 1.25 } } });
  await d.play(2.5);
  d.say("");
  await d.dissolve({ ...START, [HERO]: { step: "gone", pr: "" } }, 0.7);
  await d.play(0.85);
}

export async function still(context) {
  const d = director(context);
  await d.change({ "Order tracking": { step: "done", ago: 2 }, [HERO]: { step: "ask" } }, { still: true });
  d.say("One question needs you"); await d.play(0.6);
}

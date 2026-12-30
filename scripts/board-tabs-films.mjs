import { WHOLE, director } from "./board-clip-films.mjs";

const SAY = { now: "Now: what finishes next", needs: "Needs you: one click answers", agents: "Agents: who does what", results: "Results: what you got" };
const REST = { now: { x: 393, y: 327, z: 1.57 }, needs: { x: 768, y: 330, z: 1.34 }, agents: { x: 768, y: 415, z: 1.34 }, got: { x: 343, y: 316, z: 1.8 }, weeks: { x: 838, y: 360, z: 1.55 } };
const START = 0, LAPSE = 40, STEP = 5, WORK_AT = 440, LAST_WEEK = 6, ease = p => p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;

function installMotionInBoardPage() {
  const ease = p => p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3, draw = window.film.draw, soft = p => p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
  const NOW = "calc(100% - var(--now))", ALL = ".acards > *, .acards [data-run], .got li, .got .lab, .wbars i, .trow", root = () => document.querySelector(".app:not([inert])") ?? document;
  const idOf = node => node.matches(".wbars i") ? `bar ${[...root().querySelectorAll(".wbars i")].indexOf(node)}` : node.dataset.run ? `run ${node.closest(".acards > *").querySelector("[data-task]").dataset.task} ${node.dataset.run}` : node.matches(".acards > *") ? `card ${node.querySelector("[data-task]").dataset.task}` : node.querySelector("[data-task]") ? `row ${node.querySelector("[data-task]").dataset.task}` : node.dataset.task ? `row ${node.dataset.task}` : `text ${node.textContent}`;
  const nodes = () => new Map([...root().querySelectorAll(ALL)].map(node => [idOf(node), node]));
  const box = node => { const { x, y, width, height } = node.getBoundingClientRect(); return { x, y, w: width, h: height }; };
  const timeBox = () => root().querySelector(".trow")?.parentElement;
  const rows = () => new Map([...root().querySelectorAll(".trow")].map(row => [row.dataset.task, [...row.querySelectorAll(".tk i.Finish, .tk i.soon")]]));
  const offsets = node => [node.style.left, node.style.right].map(text => Number(/([\d.]+)%\)$/.exec(text)?.[1] ?? 0));
  let before = null, moves = [], lapse = null, roll = null, guests = [];
  const undo = () => { for (const { node, real } of moves) { node.style.transform = node.style.opacity = ""; if (real) node.style.height = real; } moves = []; };
  const giveBackBoardStyles = finishes => { for (const [i, { left, right }] of finishes) Object.assign(i.style, { left, right }); };
  window.motion = {
    scroll(to, t, dur) { roll = { from: scrollY, to, t, dur }; },
    keep() { undo(); before = new Map([...nodes()].map(([id, node]) => [id, box(node)])); },
    go(t, dur = 0.7) {
      for (const [id, node] of nodes()) {
        const was = before.get(id), now = box(node);
        if (!was) { const agent = id.startsWith("run "); moves.push({ node, t, dur, isNew: true, wait: agent ? 0.12 : 0.5 }); if (agent) guests.push({ key: id, node, t, name: node.querySelector("span").textContent.toLowerCase() }); continue; }
        if (id.startsWith("bar ")) { if (Math.abs(was.h - now.h) > 0.3) moves.push({ node, t: t + 0.1, dur, tall: [was.h, now.h], real: node.style.height }); continue; }
        const own = node.parentElement.closest(".acards > *"), wasOwn = own && before.get(idOf(own)), nowOwn = own && box(own);
        const dx = was.x - now.x - (wasOwn ? wasOwn.x - nowOwn.x : 0), dy = was.y - now.y - (wasOwn ? wasOwn.y - nowOwn.y : 0);
        if (dx || dy) moves.push({ node, t, dur, dx, dy });
      }
    },
    lapseFrom() {
      const old = new Map([...rows()].map(([key, list]) => [key, list.map(offsets)]));
      if (lapse) giveBackBoardStyles(lapse.finishes);
      lapse = { from: lapse?.to ?? parseFloat(timeBox().style.getPropertyValue("--now")), old };
    },
    lapseTo() {
      for (const i of root().querySelectorAll(".tk i")) delete i.dataset.right;
      lapse.finishes = new Map([...rows().values()].flat().map(i => [i, { left: i.style.left, right: i.style.right, at: offsets(i) }]));
      lapse.to = parseFloat(timeBox().style.getPropertyValue("--now"));
    },
    lapse(p) { lapse.p = p; },
    lapseEnd() { timeBox()?.style.setProperty("--now", `${lapse.to}%`); lapse = null; },
  };
  window.film.draw = t => {
    if (roll) { const p = soft((t - roll.t) / roll.dur); scrollTo(0, roll.from + (roll.to - roll.from) * p); if (p >= 1) roll = null; }
    const seen = draw(t);
    if (lapse) {
      const now = lapse.from + (lapse.to - lapse.from) * lapse.p;
      timeBox().style.setProperty("--now", `${now}%`);
      for (const row of root().querySelectorAll(".trow")) for (const i of row.querySelectorAll(".tk i:not(.nw)")) {
        if (/Finish|soon/.test(i.className)) continue;
        i.dataset.right ??= i.style.right;
        if (i.dataset.right !== NOW) i.style.right = `max(${i.dataset.right}, ${NOW})`;
        i.style.visibility = parseFloat(i.style.left) >= now ? "hidden" : "";
      }
      for (const [key, list] of rows()) list.forEach((i, n) => {
        const was = lapse.old.get(key)?.[n], [left, right] = lapse.finishes.get(i).at.map((to, k) => was ? was[k] + (to - was[k]) * lapse.p : to);
        i.style.right = `calc(100% - var(--now) - ${right}%)`; if (i.classList.contains("Finish")) i.style.left = `calc(var(--now) + ${left}%)`;
      });
    }
    for (const m of moves) {
      const p = (t - m.t) / m.dur, q = 1 - soft(p);
      if (m.isNew) { const near = ease((p - m.wait) / (0.95 - m.wait)); m.node.style.opacity = near; m.node.style.transform = `translateY(${(1 - near) * -10}px)`; }
      else if (m.tall) m.node.style.height = `${m.tall[1] + (m.tall[0] - m.tall[1]) * q}px`;
      else m.node.style.transform = q ? `translate(${m.dx * q}px,${m.dy * q}px)` : "";
    }
    if (moves.length && moves.every(m => t >= m.t + m.dur)) undo();
    guests = guests.filter(g => t < g.t + 1.7 && g.node.isConnected);
    const fliers = guests.map(g => { const at = box(g.node), far = 1 - soft((t - g.t) / 0.6), a = Math.min(1, (t - g.t) / 0.25) * (1 - ease((t - g.t - 1.35) / 0.35)); return { key: g.key.replaceAll(/[^a-z0-9]/gi, "-"), who: { name: g.name, tone: g.name === "builder" ? "#2f7bd8" : "#c2417a" }, x: at.x + at.w * 0.36 + far * 110, y: at.y + at.h * 0.3 - far * 60, a: Math.max(0, a) }; });
    return { ...seen, fliers: [...seen.fliers, ...fliers] };
  };
}

export async function tabs(context) {
  const d = director(context), { board, page, moveTo, fps } = context, run = (name, ...args) => board.evaluate(([name, args]) => window.motion[name](...args), [name, args]);
  await board.evaluate(installMotionInBoardPage);
  await board.waitForTimeout(400);
  const change = async minute => { await run("keep"); await moveTo(minute); await run("go", d.st.t); };
  const swap = async then => { await board.evaluate(t => window.film.dissolve(t, 0.28), d.st.t); await then(); await board.waitForTimeout(350); };
  const goTo = async (name, minute) => {
    const rolled = await board.evaluate(() => scrollY), tab = await d.box(board.locator(`#root .nav a[data-bar=${name}]`));
    d.cam({ x: 460, y: 247, z: 1.36 }, 0.52);
    d.you(d.windowPoint({ x: tab.x + tab.w * 0.55, y: tab.y + rolled + tab.h * 0.6 }, { x: 460, y: 247, z: 1.36 }), 0.52);
    await d.play(0.55);
    d.press(); await d.play(0.07); d.lift();
    d.say(SAY[name]);
    await swap(async () => { if (minute) await moveTo(minute); await d.click(board.locator(`#root .nav a[data-bar=${name}]`)); });
    await d.play(0.38);
  };
  d.st.cap = { text: SAY.now, a: 1 };

  Object.assign(d.st.you, { x: 752, y: 350 });
  await d.play(0.3);
  d.cam(REST.now, 0.85);
  await run("scroll", WORK_AT, d.st.t, 0.85);
  await d.play(0.4);
  const frames = Math.round(2.2 * fps);
  let model = START;
  for (let i = 1; i <= frames; i++) {
    const minute = Math.max(0.001, LAPSE * ease(i / frames));
    if (minute > model) { model = Math.min(LAPSE, Math.ceil(minute / STEP) * STEP); await run("keep"); await run("lapseFrom"); await moveTo(model); await run("lapseTo"); }
    await run("lapse", 1 - (model - minute) / STEP);
    await d.play(1 / fps);
  }
  await run("lapseEnd");
  await d.play(0.35);

  await run("scroll", 0, d.st.t, 0.5);
  await goTo("needs");
  d.cam(REST.needs, 0.6);
  const answer = board.locator("#root #ask .opts button").first(), button = await d.box(answer);
  d.you({ x: 420, y: 60, a: 0 }, 0.3);
  await d.play(1.05);
  d.st.you.x = 520; d.st.you.y = 420;
  d.you(d.windowPoint({ x: button.x + button.w * 0.6, y: button.y + button.h * 0.62 }, REST.needs), 0.7);
  await d.play(1.2);
  d.press(); await d.play(0.1); d.lift();
  await swap(async () => { await d.click(answer); await board.locator("#root").getByText("Nothing needs you.").waitFor(); });
  await moveTo(LAPSE + 1, { answered: LAPSE + 1 });
  d.cam({ x: 460, y: 247, z: 1.36 }, 0.65);
  await d.play(0.62);

  await goTo("agents", LAPSE + 3);
  d.you({ x: 600, y: 320, a: 0 }, 0.45);
  d.cam(REST.agents, 0.6);
  await run("scroll", 56, d.st.t + 0.05, 0.6);
  await d.play(0.7);
  await change(LAPSE + 4);
  await d.play(0.65);
  await change(LAPSE + 5);
  await d.play(1.6);

  await run("scroll", 0, d.st.t, 0.5);
  await goTo("results", 61);
  d.you({ x: 500, y: 320, a: 0 }, 0.45);
  d.cam(REST.got, 0.55);
  await d.play(0.5);
  await change(62);
  await d.play(1.05);
  d.cam(REST.weeks, 0.75);
  await d.play(0.65);
  await change(84);
  await d.play(0.9);
  const week = await d.box(board.locator("#root .wbars button").nth(LAST_WEEK));
  Object.assign(d.st.you, { x: 700, y: 400 });
  d.you(d.windowPoint({ x: week.x + week.w * 0.6, y: week.y + week.h * 0.7 }, REST.weeks), 0.6);
  await d.play(0.75);
  d.press(); await d.play(0.1); d.lift();
  await d.click(board.locator("#root .wbars button").nth(LAST_WEEK));
  await d.play(1.3);
  d.you({ x: 640, y: 420, a: 0 }, 0.4);
  d.cam(WHOLE, 0.75);
  await d.play(0.65);
  d.say(SAY.now);
  await board.evaluate(t => window.film.dissolve(t, 0.6), d.st.t);
  await moveTo(START, { answered: null });
  await board.locator("#root .nav a[data-bar=now]").click(); await page.mouse.move(2, 2);
  await board.waitForSelector("#root [data-part=needs] .b:enabled");
  await board.waitForTimeout(300);
  await d.play(0.65);
}

export async function tabsStill(context) {
  const d = director(context);
  await context.moveTo(LAPSE);
  await context.board.evaluate(y => scrollTo(0, y), WORK_AT);
  d.st.cap = { text: SAY.now, a: 1 };
  d.cam(REST.now, 0.1);
  await d.play(0.2);
}

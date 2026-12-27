export const APP = { width: 1236, height: 668 }, BAR = 26;
export const STAGE = { width: 830, height: 522 };
export const LENS = { x: 24, y: 20 + BAR, width: 782, height: 782 * APP.height / APP.width };
const FONT = `ui-sans-serif,-apple-system,"Segoe UI",system-ui,sans-serif`;
const LOOK = {
  dark: { bg: "radial-gradient(120% 130% at 22% 0%,#3d4c78 0%,#28335a 42%,#171d38 100%)", bar: "#15171d", line: "rgba(255,255,255,.13)", text: "#a3a7b4", shadow: "0 40px 90px rgba(4,6,18,.6),0 8px 24px rgba(4,6,18,.45)", pill: "#0d0f16", ink: "#f2f3f7", name: "rgba(255,255,255,.17)", dim: "#a9aebf", edge: "rgba(255,255,255,.14)" },
  light: { bg: "radial-gradient(120% 130% at 22% 0%,#dfe8f8 0%,#c3d2ec 48%,#a9bde0 100%)", bar: "#fbfbfd", line: "rgba(20,24,40,.14)", text: "#565c6b", shadow: "0 40px 90px rgba(38,56,102,.34),0 8px 24px rgba(38,56,102,.2)", pill: "#ffffff", ink: "#14161d", name: "rgba(20,24,40,.1)", dim: "#565c6b", edge: "rgba(20,24,40,.12)" },
};
export const STAGE_PAGE = theme => { const c = LOOK[theme]; return `<!doctype html><meta charset="utf-8"><style>
  *{box-sizing:border-box}html,body{margin:0;overflow:hidden}
  #stage{position:relative;width:${STAGE.width}px;height:${STAGE.height}px;overflow:hidden;background:${c.bg};font-family:${FONT}}
  #win{position:absolute;left:${LENS.x}px;top:${LENS.y - BAR}px;width:${LENS.width}px;height:${LENS.height + BAR}px;border-radius:12px;box-shadow:${c.shadow},0 0 0 1px ${c.line};overflow:hidden;background:${c.bar}}
  #bar{height:${BAR}px;display:flex;align-items:center;gap:7px;padding:0 12px;border-bottom:1px solid ${c.line}}
  #bar i{width:10px;height:10px;border-radius:50%}
  #lens{position:absolute;left:0;top:${BAR}px;width:${LENS.width}px;height:${LENS.height}px;overflow:hidden}
  #world{position:absolute;left:0;top:0;width:${APP.width}px;transform-origin:0 0}
  #app{display:block;width:${APP.width}px;height:${APP.height}px;border:0}
  .pill{position:absolute;bottom:11px;height:32px;display:flex;align-items:center;padding:0 13px;border-radius:15px;background:${c.pill};border:1px solid ${c.edge};white-space:nowrap}
  #cap{left:50%;font-size:16px;font-weight:550;color:${c.ink}}
  #cap b{margin:0 10px 0 -7px;padding:3px 11px 4px;border-radius:11px;font-weight:650;background:${c.name}}
  #tag{right:24px;font-size:12px;color:${c.dim};height:24px;bottom:15px;padding:0 10px}
  #crew,#ring,.pill{pointer-events:none}
  .who{position:absolute;left:0;top:0;transform-origin:0 0;filter:drop-shadow(0 2px 5px rgba(0,0,0,.35))}
  .who b{position:absolute;left:15px;top:17px;padding:3px 8px 4px;border-radius:10px 10px 10px 3px;font-size:12px;line-height:1.2;font-weight:600;color:#fff;white-space:nowrap}
  #ring{position:absolute;border-radius:50%;border:2px solid #f3c25b}
</style><div id="stage"><div id="win"><div id="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div><div id="lens"><div id="world"><iframe id="app"></iframe></div><div id="ring"></div><div id="crew"></div></div></div><div class="pill" id="cap"></div><div class="pill" id="tag">Sample data</div></div>`; };

export function drawStage(st) {
  const el = id => document.getElementById(id), { cam } = st;
  el("world").style.transform = `translate(${cam.tx}px,${cam.ty}px) scale(${cam.s})`;
  const [, pageName = "", says] = /^(.+?): (.+)$/.exec(st.cap.text) ?? [, "", st.cap.text];
  el("cap").replaceChildren(...[["b", pageName], ["span", says]].filter(([, text]) => text).map(([tag, textContent]) => Object.assign(document.createElement(tag), { textContent })));
  el("cap").style.cssText = `opacity:${st.cap.a};transform:translate(-50%,${(1 - st.cap.a) * 6}px)`;
  const at = p => ({ x: cam.tx + p.x * cam.s, y: cam.ty + p.y * cam.s });
  const inWindow = p => ({ ...p, x: Math.min(p.x, el("lens").clientWidth - 24) });
  const people = [...st.seen.filter(f => f.who).map(f => ({ id: f.key, ...f.who, ...inWindow(at(f)), a: f.a, k: 1 })), ...(st.you.a > 0 ? [{ id: "you", name: st.you.label, tone: "#f3c25b", ink: "#1b1404", ...st.you, k: st.you.press ? 0.86 : 1.12 }] : [])];
  const crew = el("crew"), kept = new Set(people.map(p => `who-${p.id}`));
  for (const node of [...crew.children]) if (!kept.has(node.id)) node.remove();
  for (const p of people) {
    let node = el(`who-${p.id}`);
    if (!node) { node = document.createElement("div"); node.id = `who-${p.id}`; node.className = "who"; crew.append(node); }
    if (node.dataset.name !== p.name) { node.dataset.name = p.name; node.innerHTML = `<svg width="20" height="22" viewBox="0 0 20 22" style="position:absolute"><path d="M2 1.5 L2 17.2 L6.6 13.2 L9.7 19.9 L12.6 18.6 L9.6 12.1 L15.6 11.6 Z" fill="${p.id === "you" ? "#fff" : p.tone}" stroke="${p.id === "you" ? "#14161d" : "#fff"}" stroke-width="1.5" stroke-linejoin="round"/></svg><b style="background:${p.tone};color:${p.ink ?? "#fff"}">${p.name}</b>`; }
    node.style.opacity = p.a; node.style.transform = `translate(${p.x}px,${p.y}px) scale(${p.k})`;
    const name = node.querySelector("b"); name.style.left = `${Math.min(15, (el("lens").clientWidth - 8 - p.x) / p.k - name.offsetWidth)}px`;
  }
  const ring = el("ring");
  ring.style.cssText = st.ring ? `left:${st.ring.x - st.ring.r}px;top:${st.ring.y - st.ring.r}px;width:${2 * st.ring.r}px;height:${2 * st.ring.r}px;opacity:${st.ring.a}` : "display:none";
}

export function installFilmInBoardPage() {
  const ease = p => p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2, out = p => p >= 1 ? 1 : 1 - (1 - Math.max(0, p)) ** 3, clamp = p => Math.min(1, Math.max(0, p));
  const cards = () => [...document.querySelectorAll(".kan:not(.old) [data-task]")], columns = () => [...document.querySelectorAll(".kcol:not(.old)")];
  const shifts = new Map(), heights = new Map(), fliers = new Map();
  const clean = () => { for (const card of cards()) { card.style.transform = ""; card.style.opacity = ""; } for (const column of columns()) column.style.height = ""; };
  const box = node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const read = () => { clean(); return { cards: new Map(cards().map(card => [card.dataset.task, { ...box(card), html: card.outerHTML, column: card.closest(".kcol").dataset.column }])), columns: new Map(columns().map(column => [column.dataset.column, box(column).h])) }; };
  const layer = document.createElement("div");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:50";
  document.body.append(layer);
  let before = null, slide = null, veil = null;
  const face = html => { const node = document.createElement("div"); node.innerHTML = html; const card = node.firstElementChild; card.removeAttribute("data-task"); card.classList.remove("moved"); card.style.cssText = "position:absolute;left:0;top:0;width:100%;margin:0;box-sizing:border-box"; return card; };
  window.film = {
    before() { before = read(); },
    after(t, { fly = {}, settle = 0.5, still = false }) {
      const now = read();
      if (still) { shifts.clear(); heights.clear(); fliers.clear(); layer.replaceChildren(); return; }
      for (const [key, to] of now.cards) {
        const from = before.cards.get(key), flight = fly[key] ?? (from && from.html !== to.html && from.column === to.column && Math.abs(from.h - to.h) > 1 ? { flat: true, dur: 0.4, linger: 0, arc: 0 } : undefined);
        if (flight) {
          const start = flight.from ? { ...to, ...flight.from } : from ?? { ...to, y: to.y - 60 }, node = document.createElement("div"), a = face(from?.html ?? to.html), b = face(to.html);
          node.append(a, b); layer.append(node);
          fliers.get(key)?.node.remove();
          fliers.set(key, { key, t, dur: 1, ...flight, from: start, node, a, b, isNew: !from });
        } else if (from && (from.x !== to.x || from.y !== to.y)) shifts.set(key, [...shifts.get(key) ?? [], { dx: from.x - to.x, dy: from.y - to.y, t, dur: settle }]);
      }
      for (const [name, h] of now.columns) { const was = before.columns.get(name); if (was !== undefined && was !== h) heights.set(name, [...heights.get(name) ?? [], { d: was - h, t, dur: settle }]); }
      before = null;
    },
    dissolve(t, dur) { clean(); const old = document.querySelector(".app").cloneNode(true); old.style.cssText = "position:absolute;inset:0;z-index:40;pointer-events:none;background:var(--bg)"; old.inert = true; for (const card of old.querySelectorAll("[data-task]")) card.removeAttribute("data-task"); for (const kan of old.querySelectorAll(".kan, .kcol")) kan.classList.add("old"); document.body.append(old); veil = { t, dur, old }; },
    closePanel(t) { slide = { t, from: 0, to: 1 }; },
    draw(t) {
      clean();
      const live = new Map(cards().map(card => [card.dataset.task, card])), seen = [], places = new Map([...live].map(([key, card]) => [key, box(card)]));
      for (const [key, list] of shifts) {
        const left = list.filter(s => t < s.t + s.dur), card = live.get(key);
        if (!left.length) { shifts.delete(key); continue; }
        shifts.set(key, left);
        let dx = 0, dy = 0;
        for (const s of left) { const p = 1 - ease((t - s.t) / s.dur); dx += s.dx * p; dy += s.dy * p; }
        if (card) card.style.transform = `translate(${dx}px,${dy}px)`;
      }
      for (const column of columns()) {
        const left = (heights.get(column.dataset.column) ?? []).filter(s => t < s.t + s.dur);
        heights.set(column.dataset.column, left);
        const more = left.reduce((sum, s) => sum + s.d * (1 - ease((t - s.t) / s.dur)), 0), foot = column.querySelector(":scope > .kmore");
        if (left.length) column.style.height = `${box(column).h + more}px`;
        if (foot) foot.style.transform = more ? `translateY(${more}px)` : "";
      }
      for (const [key, f] of fliers) {
        const to = places.get(key), p = (t - f.t) / f.dur;
        if (!to || p >= 1) {
          if (p >= 1 + (f.linger ?? 0.35) / f.dur || !to) { f.node.remove(); fliers.delete(key); continue; }
          f.node.style.display = "none";
          const q = clamp((p - 1) * f.dur / (f.linger ?? 0.35));
          if (f.who) seen.push({ key, who: f.who, x: to.x + to.w * 0.9 + q * 10, y: to.y + to.h * 0.8 + q * 12, a: 1 - q });
          continue;
        }
        live.get(key).style.opacity = "0";
        const lift = f.flat ? 0 : ease(clamp(p / 0.16)) * (1 - ease(clamp((p - 0.86) / 0.14))), go = ease(clamp((p - 0.06) / 0.88)), arc = Math.sin(Math.PI * go);
        const x = f.from.x + (to.x - f.from.x) * go, y = f.from.y + (to.y - f.from.y) * go - arc * (f.arc ?? 34), h = f.from.h + (to.h - f.from.h) * go, swing = Math.sin(2 * Math.PI * clamp((p - 0.04) / 0.92));
        const glow = f.who ? lift : 0, tilt = (f.tilt ?? 5) * (arc * 0.75 + swing * 0.35) * Math.sign(to.x - f.from.x || 1);
        f.node.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${to.w}px;height:${h}px;border-radius:12px;overflow:hidden;background:var(--raised);box-shadow:0 0 0 ${2 * glow}px ${f.who?.tone},0 0 ${44 * glow}px ${f.who?.tone}66,0 ${26 * lift}px ${50 * lift}px rgba(0,0,0,${0.5 * lift}),0 ${5 * lift}px ${12 * lift}px rgba(0,0,0,${0.35 * lift});transform:${f.flat ? "none" : `rotate(${tilt}deg) scale(${1 + 0.07 * lift})`};opacity:${f.isNew ? out(p / 0.2) : 1}`;
        const mix = f.flat ? ease(p) : ease(clamp((p - 0.42) / 0.3));
        f.a.style.height = f.b.style.height = "100%"; f.b.style.opacity = mix;
        if (f.who) { const near = out(clamp(p / 0.12)); seen.push({ key, who: f.who, x: x + to.w * 0.9 + (1 - near) * 22, y: y + h * 0.8 + (1 - near) * 26, a: near }); }
      }
      if (veil?.old.isConnected) { const p = (t - veil.t) / veil.dur; veil.old.style.opacity = 1 - ease(p); if (p >= 1) { veil.old.remove(); veil = null; } }
      const panel = document.querySelector("dialog.panel");
      if (!panel) slide = null; else {
        slide ??= { t, from: 1, to: 0 };
        const p = ease((t - slide.t) / 0.42), x = slide.from + (slide.to - slide.from) * p;
        panel.style.transform = x ? `translateX(${x * 106}%)` : ""; panel.style.setProperty("--dim", 1 - x);
      }
      return { text: document.body.innerText, fliers: seen };
    },
  };
}

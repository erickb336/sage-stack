const PARTS = "section, dialog, main, [data-home]", CONTROLS = "a[href], button, input, textarea, select, summary";
let last = null, parts = [];
const usable = el => el.isConnected && !el.disabled && el.getClientRects().length > 0;
addEventListener("focusin", ({ target }) => {
  last = target; parts = [];
  for (let part = target.closest(PARTS); part; part = part.parentElement.closest(PARTS)) {
    const controls = [...part.querySelectorAll(CONTROLS)], at = controls.indexOf(target);
    parts.push({ part, near: part.matches("main") ? controls.slice(at + 1) : [...controls.slice(at + 1), ...controls.slice(0, Math.max(at, 0)).reverse()] });
  }
});
addEventListener("mousedown", ({ target }) => { if (!target.closest(CONTROLS)) last = null; });
const homeOf = part => !part.matches("[data-home]") ? null : part.dataset.home ? document.querySelector(part.dataset.home) : part.isConnected ? part.querySelector("[tabindex='-1']") ?? part : null;
const headingOf = part => { const heading = part.isConnected && part.querySelector("h1, h2, h3"); if (heading) heading.tabIndex = -1; return heading; };
const next = near => { const control = near.find(usable); return control && (control.closest("[data-nav]") ?? control); };
const placeIn = ({ part, near }) => homeOf(part) || next(near) || headingOf(part);
new MutationObserver(() => {
  if (!last || last.isConnected && !last.disabled || ![document.body, last].includes(document.activeElement)) return;
  const { task } = last.dataset, place = task && document.querySelector(`.main [data-task="${CSS.escape(task)}"][data-nav]`) || parts.map(placeIn).find(Boolean) || document.querySelector("h1");
  last = null;
  place.focus({ preventScroll: true });
}).observe(document.body, { subtree: true, childList: true, attributeFilter: ["disabled"] });

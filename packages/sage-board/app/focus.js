let last = null, homes = [];
addEventListener("focusin", event => {
  last = event.target; homes = [];
  for (let home = last.closest("[data-home]"); home; home = home.parentElement.closest("[data-home]")) homes.push(home);
});
const placeIn = home => home.isConnected && home.matches("dialog, [data-home='']") ? home.querySelector("[tabindex='-1']") ?? home : home.dataset.home ? document.querySelector(home.dataset.home) : null;
new MutationObserver(() => {
  if (!last || last.isConnected && !last.disabled || ![document.body, last].includes(document.activeElement)) return;
  const place = homes.map(placeIn).find(Boolean) ?? document.getElementById("main");
  last = null;
  place?.focus({ preventScroll: true });
}).observe(document.body, { subtree: true, childList: true, attributeFilter: ["disabled"] });

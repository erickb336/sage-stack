import { useEffect, useMemo, useRef, useState } from "react";
import { DESIGN, linkTo, listLink, movedTo, opened, pageOf, withOpen } from "./address.js";
import { rowOf, selectRow } from "./keys.jsx";
import { holdPlace, openedFrom } from "./panel.js";

const note = more => history.replaceState({ ...history.state, ...more }, "");
function pageHere() {
  const moved = movedTo(location.hash);
  if (moved) history.replaceState(history.state, "", moved);
  return pageOf(location.hash);
}
const PLACE = "board-place";
const keepPlace = () => { try { sessionStorage.setItem(PLACE, JSON.stringify([location.hash, scrollY])); } catch {} };
function placeBeforeReload() { try { const [hash, place] = JSON.parse(sessionStorage.getItem(PLACE)); return hash === location.hash ? place : undefined; } catch { return undefined; } }
const baseOf = hash => { const { path, project, view } = pageOf(hash); return listLink(path, project, view); };
const linksTo = href => [...document.querySelectorAll("a[href]")].filter(link => link.getAttribute("href") === href);
const plainClick = event => !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
const opensOver = (link, here) => { const to = pageOf(link.getAttribute("href")); return !!to.open && (link.matches(':is([href^="#work?open="], [href^="#agents?view=guides&open="]):not(.pillopt)') || to.path === "needs" && (here.path === "needs" || to.open !== DESIGN)); };
const trail = () => history.state?.trail ?? [];
export const openedBefore = () => trail().at(-1);
const placeOf = open => { const { task, guide } = opened(open); return task ?? guide ?? open; }, samePlace = (one, other) => placeOf(one) === placeOf(other);

const rowLeadingTo = from => rowOf([...document.querySelectorAll(".main [data-nav][href]")].filter(row => [from, from.split("&")[0]].includes(row.getAttribute("href"))).sort((a, b) => b.getAttribute("href").length - a.getAttribute("href").length)[0]);

function themeOfFile(event) {
  const link = event.target.closest?.('a[href^="/read/"]');
  if (!link) return;
  const url = new URL(link.href);
  if (document.documentElement.dataset.theme === "light") url.searchParams.set("theme", "light"); else url.searchParams.delete("theme");
  link.href = `${url.pathname}${url.search}${url.hash}`;
}

export function usePage(ready) {
  const [page, setPage] = useState(pageHere), places = useRef(new Map()), beforeJump = useRef(null), shown = useRef(null), last = useRef(null);
  const side = useMemo(() => {
    const show = () => { holdPlace(); setPage(pageHere); };
    const go = (hash, state = history.state) => { history.replaceState(state, "", hash); show(); };
    const over = hash => { history.pushState({ trail: [...trail(), pageOf(location.hash).open] }, "", hash); show(); };
    const swap = open => go(withOpen(location.hash, open), { ...history.state, panel: undefined });
    const base = () => go(withOpen(location.hash), { ...history.state, trail: undefined });
    const back = (steps, orElse) => { const to = window.navigation?.entries()[navigation.currentEntry.index - steps]; if (to) navigation.traverseTo(to.key); else orElse(); };
    return { show, over, open: key => over(withOpen(location.hash, key)), swap, up: key => openedBefore() === key ? back(1, () => swap(key)) : swap(key), move: hash => go(hash, null), close: () => trail()[0] === null ? back(trail().length, base) : base() };
  }, []);
  useEffect(() => {
    history.scrollRestoration = "manual";
    const changed = () => {
      const from = pageOf(shown.current ?? location.hash), next = pageOf(movedTo(location.hash) ?? location.hash);
      if (next.path !== from.path && typeof history.state?.focus !== "string") scrollTo(0, 0);
      side.show();
    };
    const placeOfShownPage = () => { if (shown.current === location.hash) places.current.set(baseOf(location.hash), scrollY); };
    const follow = event => {
      const link = event.target.closest?.('a[href^="#"], a[href^="/read/"]');
      if (!link || !plainClick(event) || link.target === "_blank") return;
      if (event.detail > 1) return event.preventDefault();
      const href = link.getAttribute("href"), here = pageOf(location.hash), panel = link.closest("dialog"), jumped = !!panel?.matches(".jump");
      const from = jumped ? openedFrom() : link, under = from.closest("dialog"), focus = from.getAttribute("href"), place = { focus, nth: linksTo(focus).indexOf(from) };
      note({ scroll: scrollY, ...under ? { panel: { scroll: under.scrollTop, ...place } } : { ...place, jumped } });
      if (jumped && !under) beforeJump.current = from;
      if (!opensOver(link, here)) return;
      event.preventDefault();
      const { open, q } = pageOf(href);
      if (open === here.open) return;
      if (here.open && !panel) side.swap(open); else side.over(q && here.path === "needs" ? href : withOpen(location.hash, open));
    };
    const opens = ["click", "auxclick", "contextmenu"];
    addEventListener("hashchange", changed); addEventListener("scroll", placeOfShownPage, { passive: true }); addEventListener("pagehide", keepPlace); document.addEventListener("click", follow, true);
    for (const name of opens) document.addEventListener(name, themeOfFile, true);
    return () => {
      removeEventListener("hashchange", changed); removeEventListener("scroll", placeOfShownPage); removeEventListener("pagehide", keepPlace); document.removeEventListener("click", follow, true);
      for (const name of opens) document.removeEventListener(name, themeOfFile, true);
    };
  }, [side]);
  useEffect(() => {
    const kept = history.state, from = last.current, base = baseOf(location.hash), place = from ? kept?.scroll : placeBeforeReload() ?? kept?.scroll;
    shown.current = location.hash;
    if (!ready) return;
    last.current = { base, hash: location.hash, open: trail()[1] ?? page.open };
    if (from?.base === base) {
      if (!from.open || page.open) return;
      const link = linksTo(kept?.focus)[kept?.nth];
      if (kept?.jumped) { scrollTo(0, kept.scroll); return [beforeJump.current, link, document.getElementById("main")].find(place => place?.getClientRects().length).focus({ preventScroll: true }); }
      const came = kept?.focus && pageOf(kept.focus).open, back = came && samePlace(came, from.open) && link;
      (back || [from.open, opened(from.open).task].filter(Boolean).flatMap(open => linksTo(linkTo(open))).find(link => link.getClientRects().length))?.focus({ preventScroll: true });
    } else if (typeof kept?.focus === "string") {
      scrollTo(0, place);
      if (page.open) return;
      const link = linksTo(kept.focus)[kept.nth];
      link?.focus({ preventScroll: true }); rowOf(link)?.classList.add("came");
    } else if (typeof place === "number") scrollTo(0, place);
    else if (from && rowLeadingTo(from.hash)) {
      if (places.current.has(base)) scrollTo(0, places.current.get(base));
      selectRow(rowLeadingTo(from.hash), true);
    }
  }, [page, ready]);
  return [page, side];
}

import { useEffect, useMemo, useRef, useState } from "react";
import { movedTo, pageOf, withOpen, workLink } from "./address.js";
import { rowOf, selectRow } from "./keys.jsx";

const note = more => history.replaceState({ ...history.state, ...more }, "");
function pageHere() {
  const moved = movedTo(location.hash);
  if (moved) history.replaceState(history.state, "", moved);
  const page = pageOf(location.hash);
  return page.list ? page : { ...page, project: history.state?.project ?? null };
}
const baseOf = hash => pageOf(hash).list ? withOpen(hash) : hash;
const linksTo = href => [...document.querySelectorAll("a[href]")].filter(link => link.getAttribute("href") === href);
const plainClick = event => !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
const PANEL_LINK = 'a[href^="#work?open="]:not(.pillopt)';

const rowLeadingTo = from => rowOf([...document.querySelectorAll(".main [data-nav][href]")].filter(row => [from, from.split("&")[0]].includes(row.getAttribute("href"))).sort((a, b) => b.getAttribute("href").length - a.getAttribute("href").length)[0]);

function themeOfFile(event) {
  const link = event.target.closest?.('a[href^="/read/"]');
  if (!link) return;
  const url = new URL(link.href);
  if (document.documentElement.dataset.theme === "light") url.searchParams.set("theme", "light"); else url.searchParams.delete("theme");
  link.href = `${url.pathname}${url.search}${url.hash}`;
}

export function usePage(ready) {
  const [page, setPage] = useState(pageHere), places = useRef(new Map()), shown = useRef(null), last = useRef(null);
  const side = useMemo(() => {
    const go = (open, fresh) => {
      const hash = withOpen(location.hash, open);
      if (fresh) history.pushState({ depth: (history.state?.depth ?? 0) + 1 }, "", hash); else history.replaceState(history.state, "", hash);
      setPage(pageHere);
    };
    return { open: key => go(key, true), swap: key => go(key, false), close: () => history.state?.depth ? history.go(-history.state.depth) : go(null, false) };
  }, []);
  useEffect(() => {
    history.scrollRestoration = "manual";
    const changed = () => {
      const from = pageOf(shown.current ?? location.hash), next = pageOf(movedTo(location.hash) ?? location.hash);
      if (!next.list && history.state?.project === undefined) note({ project: from.project });
      if (next.path !== from.path && typeof history.state?.focus !== "string") scrollTo(0, 0);
      setPage(pageHere);
    };
    const placeOfShownPage = () => { if (shown.current === location.hash) places.current.set(baseOf(location.hash), scrollY); };
    const keepPlace = () => note({ scroll: scrollY });
    const follow = event => {
      const link = event.target.closest?.('a[href^="#"], a[href^="/read/"]');
      if (!link || !plainClick(event) || link.target === "_blank") return;
      const href = link.getAttribute("href"), here = pageOf(location.hash), beside = !!link.closest("dialog");
      if (!beside) note({ scroll: scrollY, focus: href, nth: linksTo(href).indexOf(link) });
      if (!here.list || !link.matches(PANEL_LINK)) return;
      event.preventDefault();
      side[here.open && !beside ? "swap" : "open"](pageOf(href).open);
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
    const kept = history.state, from = last.current, base = baseOf(location.hash);
    shown.current = location.hash;
    if (!ready) return;
    last.current = { base, hash: location.hash, open: page.open };
    if (from?.base === base) {
      if (from.open && !page.open) linksTo(workLink({ open: from.open })).find(link => link.getClientRects().length)?.focus({ preventScroll: true });
    } else if (page.path === "task") return;
    else if (typeof kept?.focus === "string") {
      scrollTo(0, kept.scroll);
      if (page.open) return;
      const link = linksTo(kept.focus)[kept.nth];
      link?.focus({ preventScroll: true }); rowOf(link)?.classList.add("came");
    } else if (typeof kept?.scroll === "number") scrollTo(0, kept.scroll);
    else if (from && rowLeadingTo(from.hash)) {
      if (places.current.has(base)) scrollTo(0, places.current.get(base));
      selectRow(rowLeadingTo(from.hash), true);
    }
  }, [page, ready]);
  return [page, side];
}

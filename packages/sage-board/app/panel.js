import { useLayoutEffect, useSyncExternalStore } from "react";
import { pageOf } from "./address.js";

let open = null, from = null;
const listeners = new Set();
export const openedFrom = () => from;
export const openPanel = (name, key = null) => { if (name && !open) from = document.activeElement; open = name && { name, key }; listeners.forEach(fn => fn()); };
export const closePanel = () => openPanel(null);
export const usePanel = () => useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => open);
let held = null;
const openRow = () => { const { open } = pageOf(location.hash), row = open && [...document.querySelectorAll(".main [data-nav][href]")].find(row => pageOf(row.getAttribute("href")).open === open); return row || document.querySelector(".main [data-nav][aria-current]"); };
export const holdPlace = () => { const row = openRow(); held = row && { row, top: row.getBoundingClientRect().top }; };
export function useHeldPlace(page) {
  useLayoutEffect(() => {
    const { row, top } = held ?? {};
    held = null;
    if (!row?.isConnected) return;
    scrollBy(0, row.getBoundingClientRect().top - top);
    if (page.open) row.scrollIntoView({ block: "nearest" });
  }, [page]);
}
export const MAC = /Mac|iP/.test(navigator.platform), MOD = MAC ? "⌘" : "Ctrl ";

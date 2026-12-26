import { useSyncExternalStore } from "react";

let open = null;
const listeners = new Set();
export const openPanel = (name, key = null) => { open = name && { name, key }; listeners.forEach(fn => fn()); };
export const closePanel = () => openPanel(null);
export const usePanel = () => useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => open);
export const MAC = /Mac|iP/.test(navigator.platform), MOD = MAC ? "⌘" : "Ctrl ";

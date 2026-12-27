export function countRowRenders() {
  const FUNCTION = 0, SIMPLE_MEMO = 15, HOST = 5, IDS = ["data-run", "data-need", "data-answered", "data-milestone", "data-task", "data-guide", "data-project"];
  const last = new WeakMap();
  window.boardCommits = [];
  window.boardRecords = new Map();
  const idOf = node => {
    if (!(node instanceof Element)) return null;
    const own = IDS.find(name => node.hasAttribute(name));
    if (own) return `${own.slice(5)} ${node.getAttribute(own)}${own === "data-run" && node.hasAttribute("data-task") ? ` ${node.getAttribute("data-task")}` : ""}`;
    const link = node.tagName === "LI" ? node.querySelector(":scope > a[data-task]") : null;
    return link ? `task ${link.getAttribute("data-task")}` : null;
  };
  const commit = root => {
    const rendered = [], records = new Map();
    for (let fiber = root.current; fiber;) {
      if ((fiber.tag === FUNCTION || fiber.tag === SIMPLE_MEMO) && fiber.child?.tag === HOST) {
        const id = idOf(fiber.child.stateNode);
        if (id) {
          const seen = last.get(fiber) ?? (fiber.alternate && last.get(fiber.alternate));
          if (!seen || seen.props !== fiber.memoizedProps || seen.state !== fiber.memoizedState) rendered.push(id);
          const now = { props: fiber.memoizedProps, state: fiber.memoizedState };
          last.set(fiber, now); if (fiber.alternate) last.set(fiber.alternate, now);
          records.set(id, Object.values(fiber.memoizedProps).find(value => value && typeof value === "object" && !Array.isArray(value) && !("$$typeof" in value)));
        }
      }
      if (fiber.child) { fiber = fiber.child; continue; }
      while (fiber && !fiber.sibling) fiber = fiber.return;
      fiber = fiber?.sibling;
    }
    window.boardRecords = records;
    window.boardCommits.push({ rows: records.size, rendered });
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject() { return 1; }, checkDCE() {},
    onCommitFiberRoot(id, root) { commit(root); }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {},
  };
}

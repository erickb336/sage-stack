import { useLayoutEffect, useRef } from "react";

const isOutside = ({ target, clientX: x, clientY: y }) => { const { left, right, top, bottom } = target.getBoundingClientRect(); return x < left || x > right || y < top || y > bottom; };
export function Dialog({ beside = false, look = "", label, home, onClose, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const box = dialog.current;
    beside ? box.show() : box.showModal();
    return () => box.close();
  }, [beside]);
  return (
    <dialog className={`panel ${look}`} data-home={home} ref={dialog} aria-labelledby={label} onClose={() => dialog.current && !dialog.current.open && onClose()} onClick={event => { if (event.detail < 2 && event.target === dialog.current && isOutside(event)) onClose(); }}>{children}</dialog>
  );
}

import { useLayoutEffect, useRef } from "react";

export function Dialog({ beside = false, look = "", label, home, onClose, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const box = dialog.current;
    beside ? box.show() : box.showModal();
    return () => box.close();
  }, [beside]);
  return (
    <dialog className={`panel ${look}`} data-home={home} ref={dialog} aria-labelledby={label} onClose={() => dialog.current && !dialog.current.open && onClose()} onClick={event => { if (event.target === dialog.current) onClose(); }}>{children}</dialog>
  );
}

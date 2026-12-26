const Svg = ({ children, className = "ico" }) => <svg className={className} viewBox="0 0 16 16" aria-hidden="true" focusable="false">{children}</svg>;
export const AlertIcon = () => <Svg><path d="M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5v.01" /></Svg>;

const LINES = {
  now: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  needs: <path d="M5 5h14v10H9l-4 4z" />,
  work: <><rect x="4" y="5" width="4.5" height="14" rx="1.5" /><rect x="10" y="5" width="4.5" height="9" rx="1.5" /><rect x="16" y="5" width="4.5" height="12" rx="1.5" /></>,
  agents: <><circle cx="12" cy="7" r="3" /><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /></>,
  results: <path d="M5 12l5 5 9-10" />,
  menu: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  find: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>,
  file: <path d="M7 4h7l4 4v12H7zM14 4v4h4" />,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};
export const Icon = ({ name }) => <svg className="line-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{LINES[name]}</svg>;

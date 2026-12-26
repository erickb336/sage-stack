const Svg = ({ children, className = "ico" }) => <svg className={className} viewBox="0 0 16 16" aria-hidden="true" focusable="false">{children}</svg>;
export const AlertIcon = () => <Svg><path d="M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5v.01" /></Svg>;

const LINES = {
  now: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  needs: <path d="M5 5h14v10H9l-4 4z" />,
  work: <><rect x="4" y="5" width="4.5" height="14" rx="1.5" /><rect x="10" y="5" width="4.5" height="9" rx="1.5" /><rect x="16" y="5" width="4.5" height="12" rx="1.5" /></>,
  agents: <><circle cx="12" cy="7" r="3" /><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /></>,
  results: <path d="M5 12l5 5 9-10" />,
  menu: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};
export const Icon = ({ name }) => <svg className="line-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{LINES[name]}</svg>;

const GROUP_MARKS = {
  need: <><circle cx="8" cy="8" r="6" /><path d="M8 4.8v3.7M8 11v.01" /></>,
  review: <><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.4" /></>,
  repair: <path d="M10.6 2.2a3.2 3.2 0 00-3.3 4.4L2.4 11.5a1.5 1.5 0 002.1 2.1l4.9-4.9a3.2 3.2 0 004.4-3.3l-1.9 1.9-1.9-.3-.3-1.9z" />,
  build: <><rect x="2.5" y="8.5" width="11" height="5" rx="1" /><path d="M5 8.5v-3h6v3M8 5.5V2.5" /></>,
  ready: <><circle cx="8" cy="8" r="6" /><path d="M5.6 8.1l1.7 1.7 3.2-3.5" /></>,
  wait: <><circle cx="8" cy="8" r="6" /><path d="M6.5 5.6v4.8M9.5 5.6v4.8" /></>,
  merged: <><circle cx="4.5" cy="3.5" r="1.5" /><circle cx="4.5" cy="12.5" r="1.5" /><circle cx="11.5" cy="9" r="1.5" /><path d="M4.5 5v6M4.5 5c0 3 3 4 5.5 4" /></>,
};
export const GroupIcon = ({ group }) => <Svg className={`ico grp ${group}`}>{GROUP_MARKS[group]}</Svg>;

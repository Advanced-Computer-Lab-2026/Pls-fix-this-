// Small stroke icon set, so no icon library is needed. 20px, inherits currentColor.
const PATHS = {
  students: 'M3 8l7-4 7 4-7 4-7-4z M6 10v4c1.5 1.3 2.8 2 4 2s2.5-.7 4-2v-4',
  advisors: 'M7 9a3 3 0 100-6 3 3 0 000 6z M2 17c0-3 2.2-5 5-5s5 2 5 5 M14 4.5a2.5 2.5 0 010 5 M15 12c1.8.4 3 2.1 3 5',
  accounts: 'M10 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7z M3 17.5c.8-3.4 3.6-5 7-5s6.2 1.6 7 5',
  profile: 'M4 3h12v14H4z M10 9a2.2 2.2 0 100-4.4A2.2 2.2 0 0010 9z M7 13.5c.6-1.4 1.7-2 3-2s2.4.6 3 2',
  notifications: 'M5 14V9a5 5 0 0110 0v5l1.5 2h-13L5 14z M8.5 18a1.6 1.6 0 003 0',
  wallet: 'M3 6h13a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V6z M3 6l10-3v3 M13 11.5h4',
  advisor: 'M10 9a3 3 0 100-6 3 3 0 000 6z M4 17c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5 M10 12.5v2.5',
  terms: 'M4 5h12v11H4z M4 8.5h12 M7 3v3 M13 3v3',
  courses: 'M4 4h9a3 3 0 013 3v10H7a3 3 0 01-3-3V4z M4 14a3 3 0 013-3h9 M8 7.5h4',
  offerings: 'M3 7l7-3.5L17 7l-7 3.5L3 7z M3 10.5l7 3.5 7-3.5 M3 14l7 3.5 7-3.5',
  templates: 'M3 4h14v12H3z M3 8h14 M8 8v8 M12.5 8v8',
  assign: 'M8 9a3 3 0 100-6 3 3 0 000 6z M2.5 17c0-3 2.4-5 5.5-5 1 0 2 .2 2.8.6 M15 11v6 M12 14h6',
  swap: 'M4 7h11 M12 4l3 3-3 3 M16 13H5 M8 10l-3 3 3 3',
  menu: 'M3 6h14 M3 10h14 M3 14h14',
  close: 'M5 5l10 10 M15 5L5 15',
  logout: 'M8 4H4v12h4 M12 6l4 4-4 4 M16 10H8',
  search: 'M9 15a6 6 0 100-12 6 6 0 000 12z M13.5 13.5L17 17',
  chevronLeft: 'M12 5l-5 5 5 5',
  chevronRight: 'M8 5l5 5-5 5',
  filter: 'M3 5h14 M6 10h8 M8.5 15h3',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  alert: 'M10 3l8 14H2L10 3z M10 8v4 M10 14.5v.5',
  info: 'M10 18a8 8 0 100-16 8 8 0 000 16z M10 9v5 M10 6v.5',
  download: 'M10 3v10 M6 9.5l4 4 4-4 M4 16.5h12',
  arrowUp: 'M10 16V4 M5.5 8.5L10 4l4.5 4.5',
  arrowDown: 'M10 4v12 M5.5 11.5L10 16l4.5-4.5',
  plus: 'M10 4v12 M4 10h12',
  history: 'M3.5 10a6.5 6.5 0 106.5-6.5 6.6 6.6 0 00-5 2.3 M4 3.5v3h3 M10 6.5V10l2.5 1.5',
  transcript: 'M5 3h7l3 3v11H5z M12 3v3h3 M7.5 9.5h5 M7.5 12.5h5',
  preferences: 'M4 6h7 M15 6h1 M4 14h1 M9 14h7 M13 4v4 M7 12v4',
  undo: 'M7 5L3.5 8.5 7 12 M3.5 8.5H12a4.5 4.5 0 010 9H9',
  trash: 'M3.5 5.5h13 M8 5.5V3.5h4v2 M5 5.5l.8 11h8.4l.8-11 M8.5 9v5 M11.5 9v5',
  power: 'M10 3v6 M6 5.5a6 6 0 108 0',
  home: 'M3 9l7-6 7 6 M5 7.5V17h10V7.5 M8.5 17v-4.5h3V17',
  calendar: 'M4 5h12v11H4z M4 8.5h12 M7 3v3 M13 3v3 M7 11.5h2 M11 11.5h2 M7 14h2',
  advising: 'M3 4.5h9v6.5H7l-3 2.5v-2.5H3z M14 8h3v6h-1v2l-2.5-2H9.5v-1.5',
};

export function Icon({ name, size = 20, className, title }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      <path d={d} />
    </svg>
  );
}

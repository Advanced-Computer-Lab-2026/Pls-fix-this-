// A term's dates on a calendar (reqs 16-17): only the months something happens in, weeks starting
// on Saturday, each day coloured by what it is. Months far apart are separated by a note ("4 years
// later"). focus: one kind ('term' | 'teaching' | 'registration' | 'advising' | 'swap') colours only
// that item's days (every month stays); null colours everything. Shared by the new, edit and view screens.
//   dates: { startDate, endDate, teachingStartDate, teachingEndDate, registrationStartDate,
//            registrationEndDate, advisingDeadline, swapDeadline } as 'YYYY-MM-DD' (any may be empty)
import { toDateInput } from '../../lib/forms.js';

const WEEKDAYS = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// What the calendar can show, in the order they are listed
export const TERM_ITEMS = [
  { kind: 'term', title: 'Term', from: 'startDate', to: 'endDate' },
  { kind: 'teaching', title: 'Teaching', from: 'teachingStartDate', to: 'teachingEndDate' },
  { kind: 'registration', title: 'Registration', from: 'registrationStartDate', to: 'registrationEndDate' },
  { kind: 'advising', title: 'Advising deadline', on: 'advisingDeadline' },
  { kind: 'swap', title: 'Swap deadline', on: 'swapDeadline' },
];

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const inRange = (day, from, to) => Boolean(DATE.test(from ?? '') && DATE.test(to ?? '') && day >= from && day <= to);
const monthIndex = (date) => {
  const [y, m] = date.split('-').map(Number);
  return y * 12 + (m - 1);
};

// The term's dates as 'YYYY-MM-DD' (a date from the server comes as a full ISO string)
export function termDates(term) {
  const keys = TERM_ITEMS.flatMap((item) => (item.on ? [item.on] : [item.from, item.to]));
  return Object.fromEntries(keys.map((key) => [key, toDateInput(term?.[key])]));
}

// The strong colour of each item's own days (a start, an end or a deadline)
const POINT_COLORS = {
  term: 'var(--accent-500)',
  teaching: 'var(--term-teaching-strong)',
  registration: 'var(--blue-600)',
  advising: 'var(--tone-success-fg)',
  swap: 'var(--accent-700)',
};

// The items whose own day this is, e.g. the term and teaching both starting on it
function pointsOn(day, d) {
  const points = [];
  for (const item of TERM_ITEMS) {
    if (item.on) {
      if (day === d[item.on]) points.push({ kind: item.kind, label: item.title });
      continue;
    }
    const [opens, closes] = item.kind === 'registration' ? ['opens', 'closes'] : ['starts', 'ends'];
    if (day === d[item.from]) points.push({ kind: item.kind, label: `${item.title} ${opens}` });
    else if (day === d[item.to]) points.push({ kind: item.kind, label: `${item.title} ${closes}` });
  }
  return points;
}

// A day two or more items share: split into their colours, e.g. half and half
function splitBackground(points) {
  const step = 100 / points.length;
  const stops = points.map((p, i) => `${POINT_COLORS[p.kind]} ${i * step}% ${(i + 1) * step}%`);
  return `linear-gradient(135deg, ${stops.join(', ')})`;
}

// What one day is: the strongest mark wins (start/end, a deadline, registration, teaching, term).
// With a focus, only that item is marked (the term's first and last day belong to the term).
// Without one, a day shared by two or more items' starts, ends or deadlines shows all their colours.
function dayKind(day, d, focus) {
  if (!focus) {
    const points = pointsOn(day, d);
    if (points.length >= 2) return { kind: 'split', label: points.map((p) => p.label).join(' · '), background: splitBackground(points) };
  }
  const show = (kind) => !focus || focus === kind;
  if (show('term') && (day === d.startDate || day === d.endDate)) return { kind: 'edge', label: day === d.startDate ? 'Term starts' : 'Term ends' };
  if (show('advising') && day === d.advisingDeadline) return { kind: 'advising', label: 'Advising deadline' };
  if (show('swap') && day === d.swapDeadline) return { kind: 'swap', label: 'Swap deadline' };
  if (show('registration') && inRange(day, d.registrationStartDate, d.registrationEndDate)) return { kind: 'registration', label: 'Registration' };
  if (show('teaching') && inRange(day, d.teachingStartDate, d.teachingEndDate)) return { kind: 'teaching', label: 'Teaching' };
  if (show('term') && inRange(day, d.startDate, d.endDate)) return { kind: 'term', label: 'Term' };
  return null;
}

// The months to show: every month an item covers, nothing in between (the same with a focus,
// so picking an item only changes which days are coloured)
function monthsOf(d) {
  const months = new Set();
  for (const item of TERM_ITEMS) {
    const from = item.on ? d[item.on] : d[item.from];
    const to = item.on ? d[item.on] : d[item.to];
    if (!DATE.test(from ?? '')) continue;
    const last = DATE.test(to ?? '') && to >= from ? monthIndex(to) : monthIndex(from);
    // a range longer than two years is a typo: only its first and last month
    if (last - monthIndex(from) > 24) {
      months.add(monthIndex(from));
      months.add(last);
    } else {
      for (let i = monthIndex(from); i <= last; i++) months.add(i);
    }
  }
  return [...months].sort((a, b) => a - b).map((i) => ({ y: Math.floor(i / 12), m: i % 12, index: i }));
}

// "3 months later", "4 years later"
function gapText(months) {
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} later`;
  const years = Math.round(months / 12);
  return `${years} year${years === 1 ? '' : 's'} later`;
}

export function TermCalendar({ dates, focus = null }) {
  const months = monthsOf(dates);
  if (!months.length) {
    return <p className="term-cal-empty text-callout text-secondary">Pick the term’s dates to see them on the calendar.</p>;
  }
  const blocks = [];
  months.forEach(({ y, m, index }, i) => {
    const previous = months[i - 1];
    if (previous && index - previous.index > 1) {
      blocks.push(
        <p key={`gap-${index}`} className="term-cal-gap text-footnote text-secondary">
          {gapText(index - previous.index - 1)}
        </p>
      );
    }
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    // Saturday first: JavaScript's Sunday (0) is the 2nd column, Saturday (6) the 1st
    const offset = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 1) % 7;
    blocks.push(
      <section key={`${y}-${m}`} className="term-cal-month" aria-label={`${MONTHS[m]} ${y}`}>
        <h3 className="term-cal-title">
          {MONTHS[m]} {y}
        </h3>
        <div className="term-cal-grid">
          {WEEKDAYS.map((w) => (
            <span key={w} className="term-cal-weekday" aria-hidden="true">
              {w}
            </span>
          ))}
          {Array.from({ length: offset }, (_, k) => (
            <span key={`pad-${k}`} />
          ))}
          {Array.from({ length: days }, (_, k) => {
            const day = iso(y, m, k + 1);
            const mark = dayKind(day, dates, focus);
            return (
              <span
                key={day}
                className={`term-cal-day${mark ? ` is-${mark.kind}` : ''}`}
                style={mark?.background ? { background: mark.background } : undefined}
                title={mark ? `${mark.label} · ${day}` : undefined}
              >
                {k + 1}
              </span>
            );
          })}
        </div>
      </section>
    );
  });
  return <div className="term-cal">{blocks}</div>;
}

// The key beside the dates: what each colour means
export function LegendMark({ kind }) {
  return <span className={`term-legend-mark is-${kind}`} aria-hidden="true" />;
}

// Above the calendar: what it shows, and a way back to everything when one item is picked
export function CalendarCaption({ focus, onClear }) {
  const item = TERM_ITEMS.find((i) => i.kind === focus);
  return (
    <div className="term-cal-caption">
      <span className="text-footnote text-secondary">
        {item ? (
          <>
            Showing only <strong>{item.title.toLowerCase()}</strong>
          </>
        ) : (
          'Click a date group on the left to show only its days'
        )}
      </span>
      {item && (
        <button type="button" className="term-cal-clear" onClick={onClear}>
          Show all
        </button>
      )}
    </div>
  );
}

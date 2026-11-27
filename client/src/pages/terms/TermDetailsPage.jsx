// One academic term and every one of its dates, as a timeline (past ones faded, the next one
// marked). Every role can open it (all roles may read terms); administrators also get "Edit term".
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Panel, Skeleton } from '../../components/ui';
import { CalendarCaption, LegendMark, TermCalendar, termDates } from './TermCalendar.jsx';
import { teachingProgress } from '../home/homeRules.js';
import './terms.css';

// The term's dates in the editor's groups: a range (start, end) or a single deadline, with what it is for
const VIEW_ROWS = [
  { kind: 'term', title: 'Term', from: 'startDate', to: 'endDate', verbs: ['starts', 'ends'] },
  { kind: 'teaching', title: 'Teaching', from: 'teachingStartDate', to: 'teachingEndDate', verbs: ['starts', 'ends'] },
  { kind: 'registration', title: 'Registration', from: 'registrationStartDate', to: 'registrationEndDate', verbs: ['opens', 'closes'] },
  { kind: 'advising', title: 'Advising deadline', on: 'advisingDeadline', meaning: 'last day for preferences, draft changes and slot-change requests' },
  { kind: 'swap', title: 'Swap deadline', on: 'swapDeadline', meaning: 'last day for normal students to swap groups' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromToday = (value) => {
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.parse(`${String(value).slice(0, 10)}T00:00:00Z`) - start) / DAY_MS);
};
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const shortDate = (value, withYear) =>
  new Date(`${String(value).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });

// One row: the dates, and a line saying how long and where it stands
function describe(row, term) {
  if (row.on) {
    const n = daysFromToday(term[row.on]);
    return { when: shortDate(term[row.on], true), note: `${n < 0 ? 'passed' : inDays(n)} · ${row.meaning}`, next: n >= 0 ? n : null, past: n < 0 };
  }
  const from = term[row.from];
  const to = term[row.to];
  const weeks = Math.max(1, Math.ceil((Date.parse(to) - Date.parse(from)) / (7 * DAY_MS)));
  const toStart = daysFromToday(from);
  const toEnd = daysFromToday(to);
  const status = toStart > 0 ? `${row.verbs[0]} ${inDays(toStart)}` : toEnd >= 0 ? `under way · ${row.verbs[1]} ${inDays(toEnd)}` : 'over';
  return {
    when: `${shortDate(from, false)} – ${shortDate(to, true)}`,
    note: `${weeks} week${weeks === 1 ? '' : 's'} · ${status}`,
    next: toStart > 0 ? toStart : toEnd >= 0 ? toEnd : null,
    past: toEnd < 0,
  };
}

export function TermDetailsPage() {
  const { id } = useParams();
  const { user } = useSession();
  const [state, setState] = useState({ loading: true });
  // The calendar shows only this item when one is picked (null: everything)
  const [focus, setFocus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true });
    api
      .get(`/academic-terms/${id}`)
      .then(({ term }) => !cancelled && setState({ loading: false, term }))
      .catch((err) => !cancelled && setState({ loading: false, notFound: err?.status === 404 || err?.status === 400, failed: true }));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const back = { to: '/admin/terms', label: 'Back to terms' };

  if (state.loading) {
    return (
      <>
        <PageHeader title="Academic term" back={back} />
        <Panel title="Dates">
          <div className="term-timeline">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} width="70%" />
            ))}
          </div>
        </Panel>
      </>
    );
  }

  if (state.failed) {
    return (
      <>
        <PageHeader title="Academic term" back={back} />
        <Panel>
          <EmptyState icon="terms" title={state.notFound ? 'Term not found' : 'Couldn’t load this term'}>
            {state.notFound ? 'It may have been removed, or the link is wrong.' : 'Try reloading the page.'}
          </EmptyState>
        </Panel>
      </>
    );
  }

  const { term } = state;
  const teaching = teachingProgress(term);
  const weeks = teaching.totalWeeks;

  return (
    <>
      <PageHeader
        title={term.name}
        subtitle={`${formatDate(term.startDate)} – ${formatDate(term.endDate)} · ${weeks} teaching week${weeks === 1 ? '' : 's'}`}
        back={back}
        actions={
          user.role === 'administrator' && (
            <Button to={`/admin/terms/${term._id}`} variant="primary" icon="edit">
              Edit term
            </Button>
          )
        }
      />

      {/* The dates on the left, grouped like the calendar's colours; the whole term on the right */}
      <div className="term-editor">
        <div className="term-editor-body">
          <div className="term-editor-form term-view-list">
            {(() => {
              const rows = VIEW_ROWS.filter((row) => (row.on ? term[row.on] : term[row.from] && term[row.to])).map((row) => ({ row, ...describe(row, term) }));
              const soonest = Math.min(...rows.map((r) => r.next ?? Infinity));
              return rows.map(({ row, when, note, next, past }) => (
                <button
                  key={row.kind}
                  type="button"
                  className={`term-view-row${past ? ' is-past' : ''}${focus === row.kind ? ' is-focused' : ''}`}
                  aria-pressed={focus === row.kind}
                  onClick={() => setFocus((f) => (f === row.kind ? null : row.kind))}
                >
                  <LegendMark kind={row.kind} />
                  <span className="term-view-main">
                    <span className="term-view-head">
                      <span className="term-view-title">{row.title}</span>
                      {next != null && next === soonest && <Badge tone="accent">Next</Badge>}
                    </span>
                    <span className="term-view-when tabular">{when}</span>
                    <span className="text-footnote text-secondary">{note}</span>
                  </span>
                </button>
              ));
            })()}
          </div>
          <div className="term-editor-cal">
            <CalendarCaption focus={focus} onClear={() => setFocus(null)} />
            <TermCalendar dates={termDates(term)} focus={focus} />
          </div>
        </div>
      </div>
    </>
  );
}

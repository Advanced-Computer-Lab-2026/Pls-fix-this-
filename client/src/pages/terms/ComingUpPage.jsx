// Every date still ahead, in the current (or next) term and the one after it, as a timeline:
// what "View all" in the home page's "Coming up" card opens. Every role can open it.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, EmptyState, Panel, Skeleton } from '../../components/ui';
import { daysLeft, pickTerm, termAfter, upcomingDates } from '../home/homeRules.js';
import './terms.css';

export function ComingUpPage() {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let cancelled = false;
    api
      .get('/academic-terms')
      .then(({ terms }) => {
        if (cancelled) return;
        const picked = pickTerm(terms);
        const next = picked ? termAfter(terms, picked.term) : null;
        setState({ loading: false, picked, next, dates: picked ? upcomingDates(picked.term, next, new Date(), Infinity) : [] });
      })
      .catch(() => !cancelled && setState({ loading: false, failed: true }));
    return () => {
      cancelled = true;
    };
  }, []);

  const back = { to: '/', label: 'Home' };
  const subtitle = state.picked
    ? `Dates still ahead in ${state.picked.term.name}${state.next ? ` and ${state.next.name}` : ''}.`
    : undefined;

  return (
    <>
      <PageHeader title="Coming up" subtitle={subtitle} back={back} />
      <Panel>
        {state.loading ? (
          <div className="term-timeline">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} width="70%" />
            ))}
          </div>
        ) : state.failed ? (
          <EmptyState icon="terms" title="Couldn’t load the dates">
            Try reloading the page.
          </EmptyState>
        ) : state.dates.length === 0 ? (
          <EmptyState icon="terms" title="Nothing coming up">
            There are no upcoming dates in the current or next term.
          </EmptyState>
        ) : (
          <ol className="term-timeline">
            {state.dates.map((d, i) => (
              <li key={d.key} className={`term-date ${i === 0 ? 'is-next' : 'is-upcoming'}`}>
                <span className="term-date-marker" aria-hidden="true" />
                <span className="term-date-text">
                  <span className="term-date-label">{d.label}</span>
                  {d.termName && <span className="text-footnote text-secondary">{d.termName}</span>}
                </span>
                <span className="term-date-when">
                  <span className="tabular">{formatDate(d.date)}</span>
                  <span className="text-footnote text-secondary">{daysLeft(d.date)}</span>
                </span>
                {i === 0 && <Badge tone="accent">Next</Badge>}
              </li>
            ))}
          </ol>
        )}
      </Panel>
      {state.picked && (
        <p className="coming-up-terms text-callout text-secondary">
          See every date of a term:{' '}
          <Link to={`/terms/${state.picked.term._id}`}>{state.picked.term.name}</Link>
          {state.next && (
            <>
              {' · '}
              <Link to={`/terms/${state.next._id}`}>{state.next.name}</Link>
            </>
          )}
        </p>
      )}
    </>
  );
}

// One academic term and every one of its dates, as a timeline (past ones faded, the next one
// marked). Every role can open it (all roles may read terms); administrators also get "Edit term".
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Panel, Skeleton } from '../../components/ui';
import { daysLeft, teachingProgress, termTimeline } from '../home/homeRules.js';
import './terms.css';

export function TermDetailsPage() {
  const { id } = useParams();
  const { user } = useSession();
  const [state, setState] = useState({ loading: true });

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

  const back = { to: '/', label: 'Home' };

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
  const timeline = termTimeline(term);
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

      <Panel title="Dates" description="Every date of this term, in order.">
        <ol className="term-timeline">
          {timeline.map((d) => (
            <li key={d.key} className={`term-date is-${d.status}`}>
              <span className="term-date-marker" aria-hidden="true" />
              <span className="term-date-label">{d.label}</span>
              <span className="term-date-when">
                <span className="tabular">{formatDate(d.date)}</span>
                {d.status !== 'past' && <span className="text-footnote text-secondary">{daysLeft(d.date)}</span>}
              </span>
              {d.status === 'next' && <Badge tone="accent">Next</Badge>}
              {d.status === 'past' && <span className="visually-hidden">(passed)</span>}
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}

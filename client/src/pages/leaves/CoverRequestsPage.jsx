// Sprint 3: the cover requests an advisor received. Pending ones can be accepted (the first advisor to
// accept covers the students until the sick advisor is back) or declined; each shows the students'
// status report. The covers they hold now are listed too.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Skeleton, useToast } from '../../components/ui';
import { CoverFacts } from './LeaveParts.jsx';
import { HandoverReport, HandoverReportSkeleton } from './HandoverReport.jsx';
import './leaves.css';

const STATE = {
  pending: { label: 'Waiting for your answer', tone: 'warning' },
  accepted: { label: 'You cover them', tone: 'success' },
  declined: { label: 'You declined', tone: 'neutral' },
  closed: { label: 'Taken by another advisor', tone: 'neutral' },
};

function OfferCard({ offer, onAnswer, busy }) {
  const [open, setOpen] = useState(offer.myStatus === 'pending' || offer.coveredByMe);
  const ended = offer.leaveStatus === 'ended';
  const state = ended ? { label: 'Leave ended', tone: 'neutral' } : offer.myStatus === 'pending' && offer.coverAdvisor ? STATE.closed : STATE[offer.myStatus];
  const canAnswer = !ended && offer.myStatus === 'pending' && !offer.coverAdvisor;
  // The facts above the buttons need the report too, so hiding the students keeps it while they can answer
  const needsReport = open || canAnswer;
  const { data: report, loading } = useLoad(
    () => (needsReport ? api.get(`/advisor-leaves/${offer.leaveId}/report`).then((d) => d.report) : null),
    [needsReport]
  );
  return (
    <Panel
      title={`${offer.advisor.fullName}'s students`}
      description={`${offer.students.length} student${offer.students.length === 1 ? '' : 's'} · until ${formatDate(offer.expectedReturn)}`}
      actions={<Badge tone={state.tone}>{state.label}</Badge>}
    >
      <div className="stack-sm">
        {/* What they would be agreeing to, above the buttons */}
        {canAnswer && <CoverFacts offer={offer} report={report} />}
        {canAnswer && (
          <span className="inline">
            <Button variant="primary" loading={busy === 'accept'} disabled={Boolean(busy)} onClick={() => onAnswer('accept')}>
              Accept cover
            </Button>
            <Button variant="secondary" loading={busy === 'decline'} disabled={Boolean(busy)} onClick={() => onAnswer('decline')}>
              Decline
            </Button>
          </span>
        )}
        <div>
          <Button variant="plain" size="sm" onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide the students' : 'Show the students'}
          </Button>
        </div>
        {open && (loading || !report ? <HandoverReportSkeleton count={offer.students.length} /> : <HandoverReport report={report} />)}
      </div>
    </Panel>
  );
}

// While the requests load: cards shaped like a cover request
function OfferSkeleton() {
  return (
    <section className="panel" aria-hidden="true">
      <div className="panel-header offer-skeleton-head">
        <span className="handover-name">
          <Skeleton width="14rem" height="1.125rem" />
          <Skeleton width="9rem" height="0.75rem" />
        </span>
        <Skeleton width="8rem" height="1.25rem" radius="999px" />
      </div>
      <div className="panel-body stack-sm">
        <span className="inline">
          <Skeleton width="7.5rem" height="2.25rem" radius="var(--radius-md)" />
          <Skeleton width="5.5rem" height="2.25rem" radius="var(--radius-md)" />
        </span>
        <HandoverReportSkeleton count={2} />
      </div>
    </section>
  );
}

export function CoverRequestsPage() {
  const toast = useToast();
  const { data, error, reload } = useLoad(() => api.get('/advisor-leaves/offers').then((d) => d.offers), []);
  const [busy, setBusy] = useState({});
  const [answerError, setAnswerError] = useState('');

  async function answer(offer, choice) {
    setBusy((b) => ({ ...b, [offer.groupId]: choice }));
    setAnswerError('');
    try {
      await api.post(`/advisor-leaves/${offer.leaveId}/groups/${offer.groupId}/${choice}`);
      toast.success(choice === 'accept' ? `You now cover ${offer.advisor.fullName}'s students. They are in your Advising students list.` : 'Cover declined.');
    } catch (err) {
      setAnswerError(err.message);
    } finally {
      setBusy((b) => ({ ...b, [offer.groupId]: null }));
      reload();
    }
  }

  return (
    <>
      <PageHeader title="Cover requests" subtitle="Advisors on sick leave whose students you were asked to cover." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {answerError && <Notice tone="danger">{answerError}</Notice>}
      {!data ? (
        <div className="stack" aria-busy="true" aria-label="Loading your cover requests">
          <OfferSkeleton />
          <OfferSkeleton />
        </div>
      ) : data.length === 0 ? (
        <EmptyState icon="students" title="No cover requests" />
      ) : (
        <div className="stack">
          {data.map((offer) => (
            <OfferCard key={offer.groupId} offer={offer} busy={busy[offer.groupId]} onAnswer={(choice) => answer(offer, choice)} />
          ))}
        </div>
      )}
    </>
  );
}

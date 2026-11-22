// For the advising student: the requests their advisor submitted for them.
// Req 95: extra hours with their status and history (decision, then payment: awaiting payment choice,
// paid, deferred to the next installment, failed, cancelled, refunded).
// Req 115: exit exams with their status and the coordinator's response.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable, Notice, Panel, StatusBadge } from '../../components/ui';
import { ExtraHoursHistoryDialog, RequestHistory } from './RequestHistory.jsx';

export function MyRequestsPage() {
  const extra = useLoad(() => api.get('/extra-hours-requests/mine').then((d) => d.data ?? []), []);
  const exits = useLoad(() => api.get('/exit-exam-requests/mine').then((d) => d.data ?? []), []);
  const [historyOf, setHistoryOf] = useState(null);

  return (
    <>
      <PageHeader title="My requests" subtitle="Requests your advisor submitted for you, and what was decided." />
      <div className="stack">
        <Panel padded={false} title="Extra hours" description="Hours above your allowance. Select a request to see its history.">
          {extra.error && (
            <div className="panel-body">
              <Notice tone="danger">{extra.error.message}</Notice>
            </div>
          )}
          <DataTable
            label="Extra-hours requests"
            rows={extra.data ?? []}
            rowKey={(r) => r.id}
            loading={!extra.data && !extra.error}
            onRowClick={(r) => setHistoryOf(r.id)}
            empty={{ icon: 'hours', title: 'No extra-hours requests', text: 'If your advisor requests extra hours for you, they show here.' }}
            columns={[
              { key: 'term', header: 'Term', render: (r) => r.term?.name ?? '—' },
              { key: 'courses', header: 'Courses', render: (r) => (r.courses ?? []).map((c) => c.courseCode).join(', ') },
              { key: 'hours', header: 'Hours', align: 'end', render: (r) => r.requestedHours },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.currentStatus} /> },
              { key: 'submittedAt', header: 'Sent', render: (r) => formatDate(r.submittedAt) },
            ]}
          />
        </Panel>

        <Panel title="Exit exams" description="An exit exam can cover your one remaining failed course when it cannot be placed in a term.">
          {exits.error && <Notice tone="danger">{exits.error.message}</Notice>}
          {exits.data?.length === 0 && <p className="text-callout text-secondary">No exit-exam requests.</p>}
          <div className="stack">
            {(exits.data ?? []).map((r) => (
              <div key={r.id} className="stack">
                <div className="inline-between">
                  <strong>
                    {r.course.courseCode} · {r.course.courseName}
                  </strong>
                  <StatusBadge status={r.status} />
                </div>
                <p className="text-callout">
                  <span className="text-secondary">Why: </span>
                  {r.reasonLabel}. {r.explanation}
                </p>
                {r.coordinatorResponse ? (
                  <Notice tone={r.coordinatorResponse.decision === 'Approved' ? 'success' : 'warning'} title={`Coordinator’s response: ${r.coordinatorResponse.decision}`}>
                    {r.coordinatorResponse.note}
                    <span className="text-footnote text-secondary">
                      {' '}
                      — {r.coordinatorResponse.decidedBy?.fullName ?? 'Coordinator'}, {formatDateTime(r.coordinatorResponse.decidedAt)}
                    </span>
                  </Notice>
                ) : (
                  <p className="text-callout text-secondary">Waiting for a coordinator’s decision.</p>
                )}
                <RequestHistory entries={r.history} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
      {historyOf && <ExtraHoursHistoryDialog requestId={historyOf} onClose={() => setHistoryOf(null)} />}
    </>
  );
}

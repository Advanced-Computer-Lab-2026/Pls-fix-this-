// For the advising student: the requests their advisor submitted for them.
// Req 95: extra hours with their status and history (decision, then payment: awaiting payment choice,
// paid, deferred to the next installment, failed, cancelled, refunded).
// Req 115: exit exams with their status and the coordinator's response.
// The two lists are collapsible sections; one is open at a time (kept in the URL, so Back keeps it).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable, Icon, Notice, Panel, StatusBadge } from '../../components/ui';
import { ExpandChevron, ExtraHoursHistory, RequestHistory } from './RequestHistory.jsx';
import './requests.css';

export function MyRequestsPage() {
  const extra = useLoad(() => api.get('/extra-hours-requests/mine').then((d) => d.data ?? []), []);
  const exits = useLoad(() => api.get('/exit-exam-requests/mine').then((d) => d.data ?? []), []);
  const [historyOf, setHistoryOf] = useState(null);
  const [query, setQuery] = useQueryState();
  // Extra hours opens first; "none" means the student closed both
  const openSection = query.open ?? 'extra';
  const toggle = (id) => setQuery({ open: openSection === id ? 'none' : id === 'extra' ? '' : id });

  return (
    <>
      <PageHeader title="My requests" subtitle="Requests your advisor submitted for you, and what was decided." />
      <Panel padded={false}>
        <ul className="request-groups">
        <Section
          id="extra"
          title="Extra hours"
          description="Hours above your allowance. Select a request to open its history under it."
          count={extra.data?.length}
          open={openSection === 'extra'}
          onToggle={toggle}
          padded={false}
        >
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
            // Req 95: a request's history opens in place under it; clicking again closes it
            onRowClick={(r) => setHistoryOf((open) => (open === r.id ? null : r.id))}
            expandedKey={historyOf}
            renderExpanded={(r) => <ExtraHoursHistory requestId={r.id} />}
            empty={{ icon: 'hours', title: 'No extra-hours requests', text: 'If your advisor requests extra hours for you, they show here.' }}
            columns={[
              { key: 'open', header: <span className="visually-hidden">History</span>, width: '2.5rem', render: () => <ExpandChevron /> },
              { key: 'term', header: 'Term', render: (r) => r.term?.name ?? '—' },
              { key: 'courses', header: 'Courses', render: (r) => (r.courses ?? []).map((c) => c.courseCode).join(', ') },
              { key: 'hours', header: 'Hours', align: 'end', render: (r) => r.requestedHours },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.currentStatus} /> },
              { key: 'submittedAt', header: 'Sent', render: (r) => formatDate(r.submittedAt) },
            ]}
          />
        </Section>

        <Section
          id="exit"
          title="Exit exams"
          description="An exit exam can cover your one remaining failed course when it cannot be placed in a term."
          count={exits.data?.length}
          open={openSection === 'exit'}
          onToggle={toggle}
        >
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
                      · {r.coordinatorResponse.decidedBy?.fullName ?? 'Coordinator'}, {formatDateTime(r.coordinatorResponse.decidedAt)}
                    </span>
                  </Notice>
                ) : (
                  <p className="text-callout text-secondary">Waiting for a coordinator’s decision.</p>
                )}
                <RequestHistory entries={r.history} />
              </div>
            ))}
          </div>
        </Section>
        </ul>
      </Panel>
    </>
  );
}

// One request list: a row that opens in place, in the same style as Pending work's groups. The
// count sits on the right; an empty list is greyed out and can't be opened.
function Section({ id, title, description, count, open, onToggle, padded = true, children }) {
  const bodyId = `my-requests-${id}`;
  const empty = count === 0;
  return (
    <li className={`request-group${open && !empty ? ' is-open' : ''}`}>
      <button
        type="button"
        className="request-group-head"
        aria-expanded={open && !empty}
        aria-controls={bodyId}
        disabled={empty}
        onClick={() => onToggle(id)}
        data-testid={`section-${id}`}
      >
        <Icon name={open && !empty ? 'chevron-down' : 'chevron-right'} size={16} className="request-group-chevron" />
        <span className="request-group-title">
          <strong>{title}</strong>
          <span className="text-footnote text-secondary">{empty ? 'None right now' : description}</span>
        </span>
        <span className="request-group-count tabular">{count ?? ''}</span>
      </button>
      {open && !empty && (
        <div id={bodyId} className={`request-group-body${padded ? ' panel-body' : ''}`}>
          {children}
        </div>
      )}
    </li>
  );
}

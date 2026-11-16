// Reqs 84-87, 95: the coordinator's extra-hours requests: search by student ID, filters (term,
// advisor, decision, settlement), and one request with its eligibility, cost, history and decision.
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ClearFilters, DataTable, DescriptionList, FilterChips, FilterSelect, Icon, Notice, Pagination, Panel, SearchField, Skeleton, StatusBadge,
  Toolbar, useToast,
} from '../../components/ui';
import { DecisionDialog } from './DecisionDialog.jsx';
import '../advising/advising.css';

const PAGE_SIZE = 20;
const KEYS = ['studentId', 'termId', 'advisor', 'decision', 'settlementOption', 'settlementStatus'];
const SETTLEMENT = {
  awaiting_payment_choice: 'Awaiting payment choice',
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid',
  deferred: 'Deferred to next installment',
  failed: 'Payment failed',
  refunded: 'Refunded',
  deferred_cancelled: 'Cancelled',
  pay_now: 'Pay now',
  next_installment: 'Next installment',
  none: 'Not chosen yet',
};
const label = (v) => SETTLEMENT[v] ?? v;

export function ExtraHoursRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const criteria = { ...Object.fromEntries(KEYS.map((k) => [k, query[k]])), page, limit: PAGE_SIZE };
  const { data, loading, error } = useLoad(() => api.get('/extra-hours-requests', criteria), [JSON.stringify(criteria)]);
  const { data: options } = useLoad(() => api.get('/extra-hours-requests/filter-options').then((d) => d.data), []);
  const { data: terms } = useLoad(() => api.get('/academic-terms').then((d) => d.terms), []);
  const narrowed = KEYS.some((k) => query[k]);
  const total = data?.pagination?.total ?? 0;

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <span className="cell-two">
          <strong>{r.student?.fullName ?? '—'}</strong>
          <span className="tabular">{r.student?.studentId}</span>
        </span>
      ),
    },
    { key: 'term', header: 'Term', render: (r) => r.term?.name ?? '—' },
    { key: 'courses', header: 'Courses', render: (r) => r.courses.map((c) => c.courseCode).join(', ') },
    { key: 'hours', header: 'Hours', align: 'end', render: (r) => r.requestedHours },
    { key: 'eligible', header: 'Eligible', render: (r) => <Badge tone={r.eligibility?.eligible ? 'success' : 'danger'}>{r.eligibility?.eligible ? 'Yes' : 'No'}</Badge> },
    { key: 'advisor', header: 'Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
    { key: 'decision', header: 'Status', render: (r) => <StatusBadge status={r.settlementStatus ? label(r.settlementStatus) : r.decision} tone={r.settlementStatus === 'paid' ? 'success' : undefined} /> },
    { key: 'submittedAt', header: 'Sent', render: (r) => <span className="nowrap">{formatDateTime(r.submittedAt)}</span> },
  ];

  return (
    <>
      <PageHeader title="Extra-hours requests" subtitle={data ? `${total} ${total === 1 ? 'request' : 'requests'}${narrowed ? ' match' : ''}` : 'Advisors’ requests for hours above a student’s allowance.'} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.studentId ?? ''} onChange={(v) => setQuery({ studentId: v })} placeholder="Search by student ID" />
          <FilterChips>
            <FilterSelect label="Payment choice" value={query.settlementOption} onChange={(v) => setQuery({ settlementOption: v })} options={(options?.settlementOptions ?? []).map((d) => ({ value: d, label: label(d) }))} />
            <FilterSelect label="Payment" value={query.settlementStatus} onChange={(v) => setQuery({ settlementStatus: v })} options={(options?.settlementStatuses ?? []).map((d) => ({ value: d, label: label(d) }))} />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Extra-hours requests"
          columnFilters={{
            term: (
              <FilterSelect label="Term" value={query.termId} onChange={(v) => setQuery({ termId: v })} options={(terms ?? []).map((t) => ({ value: t._id, label: t.name }))} />
            ),
            advisor: (
              <FilterSelect label="Advisor" value={query.advisor} onChange={(v) => setQuery({ advisor: v })} options={(options?.advisors ?? []).map((a) => ({ value: a.id, label: a.fullName }))} />
            ),
            decision: (
              <FilterSelect label="Decision" value={query.decision} onChange={(v) => setQuery({ decision: v })} options={(options?.decisions ?? []).map((d) => ({ value: d, label: d }))} />
            ),
          }}
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          onRowClick={(r) => navigate(`/extra-hours/${r.id}`, { state: { fromList: location.search } })}
          empty={narrowed ? { icon: 'search', title: 'No requests match' } : { icon: 'hours', title: 'No extra-hours requests yet' }}
        />
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="requests" />
      </Panel>
    </>
  );
}

export function ExtraHoursRequestPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const { data: r, error, setData } = useLoad(() => api.get(`/extra-hours-requests/${id}`).then((d) => d.data), [id]);
  const [deciding, setDeciding] = useState(null);
  const back = { to: `/extra-hours${location.state?.fromList ?? ''}`, label: 'Extra-hours requests' };

  if (error) {
    return (
      <>
        <PageHeader title="Extra-hours request" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={r ? `${r.requestedHours} extra hours for ${r.student?.fullName}` : 'Extra-hours request'}
        subtitle={r && `${r.term?.name ?? ''} · requested by ${r.requestedBy?.fullName ?? '—'} on ${formatDateTime(r.submittedAt)}`}
        back={back}
        actions={
          r &&
          (r.decision === 'Pending' ? (
            <>
              <Button variant="destructive" onClick={() => setDeciding('Rejected')}>
                Reject
              </Button>
              <Button variant="success" onClick={() => setDeciding('Approved')}>
                Approve
              </Button>
            </>
          ) : (
            <StatusBadge status={r.decision} />
          ))
        }
      />
      {!r ? (
        <Skeleton width="100%" height="16rem" radius="var(--radius-lg)" />
      ) : (
        <div className="stack">
          <div className="split">
            <Panel title="Courses and cost" padded={false}>
              {/* Req 84: the itemized cost, one line per course (EGP 1,000 per repeated hour, 800 per new hour) */}
              <DataTable
                label="Requested courses"
                rows={r.courses.map((c) => ({ ...c, ...(r.cost?.items ?? []).find((i) => i.courseCode === c.courseCode) }))}
                rowKey={(c) => c.courseCode}
                columns={[
                  { key: 'courseCode', header: 'Code', render: (c) => <strong className="tabular">{c.courseCode}</strong> },
                  { key: 'courseName', header: 'Course' },
                  { key: 'repeat', header: '', render: (c) => (c.isRepeated ? <Badge tone="warning">Repeated</Badge> : null) },
                  { key: 'creditHours', header: 'Hours', align: 'end' },
                  { key: 'pricePerHour', header: 'Per hour', align: 'end', render: (c) => (c.pricePerHour != null ? formatMoney(c.pricePerHour * 100, r.cost?.currency) : '—') },
                  { key: 'subtotal', header: 'Subtotal', align: 'end', render: (c) => (c.subtotal != null ? <span className="tabular">{formatMoney(c.subtotal * 100, r.cost?.currency)}</span> : '—') },
                ]}
              />
              {r.cost && (
                <div className="pagination">
                  <span className="text-footnote text-secondary">Total cost</span>
                  {/* The cost is in whole pounds; formatMoney takes piasters */}
                  <strong className="tabular">{formatMoney((r.cost.total ?? 0) * 100, r.cost.currency)}</strong>
                </div>
              )}
            </Panel>
            <Panel title="Eligibility" actions={<Badge tone={r.eligibility.eligible ? 'success' : 'danger'}>{r.eligibility.eligible ? 'Eligible' : 'Not eligible'}</Badge>}>
              <ul className="rows">
                {(r.eligibility.checks ?? []).map((c) => (
                  <li key={c.description} className={`issue ${c.passed ? 'is-ok' : 'is-blocking'}`}>
                    <Icon name={c.passed ? 'check' : 'close'} size={16} />
                    <span className="text-callout">{c.description}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <div className="columns-2">
            <Panel title="Decision">
              {r.decision === 'Pending' ? (
                <p className="text-callout text-secondary">Waiting for a coordinator’s decision.</p>
              ) : (
                <DescriptionList
                  columns={2}
                  items={[
                    { label: 'Decision', value: <StatusBadge status={r.decision} /> },
                    { label: 'By', value: r.decidedBy?.name ?? r.decidedBy?.fullName },
                    { label: 'On', value: formatDateTime(r.decidedAt) },
                    { label: 'Payment', value: r.settlementStatus ? label(r.settlementStatus) : '—' },
                    { label: 'Note', value: r.decisionNote, wide: true },
                  ]}
                />
              )}
            </Panel>
            <Panel title="History">
              <ul className="rows text-callout">
                {(r.statusHistory ?? []).map((h, i) => (
                  <li key={i} className="inline-between">
                    <span>
                      <StatusBadge status={label(h.status)} /> {h.actor?.name ?? ''}
                      {h.note ? <span className="text-secondary"> · {h.note}</span> : null}
                    </span>
                    <span className="text-footnote text-secondary nowrap">{formatDateTime(h.at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}
      {deciding && (
        <DecisionDialog
          decision={deciding}
          hint={deciding === 'Approved' ? 'The student then chooses how to pay.' : 'The student keeps their normal allowance.'}
          onClose={() => setDeciding(null)}
          send={async ({ decision, note }) => {
            const { data } = await api.patch(`/extra-hours-requests/${id}/decision`, { decision, note });
            setData(data);
            setDeciding(null);
            toast.success(decision === 'Approved' ? 'Extra hours approved' : 'Request rejected');
          }}
        />
      )}
    </>
  );
}

// Reqs 108-109: the coordinator's exit-exam requests: search by student ID, filter by decision, and
// one request with the course, why it cannot be placed, its history and the decision with a note.
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button, ClearFilters, DataTable, DescriptionList, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, Skeleton,
  StatusBadge, Toolbar, useToast,
} from '../../components/ui';
import { DecisionDialog } from './DecisionDialog.jsx';
import { RequestHistory } from './RequestHistory.jsx';

const PAGE_SIZE = 20;
const KEYS = ['studentId', 'decision'];
const DECISIONS = ['Pending', 'Approved', 'Rejected'];

export function ExitExamRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const criteria = { ...Object.fromEntries(KEYS.map((k) => [k, query[k]])), page, limit: PAGE_SIZE };
  const { data, loading, error } = useLoad(() => api.get('/exit-exam-requests', criteria), [JSON.stringify(criteria)]);
  const narrowed = KEYS.some((k) => query[k]);
  const total = data?.pagination?.total ?? 0;

  const columns = [
    { key: 'submittedAt', header: 'Sent', render: (r) => <span className="nowrap">{formatDateTime(r.submittedAt)}</span> },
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
    {
      key: 'course',
      header: 'Course',
      render: (r) => (
        <span className="cell-two">
          <strong className="tabular">{r.course.courseCode}</strong>
          <span>{r.course.courseName}</span>
        </span>
      ),
    },
    { key: 'reason', header: 'Why', render: (r) => r.reasonLabel },
    { key: 'advisor', header: 'Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
    { key: 'decision', header: 'Status', render: (r) => <StatusBadge status={r.decision} /> },
  ];

  return (
    <>
      <PageHeader
        title="Exit-exam requests"
        subtitle={data ? `${total} ${total === 1 ? 'request' : 'requests'}${narrowed ? ' match' : ''}` : 'Advisors’ requests to cover a student’s last failed course by an exit exam.'}
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.studentId ?? ''} onChange={(v) => setQuery({ studentId: v })} placeholder="Search by student ID" />
          <FilterChips>
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Exit-exam requests"
          columnFilters={{
            decision: (
              <FilterSelect label="Status" value={query.decision} onChange={(v) => setQuery({ decision: v })} options={DECISIONS.map((d) => ({ value: d, label: d }))} />
            ),
          }}
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          onRowClick={(r) => navigate(`/exit-exams/${r.id}`, { state: { fromList: location.search } })}
          empty={narrowed ? { icon: 'search', title: 'No requests match' } : { icon: 'requests', title: 'No exit-exam requests yet' }}
        />
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="requests" />
      </Panel>
    </>
  );
}

export function ExitExamRequestPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const { data: r, error, setData } = useLoad(() => api.get(`/exit-exam-requests/${id}`).then((d) => d.data), [id]);
  const [deciding, setDeciding] = useState(null);
  const back = { to: `/exit-exams${location.state?.fromList ?? ''}`, label: 'Exit-exam requests' };

  if (error) {
    return (
      <>
        <PageHeader title="Exit-exam request" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={r ? `Exit exam in ${r.course.courseCode} for ${r.student?.fullName}` : 'Exit-exam request'}
        subtitle={r && `${r.student?.studentId ?? ''} · requested by ${r.requestedBy?.fullName ?? '—'} on ${formatDateTime(r.submittedAt)}`}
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
          <Panel title="The request">
            <DescriptionList
              columns={2}
              items={[
                { label: 'Course', value: `${r.course.courseCode} · ${r.course.courseName ?? ''}` },
                { label: 'Failed grade', value: r.course.failedGrade ?? '—' },
                { label: 'Credit hours', value: r.course.creditHours ?? '—' },
                { label: 'Why it cannot be placed', value: r.reasonLabel },
                { label: 'Explanation', value: r.explanation, wide: true },
              ]}
            />
          </Panel>
          <div className="columns-2">
            <Panel title="Decision">
              {r.decision === 'Pending' ? (
                <p className="text-callout text-secondary">Waiting for a coordinator’s decision.</p>
              ) : (
                <DescriptionList
                  columns={2}
                  items={[
                    { label: 'Decision', value: <StatusBadge status={r.decision} /> },
                    { label: 'By', value: r.decidedBy?.name },
                    { label: 'On', value: formatDateTime(r.decidedAt) },
                    { label: 'Note', value: r.decisionNote, wide: true },
                  ]}
                />
              )}
            </Panel>
            <Panel title="History">
              <RequestHistory entries={(r.statusHistory ?? []).map((h) => ({ status: h.status, at: h.at, note: h.note, by: h.actor ? { fullName: h.actor.name, role: h.actor.role } : null }))} />
            </Panel>
          </div>
        </div>
      )}
      {deciding && (
        <DecisionDialog
          decision={deciding}
          hint={
            deciding === 'Approved'
              ? 'The graduation plan may then represent the course by an exit exam.'
              : 'The advisor must then place the course in a valid term before submitting the graduation plan.'
          }
          onClose={() => setDeciding(null)}
          send={async ({ decision, note }) => {
            const { data } = await api.patch(`/exit-exam-requests/${id}/decision`, { decision, note });
            setData(data);
            setDeciding(null);
            toast.success(decision === 'Approved' ? 'Exit exam approved' : 'Request rejected');
          }}
        />
      )}
    </>
  );
}

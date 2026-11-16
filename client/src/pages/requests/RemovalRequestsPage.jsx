// Reqs 65-69: the coordinator's mandatory-course removal requests: search (student ID, course code,
// advisor), filters (advisor, status, submission dates), and one request to approve or reject.
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button, ClearFilters, DataTable, DescriptionList, FilterDate, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, Skeleton, StatusBadge,
  Toolbar, useToast,
} from '../../components/ui';
import { DecisionDialog } from './DecisionDialog.jsx';

export const REMOVAL_REASONS = {
  first_makeup: 'First makeup exam',
  second_makeup: 'Second makeup exam',
  over_157_hours: 'Over 157 hours (deferral)',
  restricted_pair: 'Restricted pair',
};
const KEYS = ['search', 'advisor', 'status', 'from', 'to'];

export function RemovalRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const criteria = Object.fromEntries(KEYS.map((k) => [k, query[k]]));
  const { data: rows, loading, error } = useLoad(() => api.get('/mandatory-removals', criteria).then((d) => d.removalRequests), [JSON.stringify(criteria)]);
  const { data: advisors } = useLoad(() => api.get('/advising/advisors').then((d) => d.advisors), []);
  const paged = usePaged(rows ?? [], query.page);
  const narrowed = KEYS.some((k) => query[k]);

  const columns = [
    { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="nowrap">{formatDateTime(r.submittedAt)}</span> },
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <span className="cell-two">
          <strong className="tabular">{r.student.studentId}</strong>
          <span>{r.student.fullName}</span>
        </span>
      ),
    },
    {
      key: 'course',
      header: 'Course',
      render: (r) => (
        <span className="cell-two">
          <strong className="tabular">{r.courseCode}</strong>
          <span>{r.courseName}</span>
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (r) => REMOVAL_REASONS[r.reason] ?? r.reason },
    { key: 'advisor', header: 'Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title="Mandatory-course removals" subtitle={rows ? `${rows.length} ${rows.length === 1 ? 'request' : 'requests'}${narrowed ? ' match' : ''}` : 'Advisors’ requests to take a course off a student’s mandatory list.'} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by student ID, course code or advisor" />
          <FilterChips>
            <FilterDate label="Submitted from" value={query.from} max={query.to} onChange={(v) => setQuery({ from: v })} />
            <FilterDate label="Submitted to" value={query.to} min={query.from} onChange={(v) => setQuery({ to: v })} />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Removal requests"
          columnFilters={{
            advisor: (
              <FilterSelect label="Advisor" value={query.advisor} onChange={(v) => setQuery({ advisor: v })} options={(advisors ?? []).map((a) => ({ value: a.id, label: a.fullName }))} />
            ),
            status: (
              <FilterSelect label="Status" value={query.status} onChange={(v) => setQuery({ status: v })} options={['Pending', 'Approved', 'Rejected'].map((s) => ({ value: s, label: s }))} />
            ),
          }}
          columns={columns}
          rows={paged.pageRows}
          rowKey={(r) => r.id}
          loading={loading && !rows}
          onRowClick={(r) => navigate(`/mandatory-removals/${r.id}`, { state: { fromList: location.search } })}
          empty={narrowed ? { icon: 'search', title: 'No requests match' } : { icon: 'requests', title: 'No removal requests yet' }}
        />
        <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="requests" />
      </Panel>
    </>
  );
}

export function RemovalRequestPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const { data: r, error, setData } = useLoad(() => api.get(`/mandatory-removals/${id}`).then((d) => d.removalRequest), [id]);
  const [deciding, setDeciding] = useState(null);
  const back = { to: `/mandatory-removals${location.state?.fromList ?? ''}`, label: 'Mandatory-course removals' };

  if (error) {
    return (
      <>
        <PageHeader title="Removal request" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={r ? `${r.courseCode} for ${r.student.fullName}` : 'Removal request'}
        subtitle={r && `Requested by ${r.requestedBy?.fullName ?? '—'} · ${formatDateTime(r.submittedAt)}`}
        back={back}
        actions={
          r &&
          (r.status === 'Pending' ? (
            <>
              <Button variant="destructive" onClick={() => setDeciding('Rejected')}>
                Reject
              </Button>
              <Button variant="success" onClick={() => setDeciding('Approved')}>
                Approve
              </Button>
            </>
          ) : (
            <StatusBadge status={r.status} />
          ))
        }
      />
      <div className="split">
        <Panel title="Request">
          {!r ? (
            <Skeleton width="70%" />
          ) : (
            <DescriptionList
              columns={2}
              items={[
                { label: 'Student', value: `${r.student.fullName} · ${r.student.studentId}` },
                { label: 'Major and semester', value: r.student.major && `${r.student.major}, semester ${r.student.currentSemester}` },
                { label: 'Course', value: `${r.courseCode} ${r.courseName}` },
                { label: 'Credit hours', value: r.creditHours },
                { label: 'Reason', value: REMOVAL_REASONS[r.reason] ?? r.reason },
                r.pairedCourseCode && { label: 'Can’t be taken with', value: r.pairedCourseCode },
                { label: 'Advisor’s explanation', value: r.details, wide: true },
              ]}
            />
          )}
        </Panel>
        <Panel title="Decision">
          {!r ? (
            <Skeleton width="60%" />
          ) : r.status === 'Pending' ? (
            <p className="text-callout text-secondary">Waiting for your decision. Approving takes the course off the mandatory list and the student’s draft.</p>
          ) : (
            <div className="stack-sm">
              <p className="text-callout">
                <StatusBadge status={r.status} /> by {r.decidedBy?.fullName ?? '—'} on {formatDateTime(r.decidedAt)}
              </p>
              {r.responseNote && <p className="text-callout">{r.responseNote}</p>}
            </div>
          )}
        </Panel>
      </div>
      {deciding && (
        <DecisionDialog
          decision={deciding}
          hint={deciding === 'Approved' ? 'The course leaves the mandatory list and any unprocessed draft.' : 'The course stays mandatory.'}
          onClose={() => setDeciding(null)}
          send={async ({ decision, note }) => {
            const { removalRequest } = await api.patch(`/mandatory-removals/${id}/decision`, { decision, responseNote: note });
            setData(removalRequest);
            setDeciding(null);
            toast.success(decision === 'Approved' ? 'Removal approved' : 'Removal rejected');
          }}
        />
      )}
    </>
  );
}

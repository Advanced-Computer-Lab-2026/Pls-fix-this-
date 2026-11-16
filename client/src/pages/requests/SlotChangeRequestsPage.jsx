// Reqs 43-45: advising students' slot-change requests. An Advisor sees their own students'; a
// Coordinator sees all. Req 44: search by student ID, name or course code. Req 45: filter by status,
// term, Advisor (coordinators), course and submission date. Everything lives in the URL.
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  ClearFilters, DataTable, FilterDate, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { slotText } from '../schedule/scheduleFormat.js';

const KEYS = ['search', 'status', 'termId', 'advisorId', 'courseCode', 'from', 'to'];

export function SlotChangeRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();
  const isCoordinator = user.role === 'coordinator';
  const [query, setQuery, clearQuery] = useQueryState();
  const criteria = Object.fromEntries(KEYS.map((k) => [k, query[k]]));
  const { data: requests, loading, error } = useLoad(() => api.get('/slot-change-requests', criteria).then((d) => d.requests), [JSON.stringify(criteria)]);
  const { data: terms } = useLoad(() => api.get('/academic-terms').then((d) => d.terms), []);
  const { data: courses } = useLoad(() => api.get('/courses').then((d) => d.courses), []);
  const { data: advisors } = useLoad(() => (isCoordinator ? api.get('/advising/advisors').then((d) => d.advisors) : null), [isCoordinator]);
  const paged = usePaged(requests ?? [], query.page);
  const narrowed = KEYS.some((k) => query[k]);
  const pending = (requests ?? []).filter((r) => r.status === 'Pending').length;

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <span className="cell-two">
          <strong>{r.student.fullName ?? '—'}</strong>
          <span className="tabular">{r.student.studentId}</span>
        </span>
      ),
    },
    ...(isCoordinator ? [{ key: 'advisor', header: 'Advisor', render: (r) => r.student.advisor?.fullName ?? '—' }] : []),
    {
      key: 'course',
      header: 'Course',
      render: (r) =>
        r.course ? (
          <span className="cell-two">
            <strong className="tabular">{r.course.code}</strong>
            <span>{r.course.name}</span>
          </span>
        ) : (
          '—'
        ),
    },
    { key: 'slot', header: 'Current slot', render: (r) => slotText(r.currentSlot) },
    { key: 'note', header: 'Preference', render: (r) => r.preferenceNote || <span className="text-secondary">—</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'createdAt', header: 'Submitted', render: (r) => <span className="nowrap">{formatDateTime(r.createdAt)}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Slot-change requests"
        subtitle={
          requests
            ? `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}${narrowed ? ' match' : ''}${pending ? ` · ${pending} pending` : ''}`
            : isCoordinator
              ? 'Every advising student’s requests to change a slot.'
              : 'Your advising students’ requests to change a slot.'
        }
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by student ID, name or course code" />
          <FilterChips>
            <FilterSelect label="Term" value={query.termId} onChange={(v) => setQuery({ termId: v })} options={(terms ?? []).map((t) => ({ value: t._id, label: t.name }))} />
            {isCoordinator && (
              <FilterSelect label="Advisor" value={query.advisorId} onChange={(v) => setQuery({ advisorId: v })} options={(advisors ?? []).map((a) => ({ value: a.id, label: a.fullName }))} />
            )}
            <FilterSelect label="Course" value={query.courseCode} onChange={(v) => setQuery({ courseCode: v })} options={(courses ?? []).map((c) => ({ value: c.code, label: `${c.code} ${c.name}` }))} />
            <FilterDate label="Submitted from" value={query.from} max={query.to} onChange={(v) => setQuery({ from: v })} />
            <FilterDate label="Submitted to" value={query.to} min={query.from} onChange={(v) => setQuery({ to: v })} />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Slot-change requests"
          columnFilters={{
            status: (
              <FilterSelect
                label="Status"
                value={query.status}
                onChange={(v) => setQuery({ status: v })}
                options={['Pending', 'Approved', 'Rejected', 'Withdrawn'].map((s) => ({ value: s, label: s }))}
              />
            ),
          }}
          columns={columns}
          rows={paged.pageRows}
          rowKey={(r) => r.requestId}
          loading={loading && !requests}
          onRowClick={(r) => navigate(`/slot-change-requests/${r.requestId}`, { state: { fromList: location.search } })}
          empty={
            narrowed
              ? { icon: 'search', title: 'No requests match', text: 'Try another search or clear the filters.' }
              : { icon: 'swap', title: 'No slot-change requests yet' }
          }
        />
        <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="requests" />
      </Panel>
    </>
  );
}

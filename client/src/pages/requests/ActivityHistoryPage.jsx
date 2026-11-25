// Reqs 123-126: every schedule action (processed, reopened) with who did it and why; searchable by
// student ID or staff, filterable by action and date, and exportable as CSV or PDF with the same filters.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button, ClearFilters, DataTable, FilterDate, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, Skeleton, StatusBadge,
  Toolbar, PersonCell,
} from '../../components/ui';

const PAGE_SIZE = 20;
const KEYS = ['search', 'action', 'from', 'to'];
export const ACTIONS = { processed: 'Processed', reopened: 'Reopened' };
const ROLES = { coordinator: 'Coordinator', administrator: 'Administrator', advisor: 'Advisor' };

// Req 123: the entry's fields in the order the req lists them: student ID, action, schedule version,
// staff member's full name, GUC email and role, date and time, and reopening reason when applicable.
// withStudent: false on one student's own history (that student is already known).
export function activityColumns({ withStudent = true } = {}) {
  const none = <span className="text-secondary">—</span>;
  return [
    withStudent && { key: 'studentId', header: 'Student ID', render: (r) => <strong className="tabular">{r.studentId}</strong> },
    { key: 'action', header: 'Action', render: (r) => <StatusBadge status={ACTIONS[r.action] ?? r.action} /> },
    { key: 'scheduleVersion', header: 'Schedule version', align: 'end', render: (r) => r.scheduleVersion ?? none },
    {
      key: 'staff',
      header: 'Staff member',
      render: (r) =>
        r.staff ? (
          <PersonCell name={r.staff.fullName} detail={r.staff.gucEmail} />
        ) : (
          none
        ),
    },
    { key: 'role', header: 'Role', render: (r) => ROLES[r.staff?.role] ?? r.staff?.role ?? none },
    { key: 'reopenReason', header: 'Reopening reason', render: (r) => r.reopenReason ?? none },
    { key: 'occurredAt', header: 'Date and time', render: (r) => <span className="nowrap tabular">{formatDateTime(r.occurredAt)}</span> },
  ].filter(Boolean);
}

export function ActivityHistoryPage() {
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const filters = Object.fromEntries(KEYS.map((k) => [k, query[k]]));
  const { data, loading, error } = useLoad(() => api.get('/activity-history', { ...filters, page, limit: PAGE_SIZE }), [JSON.stringify(filters), page]);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState('');
  const narrowed = KEYS.some((k) => query[k]);
  const total = data?.pagination?.total ?? 0;

  async function exportAs(format) {
    setExporting(format);
    setExportError('');
    try {
      await api.download('/activity-history/export', `activity-history.${format}`, { ...filters, format });
    } catch (e) {
      setExportError(e.message);
    } finally {
      setExporting('');
    }
  }

  return (
    <>
      <PageHeader
        title="Activity history"
        // The description never changes; the count has its own slot after it, a placeholder bar
        // while loading, so nothing is swapped out when the entries arrive
        subtitle={
          <>
            Every time a schedule was processed or reopened ·{' '}
            {data ? (
              <span className="tabular">
                {total} {total === 1 ? 'entry' : 'entries'}
                {narrowed ? ' match' : ''}
              </span>
            ) : (
              <Skeleton width="4.5rem" height="0.8em" />
            )}
          </>
        }
        actions={
          <>
            <Button icon="download" onClick={() => exportAs('csv')} loading={exporting === 'csv'} disabled={Boolean(exporting)}>
              Export CSV
            </Button>
            <Button icon="download" onClick={() => exportAs('pdf')} loading={exporting === 'pdf'} disabled={Boolean(exporting)}>
              Export PDF
            </Button>
          </>
        }
      />
      {(error || exportError) && <Notice tone="danger">{exportError || error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          {/* Req 125: search; req 124: filter by action type and date range, all above the table */}
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by student ID, staff member’s name or GUC email" />
          <FilterChips>
            <FilterSelect label="Action type" value={query.action} onChange={(v) => setQuery({ action: v })} options={Object.entries(ACTIONS).map(([value, l]) => ({ value, label: l }))} />
            <FilterDate label="From" value={query.from} max={query.to} onChange={(v) => setQuery({ from: v })} />
            <FilterDate label="To" value={query.to} min={query.from} onChange={(v) => setQuery({ to: v })} />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Activity history"
          columns={activityColumns()}
          rows={data?.data ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          empty={narrowed ? { icon: 'search', title: 'Nothing matches' } : { icon: 'history', title: 'No activity yet' }}
        />
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="entries" />
      </Panel>
    </>
  );
}

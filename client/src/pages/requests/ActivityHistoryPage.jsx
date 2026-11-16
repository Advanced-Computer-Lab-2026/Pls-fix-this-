// Reqs 123-126: every schedule action (processed, reopened) with who did it and why; searchable by
// student ID or staff, filterable by action and date, and exportable as CSV or PDF with the same filters.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button, ClearFilters, DataTable, FilterDate, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';

const PAGE_SIZE = 20;
const KEYS = ['search', 'action', 'from', 'to'];
const ACTIONS = { processed: 'Processed', reopened: 'Reopened' };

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

  const columns = [
    { key: 'occurredAt', header: 'When', render: (r) => <span className="nowrap tabular">{formatDateTime(r.occurredAt)}</span> },
    { key: 'student', header: 'Student', render: (r) => <strong className="tabular">{r.studentId}</strong> },
    { key: 'action', header: 'Action', render: (r) => <StatusBadge status={ACTIONS[r.action] ?? r.action} /> },
    { key: 'version', header: 'Version', align: 'end', render: (r) => r.scheduleVersion ?? '—' },
    {
      key: 'staff',
      header: 'By',
      render: (r) => (
        <span className="cell-two">
          <span>
            {r.staff.fullName} ({r.staff.role})
          </span>
          <span>{r.staff.gucEmail}</span>
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (r) => r.reopenReason ?? <span className="text-secondary">—</span> },
  ];

  return (
    <>
      <PageHeader
        title="Activity history"
        subtitle={data ? `${total} ${total === 1 ? 'entry' : 'entries'}${narrowed ? ' match' : ''}` : 'Every time a schedule was processed or reopened.'}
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
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by student ID or staff name or email" />
          <FilterChips>
            <FilterDate label="From" value={query.from} max={query.to} onChange={(v) => setQuery({ from: v })} />
            <FilterDate label="To" value={query.to} min={query.from} onChange={(v) => setQuery({ to: v })} />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Activity history"
          columnFilters={{
            action: (
              <FilterSelect label="Action" value={query.action} onChange={(v) => setQuery({ action: v })} options={Object.entries(ACTIONS).map(([value, l]) => ({ value, label: l }))} />
            ),
          }}
          columns={columns}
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

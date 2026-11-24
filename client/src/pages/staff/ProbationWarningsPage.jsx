// Req 118 (Team 2): advising students on probation for two consecutive semesters are emailed a
// warning that they may be exposed to termination. The check runs every day on its own; Coordinators
// and Administrators see every warning sent, and can run the check now.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button, ClearFilters, ConfirmDialog, DataTable, FilterChips, Notice, Pagination, Panel, PersonCell, SearchField, Toolbar,
} from '../../components/ui';

const PAGE_SIZE = 20;

const columns = [
  { key: 'student', header: 'Student', render: (r) => <PersonCell name={r.fullName ?? '—'} detail={r.studentId} /> },
  { key: 'sentTo', header: 'Sent to', render: (r) => <span className="nowrap">{r.sentTo}</span> },
  { key: 'semesters', header: 'Probation semesters', render: (r) => r.semesters.join(' and ') },
  { key: 'gpa', header: 'Cumulative GPA', align: 'end', render: (r) => <span className="tabular">{Number(r.gpa).toFixed(2)}</span> },
  { key: 'sentAt', header: 'Sent', render: (r) => <span className="nowrap tabular">{formatDateTime(r.sentAt)}</span> },
];

// What the last run did, in one sentence
function runSummary({ checked, sent, failed }) {
  const parts = [`Checked ${checked} advising ${checked === 1 ? 'student' : 'students'}`];
  parts.push(sent.length ? `sent ${sent.length} ${sent.length === 1 ? 'warning' : 'warnings'} (${sent.map((s) => s.studentId).join(', ')})` : 'no new warnings were due');
  if (failed.length) parts.push(`${failed.length} failed`);
  return `${parts.join('; ')}.`;
}

export function ProbationWarningsPage() {
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const { data, loading, error, reload } = useLoad(
    () => api.get('/probation-warnings', { studentId: query.studentId, page, limit: PAGE_SIZE }),
    [query.studentId, page]
  );
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [runError, setRunError] = useState('');
  const total = data?.pagination?.total ?? 0;

  async function runNow() {
    setRunning(true);
    setRunError('');
    try {
      const res = await api.post('/probation-warnings/run');
      setResult(res.data);
      reload();
    } catch (e) {
      setRunError(e.message);
    } finally {
      setRunning(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Probation warnings"
        subtitle="Advising students on probation for two consecutive semesters are emailed a warning. The check runs every day."
        actions={<Button icon="alert" onClick={() => setConfirming(true)} loading={running} data-testid="probation-run-btn">Run check now</Button>}
      />
      {result && (
        <Notice tone={result.failed.length ? 'warning' : 'success'} title="Check finished">
          {runSummary(result)}
          {result.failed.map((f) => <div key={f.studentId}>{f.studentId}: {f.error}</div>)}
        </Notice>
      )}
      {(error || runError) && <Notice tone="danger">{runError || error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.studentId ?? ''} onChange={(studentId) => setQuery({ studentId })} placeholder="Search by student ID" />
          <FilterChips>
            <ClearFilters visible={Boolean(query.studentId)} onClear={() => clearQuery(['studentId'])} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Probation warnings sent"
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          empty={query.studentId ? { icon: 'search', title: 'Nothing matches' } : { icon: 'alert', title: 'No warnings sent yet' }}
        />
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="warnings" />
      </Panel>
      <ConfirmDialog
        open={confirming}
        title="Run the probation check now?"
        message="Every advising student whose last two semesters were on probation, and who was not warned about it yet, is emailed the warning."
        confirmLabel="Run check"
        loading={running}
        onConfirm={runNow}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

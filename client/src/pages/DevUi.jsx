// DEV ONLY (/dev/ui): every shared component with sample data, for checking the design system
// at desktop and phone widths. Not included in production builds.
import { useMemo, useState } from 'react';
import { useQueryState } from '../hooks/useQueryState.js';
import {
  Button,
  ConfirmDialog,
  DataTable,
  Field,
  FilterPanel,
  SearchBar,
  StatusBadge,
  useToast,
} from '../components/ui';

const STATUSES = [
  'Schedule Not Assigned', 'Schedule Assigned', 'Swap Request Open', 'Swap Completed', 'Swap Withdrawn',
  'Swap Expired', 'Not Started', 'Draft', 'Ready for Student Review', 'Change Request Pending',
  'Pending Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Ready to Process',
  'Processed', 'Reopened', 'Active', 'Inactive',
];

const SAMPLE = [
  { id: '1', fullName: 'Mariam Adel', gucEmail: 'mariam.adel@student.guc.edu.eg', studentId: '58-1203', studentType: 'advising', major: 'CS', currentSemester: 5, workflowStatus: 'Pending Approval' },
  { id: '2', fullName: 'Omar Khaled', gucEmail: 'omar.khaled@student.guc.edu.eg', studentId: '58-4410', studentType: 'normal', major: 'DMET', currentSemester: 3, workflowStatus: 'Schedule Assigned' },
  { id: '3', fullName: 'Nour Hassan', gucEmail: 'nour.hassan@student.guc.edu.eg', studentId: '55-0912', studentType: 'advising', major: 'CS', currentSemester: 7, workflowStatus: 'Draft' },
  { id: '4', fullName: 'Youssef Samir', gucEmail: 'youssef.samir@student.guc.edu.eg', studentId: '61-2201', studentType: 'normal', major: 'MET', currentSemester: 1, workflowStatus: 'Swap Request Open' },
];

const FILTERS = [
  { key: 'studentType', label: 'Student type', options: [{ value: 'normal', label: 'Normal' }, { value: 'advising', label: 'Advising' }] },
  { key: 'major', label: 'Major', options: ['CS', 'DMET', 'MET'].map((m) => ({ value: m, label: m })) },
  { key: 'currentSemester', label: 'Semester', options: [1, 3, 5, 7].map((s) => ({ value: String(s), label: String(s) })) },
];

const COLUMNS = [
  { key: 'fullName', header: 'Full name' },
  { key: 'gucEmail', header: 'GUC email' },
  { key: 'studentId', header: 'Student ID', render: (r) => <span className="tabular">{r.studentId}</span> },
  { key: 'studentType', header: 'Type' },
  { key: 'major', header: 'Major' },
  { key: 'currentSemester', header: 'Semester', numeric: true },
  { key: 'workflowStatus', header: 'Status', render: (r) => <StatusBadge status={r.workflowStatus} /> },
];

export default function DevUi() {
  const toast = useToast();
  const [query, setQuery, clearQuery] = useQueryState({ page: '1' });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const filterValues = Object.fromEntries(FILTERS.map((f) => [f.key, query[f.key] ?? '']));
  const rows = useMemo(() => {
    const term = (query.search ?? '').toLowerCase();
    return SAMPLE.filter(
      (row) =>
        (!term || [row.fullName, row.gucEmail, row.studentId].some((v) => v.toLowerCase().includes(term))) &&
        FILTERS.every((f) => !query[f.key] || String(row[f.key]) === query[f.key])
    );
  }, [query]);

  function confirm() {
    setBusy(true);
    setTimeout(() => {
      setBusy(false);
      setConfirmOpen(false);
      toast.success('Advisor removed, email sent');
    }, 800);
  }

  return (
    <main className="page" style={{ maxWidth: 'var(--content-max)', margin: '0 auto', padding: 'var(--space-8) var(--gutter)' }}>
      <header className="page-header">
        <div>
          <h1>Component gallery</h1>
          <p>Development only. Resize to 390 px to check the phone layout.</p>
        </div>
      </header>

      <section className="panel stack">
        <h2>Buttons</h2>
        <div className="row">
          <Button>Save changes</Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="danger">Remove advisor</Button>
          <Button variant="danger-outline">Deactivate</Button>
          <Button variant="ghost">Clear all</Button>
          <Button loading>Saving</Button>
          <Button size="sm">Small</Button>
        </div>
      </section>

      <section className="panel stack">
        <h2>Status badges</h2>
        <div className="row">
          {STATUSES.map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
        </div>
      </section>

      <section className="panel stack">
        <h2>Fields</h2>
        <div style={{ display: 'grid', gap: 'var(--space-4)', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))' }}>
          <Field label="GUC email" placeholder="name@guc.edu.eg" hint="Ends in @guc.edu.eg or @student.guc.edu.eg" />
          <Field label="Password" type="password" error="Password is incorrect" defaultValue="secret" />
          <Field label="Advisor" as="select" options={[{ value: '', label: 'Choose an advisor' }, { value: 'a', label: 'Dr. Salma Ibrahim' }]} />
        </div>
      </section>

      <section className="stack">
        <h2>List: search, filters, table</h2>
        <SearchBar
          value={query.search ?? ''}
          onChange={(search) => setQuery({ search })}
          placeholder="Search by student ID, name or email"
          testId="dev-search"
        />
        <FilterPanel
          definitions={FILTERS}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTERS.map((f) => f.key), 'search'])}
          testId="dev-filter"
        />
        <DataTable
          columns={COLUMNS}
          rows={rows}
          onRowClick={(row) => toast.info(`Open ${row.fullName}`)}
          emptyMessage="No students found"
          pagination={{ page: Number(query.page), totalPages: 3, total: 54 }}
          onPageChange={(page) => setQuery({ page })}
          testId="dev"
        />
      </section>

      <section className="panel stack">
        <h2>Dialog and toasts</h2>
        <div className="row">
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>
            Remove advisor
          </Button>
          <Button variant="secondary" onClick={() => toast.success('Advisor added, email sent')}>
            Success toast
          </Button>
          <Button variant="secondary" onClick={() => toast.error('Advisor added, email could not be sent')}>
            Error toast
          </Button>
          <Button
            variant="danger-outline"
            onClick={() =>
              toast.undoable({
                message: 'Deleting CSEN 301 Data Structures',
                commit: () => new Promise((resolve) => setTimeout(() => resolve({ message: 'Course deleted' }), 400)),
                onDone: (result) => toast.success(result.message),
              })
            }
          >
            Undoable delete
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast.success('Salma Ibrahim is now inactive', { action: { label: 'Undo', onClick: () => toast.info('Salma Ibrahim is active again') } })}
          >
            Toast with Undo
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Remove Dr. Salma Ibrahim?"
        message="12 students become unassigned. Their advising history is kept."
        confirmLabel="Remove advisor"
        tone="danger"
        undoable
        loading={busy}
        onConfirm={confirm}
        onCancel={() => setConfirmOpen(false)}
      />
    </main>
  );
}

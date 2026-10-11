// Reqs 11-13: the coordinator adds advisors to the advising system by GUC email and removes them.
// The advisor's full name is looked up before Add is enabled. Each change emails the advisor; the
// toast says whether that email went out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, DataTable, Spinner, StatusBadge, useToast } from '../../components/ui';
import './advisors.css';

const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;
const LOOKUP_DELAY_MS = 300;

const emailNote = (emailSent) => (emailSent ? 'email sent' : 'email could not be sent');

// What the lookup found, as the message under the email box and whether Add may be pressed
function lookupState(lookup) {
  if (lookup.status === 'found') {
    const { advisor } = lookup;
    if (advisor.inAdvisingSystem) return { tone: 'info', text: 'This advisor is already in the advising system', canAdd: false };
    if (advisor.accountStatus !== 'active') return { tone: 'danger', text: 'This advisor account is deactivated', canAdd: false };
    return { tone: 'success', text: advisor.fullName, canAdd: true };
  }
  if (lookup.status === 'error') return { tone: 'danger', text: lookup.message, canAdd: false };
  return { tone: null, text: '', canAdd: false };
}

function AddAdvisorForm({ onAdded }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState({ status: 'idle' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);

  // Look the email up once the user stops typing and it is a full staff email
  useEffect(() => {
    const trimmed = email.trim().toLowerCase();
    const id = ++requestId.current;
    setError('');
    if (!STAFF_EMAIL.test(trimmed)) {
      setLookup({ status: 'idle' });
      return undefined;
    }
    setLookup({ status: 'looking' });
    const timer = setTimeout(() => {
      api
        .get('/advisors/lookup', { email: trimmed })
        .then(({ data }) => id === requestId.current && setLookup({ status: 'found', advisor: data }))
        .catch((err) => id === requestId.current && setLookup({ status: 'error', message: err.message }));
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [email]);

  const state = lookupState(lookup);
  const showFormatHint = email.trim() !== '' && lookup.status === 'idle';

  async function handleSubmit(event) {
    event.preventDefault();
    if (!state.canAdd) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/advisors', { gucEmail: lookup.advisor.gucEmail });
      toast.success(`Advisor added, ${emailNote(data.emailSent)}`);
      setEmail('');
      onAdded();
    } catch (err) {
      // 404 not found, 400 deactivated, 409 already added: the server's wording
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel advisors-add" onSubmit={handleSubmit} noValidate aria-labelledby="advisors-add-title">
      <h2 id="advisors-add-title">Add an advisor</h2>
      <div className="advisors-add-row">
        <div className="field">
          <label htmlFor="advisors-email" className="field-label">
            Advisor GUC email
          </label>
          <input
            id="advisors-email"
            className="field-control"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="name@guc.edu.eg"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby="advisors-lookup"
            data-testid="advisors-email"
          />
        </div>
        <Button type="submit" loading={busy} disabled={!state.canAdd} testId="advisors-add-button">
          Add advisor
        </Button>
      </div>
      <div id="advisors-lookup" className="advisors-lookup" aria-live="polite" data-testid="advisors-lookup">
        {lookup.status === 'looking' && <Spinner size={16} label="Looking up the advisor" />}
        {showFormatHint && <span className="muted">Enter a full email ending in @guc.edu.eg</span>}
        {state.text && (
          <span className={`advisors-lookup-${state.tone}`} data-testid={`advisors-lookup-${lookup.status}`}>
            {state.text}
            {lookup.status === 'found' && state.canAdd && <span className="muted"> · {lookup.advisor.gucEmail}</span>}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="notice notice-danger" data-testid="advisors-add-error">
          {error}
        </p>
      )}
    </form>
  );
}

export function AdvisorsPage() {
  const toast = useToast();
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/advisors');
      setAdvisors(data);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRemove() {
    setBusy(true);
    try {
      const { data } = await api.del('/advisors', { email: removing.gucEmail });
      toast.success(`Advisor removed, ${emailNote(data.emailSent)}`);
      setRemoving(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    { key: 'fullName', header: 'Full name' },
    { key: 'gucEmail', header: 'GUC email' },
    {
      key: 'accountStatus',
      header: 'Account',
      render: (a) => <StatusBadge status={a.accountStatus === 'active' ? 'Active' : 'Inactive'} />,
    },
    { key: 'assignedStudentCount', header: 'Students', numeric: true },
    {
      key: 'actions',
      header: 'Action',
      render: (a) => (
        <Button variant="secondary" size="sm" onClick={() => setRemoving(a)} testId="advisors-remove">
          Remove
        </Button>
      ),
    },
  ];

  const count = removing?.assignedStudentCount ?? 0;

  return (
    <div className="page" data-testid="advisors-page">
      <header className="page-header">
        <div>
          <h1>Advisors</h1>
          <p>Advisors in the advising system can be assigned to advising students.</p>
        </div>
      </header>

      <AddAdvisorForm onAdded={load} />

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="advisors-error">
          {error}
        </p>
      )}

      <DataTable
        columns={columns}
        rows={advisors}
        loading={loading}
        emptyMessage="No advisors in the advising system yet"
        caption="Advisors in the advising system"
        testId="advisors"
      />

      <ConfirmDialog
        open={Boolean(removing)}
        tone="danger"
        title={removing ? `Remove ${removing.fullName}?` : ''}
        message={
          count > 0
            ? `Their ${count} ${count === 1 ? 'student becomes' : 'students become'} unassigned. Their advising history is kept.`
            : 'They have no assigned students. Their advising history is kept.'
        }
        confirmLabel="Remove advisor"
        loading={busy}
        onConfirm={handleRemove}
        onCancel={() => setRemoving(null)}
        testId="advisors-remove-dialog"
      />
    </div>
  );
}

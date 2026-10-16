// Reqs 11-13: the coordinator adds advisors to the advising system by GUC email and removes them
// the same way. The advisor's full name is looked up before Add / Remove is enabled; removing
// asks for confirmation first. Each change emails the advisor; the toast says whether it went out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, DataTable, NextSteps, Spinner, StatusBadge, useToast } from '../../components/ui';
import './advisors.css';

const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;
const LOOKUP_DELAY_MS = 300;

const emailNote = (emailSent) => (emailSent ? 'email sent' : 'email could not be sent');

// The two email forms differ only in wording and in which advisors they accept
const MODES = {
  add: { title: 'Add an advisor', button: 'Add advisor', testId: 'advisors' },
  remove: { title: 'Remove an advisor', button: 'Remove advisor', testId: 'advisors-remove' },
};

// What the lookup found, as the message under the email box and whether the button may be pressed
function lookupState(lookup, mode) {
  if (lookup.status === 'found') {
    const { advisor } = lookup;
    if (mode === 'remove') {
      if (!advisor.inAdvisingSystem) return { tone: 'info', text: 'This advisor is not in the advising system', canSubmit: false };
      return { tone: 'success', text: advisor.fullName, canSubmit: true };
    }
    if (advisor.inAdvisingSystem) return { tone: 'info', text: 'This advisor is already in the advising system', canSubmit: false };
    if (advisor.accountStatus !== 'active') return { tone: 'danger', text: 'This advisor account is deactivated', canSubmit: false };
    return { tone: 'success', text: advisor.fullName, canSubmit: true };
  }
  if (lookup.status === 'error') return { tone: 'danger', text: lookup.message, canSubmit: false };
  return { tone: null, text: '', canSubmit: false };
}

// mode 'add' adds the advisor straight away; mode 'remove' hands the advisor to onConfirmRemove,
// which asks first. reset is bumped by the page to clear the box after a removal.
function AdvisorEmailForm({ mode, onAdded, onConfirmRemove, reset }) {
  const toast = useToast();
  const { title, button, testId } = MODES[mode];
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState({ status: 'idle' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    if (reset) setEmail('');
  }, [reset]);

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

  const state = lookupState(lookup, mode);
  const showFormatHint = email.trim() !== '' && lookup.status === 'idle';
  const inputId = `${testId}-email`;
  const lookupId = `${testId}-lookup`;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!state.canSubmit) return;
    if (mode === 'remove') {
      onConfirmRemove(lookup.advisor);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/advisors', { gucEmail: lookup.advisor.gucEmail });
      toast.success(`Advisor added, ${emailNote(data.emailSent)}`);
      setEmail('');
      onAdded(lookup.advisor);
    } catch (err) {
      // 404 not found, 400 deactivated, 409 already added: the server's wording
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel advisors-add" onSubmit={handleSubmit} noValidate aria-labelledby={`${testId}-title`}>
      <h2 id={`${testId}-title`}>{title}</h2>
      <div className="advisors-add-row">
        <div className="field">
          <label htmlFor={inputId} className="field-label">
            Advisor GUC email
          </label>
          <input
            id={inputId}
            className="field-control"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="name@guc.edu.eg"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby={lookupId}
            data-testid={inputId}
          />
        </div>
        <Button
          type="submit"
          variant={mode === 'remove' ? 'danger' : 'primary'}
          loading={busy}
          disabled={!state.canSubmit}
          testId={mode === 'remove' ? 'advisors-remove-button' : 'advisors-add-button'}
        >
          {button}
        </Button>
      </div>
      <div id={lookupId} className="advisors-lookup" aria-live="polite" data-testid={lookupId}>
        {lookup.status === 'looking' && <Spinner size={16} label="Looking up the advisor" />}
        {showFormatHint && <span className="muted">Enter a full email ending in @guc.edu.eg</span>}
        {state.text && (
          <span className={`advisors-lookup-${state.tone}`} data-testid={`${lookupId}-${lookup.status}`}>
            {state.text}
            {lookup.status === 'found' && state.canSubmit && <span className="muted"> · {lookup.advisor.gucEmail}</span>}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="notice notice-danger" data-testid={`advisors-${mode}-error`}>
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
  const [removed, setRemoved] = useState(0);
  // The advisor just added: the page offers the next step, giving them students
  const [added, setAdded] = useState(null);
  // Emails of advisors whose removal is waiting on its Undo countdown
  const [hidden, setHidden] = useState(() => new Set());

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

  // Removing unassigns the advisor's students and emails them, which cannot be taken back, so
  // nothing is sent until the Undo countdown ends. The row is hidden meanwhile.
  function handleRemove() {
    const advisor = removing;
    setRemoving(null);
    setRemoved((n) => n + 1);
    setHidden((set) => new Set(set).add(advisor.gucEmail));
    const unhide = () =>
      setHidden((set) => {
        const next = new Set(set);
        next.delete(advisor.gucEmail);
        return next;
      });
    toast.undoable({
      message: `Removing ${advisor.fullName} from the advising system`,
      undoneMessage: `${advisor.fullName} was not removed`,
      commit: () => api.del('/advisors', { email: advisor.gucEmail }),
      onUndo: unhide,
      onError: unhide,
      onDone: async ({ data }) => {
        toast.success(`Advisor removed, ${emailNote(data.emailSent)}`);
        await load();
        unhide();
      },
    });
  }

  const columns = [
    { key: 'fullName', header: 'Full name', nowrap: true },
    { key: 'gucEmail', header: 'GUC email', nowrap: true },
    {
      key: 'accountStatus',
      header: 'Account',
      render: (a) => <StatusBadge status={a.accountStatus === 'active' ? 'Active' : 'Inactive'} />,
    },
    { key: 'assignedStudentCount', header: 'Students', numeric: true },
  ];

  // The lookup has no student count; the list does
  const count = advisors.find((a) => a.gucEmail === removing?.gucEmail)?.assignedStudentCount ?? 0;

  return (
    <div className="page" data-testid="advisors-page">
      <header className="page-header">
        <div>
          <h1>Advisors</h1>
          <p>Advisors in the advising system can be assigned to advising students.</p>
        </div>
      </header>

      <div className="advisors-forms">
        <AdvisorEmailForm
          mode="add"
          onAdded={(advisor) => {
            setAdded(advisor);
            load();
          }}
        />
        <AdvisorEmailForm mode="remove" onConfirmRemove={setRemoving} reset={removed} />
      </div>

      {added && (
        <NextSteps
          title={`${added.fullName} added to the advising system`}
          onDismiss={() => setAdded(null)}
          testId="advisors-next"
          steps={[
            { to: `/students?${new URLSearchParams({ studentType: 'advising' })}`, label: `Assign students to ${added.fullName.split(' ')[0]}`, hint: 'Open an advising student and choose Assign advisor', primary: true },
            { onClick: () => setAdded(null), label: 'Add another advisor', hint: 'Type their GUC email above' },
          ]}
        />
      )}

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="advisors-error">
          {error}
        </p>
      )}

      <DataTable
        columns={columns}
        rows={advisors.filter((advisor) => !hidden.has(advisor.gucEmail))}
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
        undoable
        onConfirm={handleRemove}
        onCancel={() => setRemoving(null)}
        testId="advisors-remove-dialog"
      />
    </div>
  );
}

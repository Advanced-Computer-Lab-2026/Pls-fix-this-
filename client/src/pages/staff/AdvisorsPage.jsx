// Reqs 11-13: the advisors in the advising system. A coordinator adds an advisor by email (their
// name is looked up as they type) and removes one (their students are unassigned, and told so).
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ConfirmDialog, DataTable, Dialog, Field, Input, Notice, Panel, useToast } from '../../components/ui';

export function AdvisorsPage() {
  const toast = useToast();
  const { data: advisors, loading, error, reload } = useLoad(() => api.get('/advisors').then((d) => d.data), []);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState('');

  async function remove() {
    setBusy(true);
    setRemoveError('');
    try {
      await api.del('/advisors', { email: removing.gucEmail });
      toast.success(`${removing.fullName} removed from advising`);
      setRemoving(null);
      reload();
    } catch (e) {
      setRemoveError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'name',
      header: 'Advisor',
      render: (a) => (
        <span className="cell-two">
          <strong>{a.fullName}</strong>
          <span>{a.gucEmail}</span>
        </span>
      ),
    },
    { key: 'students', header: 'Students', align: 'end', render: (a) => a.assignedStudentCount },
    { key: 'account', header: 'Account', render: (a) => <Badge tone={a.accountStatus === 'active' ? 'success' : 'danger'}>{a.accountStatus === 'active' ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      align: 'end',
      render: (a) => (
        <Button size="sm" variant="plain" onClick={() => setRemoving(a)}>
          Remove
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Advisors"
        subtitle={advisors ? `${advisors.length} in the advising system` : 'Staff who advise students.'}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
            Add an advisor
          </Button>
        }
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <DataTable
          label="Advisors"
          columns={columns}
          rows={advisors ?? []}
          rowKey={(a) => a.id}
          loading={loading && !advisors}
          empty={{ icon: 'advisors', title: 'No advisors yet', text: 'Add an advisor account by its GUC email.' }}
        />
      </Panel>

      {adding && (
        <AddAdvisorDialog
          onClose={() => setAdding(false)}
          onDone={(a) => {
            setAdding(false);
            toast.success(`${a.fullName} added${a.emailSent ? ' and emailed' : ''}`);
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        destructive
        title={`Remove ${removing?.fullName ?? ''} from advising?`}
        confirmLabel="Remove advisor"
        loading={busy}
        onConfirm={remove}
        onCancel={() => {
          setRemoving(null);
          setRemoveError('');
        }}
        message={
          <div className="stack-sm">
            <p>
              Their {removing?.assignedStudentCount ?? 0} student{removing?.assignedStudentCount === 1 ? '' : 's'} become unassigned. The account itself stays.
            </p>
            {removeError && <Notice tone="danger">{removeError}</Notice>}
          </div>
        }
      />
    </>
  );
}

function AddAdvisorDialog({ onClose, onDone }) {
  const [email, setEmail] = useState('');
  const [found, setFound] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Look the name up once typing pauses, so the coordinator sees who they're adding
  useEffect(() => {
    setFound(null);
    setLookupError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return undefined;
    const timer = setTimeout(() => {
      api
        .get('/advisors/lookup', { email: email.trim() })
        .then((d) => setFound(d.data))
        .catch((e) => setLookupError(e.message));
    }, 350);
    return () => clearTimeout(timer);
  }, [email]);

  async function add() {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/advisors', { gucEmail: email.trim() });
      onDone(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Add an advisor"
      description="The account must already exist with the advisor role."
      onClose={onClose}
      submitLabel="Add advisor"
      onSubmit={add}
      submitting={saving}
      submitDisabled={!found || found.inAdvisingSystem}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field
        label="GUC email"
        error={lookupError || undefined}
        hint={found ? `${found.fullName}${found.inAdvisingSystem ? ' is already an advisor' : ''}${found.accountStatus === 'inactive' ? ' (inactive account)' : ''}` : 'name@guc.edu.eg'}
      >
        <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@guc.edu.eg" />
      </Field>
    </Dialog>
  );
}

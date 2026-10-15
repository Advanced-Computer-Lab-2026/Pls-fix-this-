// Req 10: an administrator activates or deactivates an account, after confirming. The change can
// be undone from the toast for a few seconds: Undo sends the opposite change.
// Used on the Accounts list and on Student details. onChange gets the updated account
// ({ id, fullName, gucEmail, role, isActive }), the same shape as an Accounts row.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, ConfirmDialog, useToast } from '../../components/ui';

export function AccountStatusToggle({ account, onChange, testId = 'account-toggle' }) {
  const { user } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const deactivating = account.isActive;
  // An administrator cannot lock themselves out
  const isSelf = user?.id === String(account.id);

  const setStatus = (isActive) => api.patch(`/users/${account.id}/status`, { isActive }).then(({ user: updated }) => updated);

  async function undo(updated) {
    try {
      const restored = await setStatus(!updated.isActive);
      onChange(restored);
      toast.info(`${restored.fullName} is ${restored.isActive ? 'active' : 'inactive'} again`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleConfirm() {
    setBusy(true);
    try {
      const updated = await setStatus(!account.isActive);
      onChange(updated);
      toast.success(`${updated.fullName} is now ${updated.isActive ? 'active' : 'inactive'}`, {
        action: { label: 'Undo', onClick: () => undo(updated) },
      });
      setOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  // An administrator cannot lock themselves out, so their own row offers no button at all
  if (isSelf) return <span className="muted">This is you</span>;

  return (
    <>
      <Button
        variant={deactivating ? 'danger-outline' : 'secondary'}
        size="sm"
        onClick={(event) => {
          // Inside a clickable row: the button must not also open the row
          event.stopPropagation();
          setOpen(true);
        }}
        testId={testId}
      >
        {deactivating ? 'Deactivate' : 'Activate'}
      </Button>
      <ConfirmDialog
        open={open}
        tone={deactivating ? 'danger' : 'primary'}
        title={deactivating ? `Deactivate ${account.fullName}?` : `Activate ${account.fullName}?`}
        message={
          deactivating
            ? 'They will not be able to log in until the account is activated again. Their records and history are kept.'
            : 'They will be able to log in again. Their records and history were kept while the account was inactive.'
        }
        confirmLabel={deactivating ? 'Deactivate' : 'Activate'}
        loading={busy}
        onConfirm={handleConfirm}
        onCancel={() => setOpen(false)}
        testId={`${testId}-dialog`}
      />
    </>
  );
}

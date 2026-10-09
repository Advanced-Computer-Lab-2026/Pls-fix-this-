// Req 10: an administrator activates or deactivates an account, after confirming.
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

  async function handleConfirm() {
    setBusy(true);
    try {
      const { user: updated } = await api.patch(`/users/${account.id}/status`, { isActive: !account.isActive });
      onChange(updated);
      toast.success(`${updated.fullName} is now ${updated.isActive ? 'active' : 'inactive'}`);
      setOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant={deactivating ? 'secondary' : 'primary'}
        size="sm"
        onClick={(event) => {
          // Inside a clickable row: the button must not also open the row
          event.stopPropagation();
          setOpen(true);
        }}
        disabled={isSelf}
        title={isSelf ? 'You cannot deactivate your own account' : undefined}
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

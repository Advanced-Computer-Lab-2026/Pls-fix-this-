import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '../components/ui';

// Guards a form with unsaved changes: closing or reloading the tab asks the browser to confirm, and
// following a link inside the app (menu, breadcrumb, back link) asks first in a dialog. Buttons that
// navigate on purpose (Cancel, after Save) are not stopped. Render the returned element anywhere.
//   const leaveDialog = useUnsavedChanges(dirty);
export function useUnsavedChanges(dirty) {
  const navigate = useNavigate();
  const [pendingTo, setPendingTo] = useState(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return undefined;
    // Capture phase, so the link is stopped before React Router handles the click
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingTo(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty]);

  return (
    <ConfirmDialog
      open={Boolean(pendingTo)}
      tone="danger"
      title="Leave without saving?"
      message="The changes you made on this page will be lost."
      confirmLabel="Discard changes"
      cancelLabel="Keep editing"
      onConfirm={() => {
        const to = pendingTo;
        setPendingTo(null);
        navigate(to);
      }}
      onCancel={() => setPendingTo(null)}
      testId="unsaved-dialog"
    />
  );
}

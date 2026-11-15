import { useEffect, useRef } from 'react';
import { Button } from './Button.jsx';
import { Icon } from './Icon.jsx';
import './ConfirmDialog.css';

// A question that must be answered before going on. Use it only for actions that are destructive
// or hard to undo (§16, agency: overusing it trains people to click through).
//   open, title, message, confirmLabel, destructive, loading, onConfirm(), onCancel()
// Escape and the Cancel button both cancel. Focus starts on Cancel, the safe choice.
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!loading) onCancel();
      }}
      onClick={(event) => {
        // A click on the dimmed page (the dialog element itself, outside its content) cancels
        if (event.target === ref.current && !loading) onCancel();
      }}
    >
      <div className="dialog-content">
        <div className="dialog-head">
          {destructive && (
            <span className="dialog-icon">
              <Icon name="alert" size={20} />
            </span>
          )}
          <h2 id="dialog-title" className="text-title3">
            {title}
          </h2>
        </div>
        {message && <div className="dialog-message text-callout">{message}</div>}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onCancel} disabled={loading} autoFocus>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

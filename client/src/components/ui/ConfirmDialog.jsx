import { useEffect, useRef } from 'react';
import { Button } from './Button.jsx';
import { Icon } from './Icon.jsx';
import './ConfirmDialog.css';

// A modal yes/no question on the native <dialog>, which traps focus and closes on Escape.
// tone: 'danger' for destructive actions (remove, deactivate), 'primary' otherwise.
// message can hold form controls (e.g. a select); confirmDisabled keeps Confirm off until they are valid.
// undoable: the action waits behind an Undo toast afterwards, and the dialog says so.
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading = false,
  confirmDisabled = false,
  undoable = false,
  onConfirm,
  onCancel,
  testId = 'confirm',
}) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleCancel(event) {
    // Escape: let React state close it, and keep it open while the action runs
    event.preventDefault();
    if (!loading) onCancel();
  }

  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${tone}`}
      onCancel={handleCancel}
      aria-labelledby={`${testId}-title`}
      aria-describedby={`${testId}-message`}
      data-testid={testId}
    >
      <div className="dialog-head">
        {tone === 'danger' && (
          <span className="dialog-icon" aria-hidden="true">
            <Icon name="alert" size={20} />
          </span>
        )}
        <h2 id={`${testId}-title`} className="dialog-title">
          {title}
        </h2>
      </div>
      <div id={`${testId}-message`} className="dialog-message">
        {message}
        {undoable && (
          <p className="dialog-undo-hint">
            <Icon name="undo" size={16} /> You can undo this for a few seconds afterwards.
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onCancel} disabled={loading} autoFocus testId={`${testId}-cancel`}>
          {cancelLabel}
        </Button>
        <Button
          variant={tone}
          onClick={onConfirm}
          loading={loading}
          disabled={confirmDisabled}
          testId={`${testId}-confirm`}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

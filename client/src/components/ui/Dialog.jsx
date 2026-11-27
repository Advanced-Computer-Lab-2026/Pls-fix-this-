import { useEffect, useRef } from 'react';
import { Button } from './Button.jsx';
import './ConfirmDialog.css';

// A modal task with its own content (a short form: a decision with a note, a new slot).
// It dims the page (§12 dim to focus) and materializes like ConfirmDialog.
//   open, title, description, children, onClose
//   submitLabel, onSubmit, submitting, submitDisabled, destructive — the footer's main button
//   submitVariant — the main button's colour when it isn't the usual green/red (e.g. 'primary')
//   cancelLabel — the other button (e.g. Close once a task is done); wide — for tables and grids
//   side — 'right' shows it as a full-height sheet sliding in from the right (a longer form)
// The content is a <form>, so Enter submits; Escape, Cancel and a click outside close it.
export function Dialog({
  open,
  title,
  description,
  children,
  onClose,
  submitLabel = 'Save',
  onSubmit,
  submitting = false,
  submitDisabled = false,
  destructive = false,
  submitVariant,
  wide = false,
  side,
  cancelLabel = 'Cancel',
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
      className={`dialog${wide ? ' dialog-wide' : ''}${side === 'right' ? ' dialog-sheet' : ''}`}
      aria-labelledby="form-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      onClick={(event) => event.target === ref.current && !submitting && onClose()}
    >
      {open && (
        <form
          className="dialog-content"
          onSubmit={(event) => {
            event.preventDefault();
            if (!submitDisabled && !submitting) onSubmit?.();
          }}
          noValidate
        >
          <h2 id="form-dialog-title" className="text-title3 dialog-title">
            {title}
          </h2>
          {description && <p className="dialog-message text-callout">{description}</p>}
          <div className="dialog-body">{children}</div>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              {cancelLabel}
            </Button>
            {onSubmit && (
              <Button
                type="submit"
                variant={submitVariant || (destructive ? 'destructive' : 'success')}
                loading={submitting}
                disabled={submitDisabled}
              >
                {submitLabel}
              </Button>
            )}
          </div>
        </form>
      )}
    </dialog>
  );
}

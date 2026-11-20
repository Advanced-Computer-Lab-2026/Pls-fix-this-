// On a financial record's page:
//   req 94: a link to the bill's payment receipt or deferred-payment confirmation (once it is settled)
//   req 102 (Coordinator / Administrator): refund a paid bill to the student's wallet, or cancel an
//   unpaid deferred charge. Either one cancels the extra-hours request, removes its hours and takes its
//   courses out of the student's unprocessed schedule, so it asks for a reason and a confirmation.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { Button, Dialog, Field, Notice, Panel, TextArea } from '../../components/ui';

const ACTIONS = {
  refund: {
    path: 'refund',
    button: 'Refund to wallet',
    title: 'Refund this payment?',
    describe: (record) =>
      `${formatMoney(record.paidPayment?.amount ?? record.totalAmount)} goes back to the student's wallet. The extra-hours request is cancelled, its hours are removed and its courses are taken out of the student's unprocessed schedule. A payment can only be refunded once.`,
    submit: 'Refund and cancel the request',
  },
  cancel: {
    path: 'cancel-deferral',
    button: 'Cancel deferred charge',
    title: 'Cancel this deferred charge?',
    describe: (record) =>
      `${formatMoney(record.deferredCharge?.amount ?? record.totalAmount)} comes off the student's next installment (${record.deferredCharge?.reference}). Nothing is credited to the wallet, since nothing was paid. The extra-hours request is cancelled, its hours are removed and its courses are taken out of the student's unprocessed schedule.`,
    submit: 'Cancel the charge and the request',
  },
};

// Which reversal this bill allows, or null
function availableAction(record) {
  if (record.status === 'paid' && record.paidPayment && !record.paidPayment.refund) return 'refund';
  if (record.status === 'deferred' && record.deferredCharge?.status === 'pending') return 'cancel';
  return null;
}

//   record: the financial record (GET /financial-records/:id); isStaff: Coordinator or Administrator
//   onReversed(record, message): after a refund or cancellation, with the updated record
export function ReversalPanel({ record, isStaff, onReversed }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const action = isStaff ? availableAction(record) : null;
  if (!record.document && !action) return null;
  const config = action && ACTIONS[action];

  const close = () => {
    if (submitting) return;
    setOpen(false);
    setError(null);
  };

  const submit = async () => {
    if (reason.trim().length < 3) {
      setError('Give a reason of at least 3 characters');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post(`/financial-records/${record._id}/${config.path}`, { reason: reason.trim() });
      const removed = res.schedule?.removed?.length ? ` Removed from the schedule: ${res.schedule.removed.join(', ')}.` : '';
      const failed = res.schedule?.failed?.length
        ? ` Could not remove ${res.schedule.failed.join(', ')} from the schedule; remove them by hand.`
        : '';
      setOpen(false);
      setReason('');
      onReversed(res.data, `${res.message}${removed}${failed}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ marginTop: '1rem' }}>
      <Panel
        padded={false}
        title={record.document ? record.document.title : 'Reversal'}
        description={
          action
            ? 'Staff can reverse this bill if its extra-hours request has to be cancelled.'
            : 'The document the student received for this bill.'
        }
        actions={
          <span className="inline">
            {record.document && (
              <Button size="sm" icon="invoice" to={`/payments/receipts/${record._id}`} state={{ from: `/financial-records/${record._id}` }}>
                View {record.document.kind === 'receipt' ? 'receipt' : 'confirmation'}
              </Button>
            )}
            {action && (
              <Button size="sm" variant="destructive" onClick={() => setOpen(true)} data-testid={`reversal-${action}-btn`}>
                {config.button}
              </Button>
            )}
          </span>
        }
      >
        {null}
      </Panel>

      {action && (
        <Dialog
          open={open}
          title={config.title}
          description={config.describe(record)}
          onClose={close}
          onSubmit={submit}
          submitting={submitting}
          submitLabel={config.submit}
          destructive
        >
          <div className="stack">
            <Field label="Reason" hint="Shown to the student and kept in the history.">
              <TextArea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
                rows={3}
                data-testid="reversal-reason"
              />
            </Field>
            {error && (
              <Notice tone="danger" title="Not done">
                {error}
              </Notice>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

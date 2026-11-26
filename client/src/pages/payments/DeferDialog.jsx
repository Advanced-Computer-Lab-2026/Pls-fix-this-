// Req 92: confirm that an approved extra-hours amount goes on the next university installment. This
// creates a deferred charge and activates the hours at once; nothing is charged to the wallet or a card.
// It cannot be switched to paying now afterwards (req 90), so it is confirmed first.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { DescriptionList, Dialog, Notice } from '../../components/ui';

//   bill: the bill to defer (null when closed); onDeferred(message) once it is added
export function DeferDialog({ bill, onClose, onDeferred }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const [shownFor, setShownFor] = useState(null);
  const billId = bill?.id ?? null;
  if (billId !== shownFor) {
    setShownFor(billId);
    setError(null);
  }

  if (!bill) return <Dialog open={false} title="Add to next installment" onClose={onClose} />;

  const amount = formatMoney(bill.totalAmount, bill.currency);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      onDeferred(`${amount} added to your next installment. Your extra hours are now active.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      title="Add to your next installment?"
      description={`${amount} will be added to your next university installment as a deferred charge. Your extra hours become active right away, and nothing is charged to your wallet or card now.`}
      onClose={onClose}
      onSubmit={submit}
      submitting={submitting}
      submitLabel="Add to next installment"
      submitVariant="primary"
    >
      <div className="stack">
        <DescriptionList
          columns={2}
          items={[
            { label: 'Amount', value: <strong className="tabular">{amount}</strong> },
            { label: 'Added to', value: bill.installmentLabel },
            { label: 'Courses', value: bill.items.map((item) => item.courseCode).join(', '), wide: true },
          ]}
        />
        <p className="text-footnote text-secondary">
          Once confirmed, you cannot switch this request to paying now.
        </p>
        {error && (
          <Notice tone="danger" title="Could not add it to your installment">
            {error}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}

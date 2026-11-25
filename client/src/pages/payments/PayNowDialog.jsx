// Req 91: how to pay an approved extra-hours bill now. The wallet pays the whole amount or nothing
// (no split payments), so it is offered only when the balance covers it. The card goes through the
// sandbox gateway, which the page opens when this dialog hands over (onCard).
// Paying confirms Pay now (req 90): afterwards the amount can no longer be moved to the installment.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { Dialog, Icon, Notice } from '../../components/ui';

// Why the wallet cannot pay this bill, or null when it can
function walletProblem(wallet, amount) {
  if (!wallet) return 'You have no wallet balance yet.';
  if (wallet.status === 'frozen') return 'Your wallet is frozen.';
  if (wallet.balance < amount) return 'Your balance does not cover the full amount.';
  return null;
}

//   bill: the bill to pay (null when closed); wallet: { balance, currency, status } or null
//   onPaid(message): paid from the wallet; onCard(bill): continue to the card gateway
export function PayNowDialog({ bill, wallet, onClose, onPaid, onCard }) {
  const [method, setMethod] = useState('wallet');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Every opening starts on the wallet when it can pay, otherwise on the card
  const [shownFor, setShownFor] = useState(null);
  const problem = bill ? walletProblem(wallet, bill.totalAmount) : null;
  const billId = bill?.id ?? null;
  if (billId !== shownFor) {
    setShownFor(billId);
    setMethod(problem ? 'card' : 'wallet');
    setError(null);
  }

  if (!bill) return <Dialog open={false} title="Pay now" onClose={onClose} />;

  const amount = formatMoney(bill.totalAmount, bill.currency);

  const submit = async () => {
    if (method === 'card') {
      onCard(bill);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/payments/${bill.id}/pay-with-wallet`);
      onPaid(`${amount} paid from your wallet. Your extra hours are now active.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      title="Pay now"
      description={`${bill.reference} · ${bill.term?.name ?? 'Extra hours'} · ${bill.creditHours} credit hours`}
      onClose={onClose}
      onSubmit={submit}
      submitting={submitting}
      submitLabel={method === 'wallet' ? `Pay ${amount} from wallet` : 'Continue to card payment'}
      submitVariant="primary"
    >
      <div className="stack">
        <p className="paynow-amount">
          <span className="text-secondary">Amount due</span>
          <strong className="tabular" data-testid="paynow-amount">
            {amount}
          </strong>
        </p>

        <div className="paynow-methods" role="radiogroup" aria-label="Payment method">
          <label className={`paynow-method${method === 'wallet' ? ' is-on' : ''}${problem ? ' is-disabled' : ''}`}>
            <input
              type="radio"
              name="paynow-method"
              value="wallet"
              checked={method === 'wallet'}
              disabled={Boolean(problem)}
              onChange={() => setMethod('wallet')}
              data-testid="paynow-wallet"
            />
            <Icon name="wallet" size={20} />
            <span className="stack-xs">
              <strong>Wallet balance</strong>
              <span className="text-footnote text-secondary">
                {wallet ? `Balance ${formatMoney(wallet.balance, wallet.currency)}` : 'No balance yet'}
                {problem && ` · ${problem} Top up from your Wallet page or pay by card.`}
              </span>
            </span>
          </label>

          <label className={`paynow-method${method === 'card' ? ' is-on' : ''}`}>
            <input
              type="radio"
              name="paynow-method"
              value="card"
              checked={method === 'card'}
              onChange={() => setMethod('card')}
              data-testid="paynow-card"
            />
            <Icon name="shield" size={20} />
            <span className="stack-xs">
              <strong>Card</strong>
              <span className="text-footnote text-secondary">
                Debit or credit card through the sandbox gateway. Your card details are never stored.
              </span>
            </span>
          </label>
        </div>

        {bill.canDefer && (
          <p className="text-footnote text-secondary">
            Paying now confirms this choice: the amount can no longer be added to your next installment.
          </p>
        )}

        {error && (
          <Notice tone="danger" title="The payment did not go through">
            {error}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}

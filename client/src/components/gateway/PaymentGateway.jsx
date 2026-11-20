// The card payment page of the sandbox gateway: a sheet that slides in from the right over whatever
// page asked for a payment, leaving a strip of that page visible on the left.
//
//   <PaymentGateway open purpose="wallet_top_up" amount={25000} onClose={...} onPaid={...} />
//   <PaymentGateway open purpose="extra_hours" financialRecordId={bill.id} amount={bill.totalAmount} ... />
//
//   open       whether the sheet is showing
//   purpose    what is being paid, one of PURPOSES below (the API's checkout purposes)
//   amount     whole piasters; fixed by the caller before the sheet opens. For a bill it is only shown:
//              the server charges the bill's own total
//   financialRecordId  the bill an extra_hours payment settles (req 91)
//   onClose    the student left: closed it, or pressed Done after paying
//   onPaid({ checkout, wallet })  the payment was approved (called before the student presses Done)
//
// How a payment runs: opening the sheet opens a checkout (a pending PAY- payment) and loads the cards
// saved to the student's account. Pay sends the card to the API, where the sandbox bank checks it
// against the cards it issued (expiry against today's date, security code, balance). A declined card
// is saved as a failed attempt and a new attempt is opened; closing cancels it.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { Badge, Button, DescriptionList, Icon, Notice } from '../ui';
import { PaymentCardForm } from '../PaymentCard/PaymentCardForm.jsx';
import './gateway.css';

const PURPOSES = {
  wallet_top_up: {
    label: 'Wallet top-up',
    paid: (amount) => `${amount} was added to your wallet.`,
  },
  extra_hours: {
    label: 'Extra credit hours',
    paid: (amount) => `${amount} was paid. Your extra hours are now active.`,
  },
};

// What the API is asked to open: a bill's amount is its total on the server, so only its id is sent
const checkoutBody = (purpose, amount, financialRecordId, retryOf) =>
  purpose === 'extra_hours'
    ? { purpose, financialRecordId, ...(retryOf && { retryOf }) }
    : { purpose, amount, ...(retryOf && { retryOf }) };

// How long the sheet takes to slide away (gateway.css), after which its content is unmounted
const EXIT_MS = 320;
// The payment shows as processing for at least this long, like a real provider would
const PROCESSING_MS = 1200;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function PaymentGateway({ open, purpose, amount, financialRecordId, currency = 'EGP', onClose, onPaid }) {
  const dialogRef = useRef(null);
  // Set by the checkout inside: closing has to cancel an open checkout, and is refused mid-payment
  const closeRef = useRef(null);
  // The content outlives `open` by the length of the exit, so the sheet slides away with it inside
  const [exiting, setExiting] = useState(false);
  // Every opening is a new checkout with nothing left over from the one before
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession((n) => n + 1);
    else setExiting(true);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open || !exiting) return undefined;
    const timer = setTimeout(() => setExiting(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, exiting]);

  const requestClose = () => (closeRef.current ? closeRef.current() : onClose());

  return (
    <dialog
      ref={dialogRef}
      className="gateway-sheet"
      aria-labelledby="gateway-title"
      data-testid="payment-gateway"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      // The strip of the page beside the sheet is the dialog's backdrop: a click there closes it
      onClick={(event) => event.target === dialogRef.current && requestClose()}
    >
      {(open || exiting) && (
        <Checkout
          key={session}
          purpose={purpose}
          amount={amount}
          financialRecordId={financialRecordId}
          currency={currency}
          closeRef={closeRef}
          onClose={onClose}
          onPaid={onPaid}
        />
      )}
    </dialog>
  );
}

function Checkout({ purpose, amount, financialRecordId, currency, closeRef, onClose, onPaid }) {
  // opening → ready ⇄ processing → paid; unavailable when no checkout could be opened
  const [phase, setPhase] = useState('opening');
  const [checkout, setCheckout] = useState(null);
  const [problem, setProblem] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [saved, setSaved] = useState({ status: 'loading', cards: [] });
  const opening = useRef(null);

  const kind = PURPOSES[purpose] ?? { label: 'Payment', paid: (text) => `${text} was paid.` };
  const price = formatMoney(amount, currency);

  // One checkout per opening of the sheet. The request is kept in a ref so React's development
  // double-run of effects reuses it instead of opening a second checkout.
  useEffect(() => {
    let ignore = false;
    if (!opening.current) opening.current = api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId));
    opening.current.then(
      (result) => {
        if (ignore) return;
        setCheckout(result.checkout);
        setPhase('ready');
      },
      (error) => {
        if (ignore) return;
        setProblem(error.message);
        setPhase('unavailable');
      }
    );
    return () => {
      ignore = true;
    };
  }, [purpose, amount, financialRecordId]);

  // The cards saved to the student's account, offered above the card fields
  useEffect(() => {
    let ignore = false;
    api.get('/gateway/cards').then(
      (result) => !ignore && setSaved({ status: 'ready', cards: result.cards }),
      () => !ignore && setSaved({ status: 'error', cards: [] })
    );
    return () => {
      ignore = true;
    };
  }, []);

  const retryOpening = () => {
    opening.current = api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId));
    setProblem(null);
    setPhase('opening');
    opening.current.then(
      (result) => {
        setCheckout(result.checkout);
        setPhase('ready');
      },
      (error) => {
        setProblem(error.message);
        setPhase('unavailable');
      }
    );
  };

  // Closing is refused while the payment is being processed; an open checkout is cancelled
  const close = () => {
    if (phase === 'processing') return;
    if (checkout && phase !== 'paid') {
      api.post(`/gateway/checkouts/${checkout.reference}/cancel`).catch(() => {});
    }
    onClose();
  };
  useEffect(() => {
    closeRef.current = close;
    return () => {
      closeRef.current = null;
    };
  });

  // Returns false when the card was not charged, so the form keeps what was typed
  const pay = async ({ number, name, month, year, cvv }) => {
    setPhase('processing');
    setProblem(null);
    try {
      // The bank checks the card on the server; the page only shows its answer
      const [result] = await Promise.all([
        api.post(`/gateway/checkouts/${checkout.reference}/complete`, { card: { number, name, month, year, cvv } }),
        wait(PROCESSING_MS),
      ]);
      if (result.checkout.status === 'paid') {
        setReceipt(result);
        setPhase('paid');
        onPaid?.(result);
        return true;
      }
      // Declined: that attempt is on record as failed; the next try is a new attempt
      setProblem(`${result.checkout.failureReason}. Nothing was charged. Check with your bank or try another card.`);
      const retry = await api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId, checkout.reference));
      setCheckout(retry.checkout);
      setPhase('ready');
      return false;
    } catch (error) {
      setProblem(error.message);
      setPhase('ready');
      return false;
    }
  };

  return (
    <div className="gateway" data-phase={phase}>
      <header className="gateway-header">
        <Button
          variant="plain"
          icon="close"
          iconOnly
          label="Close and cancel payment"
          onClick={close}
          disabled={phase === 'processing'}
          data-testid="gateway-close"
        />
        <div className="gateway-heading">
          <h2 id="gateway-title" className="text-title3">
            Card payment
          </h2>
          <Badge tone="warning">Sandbox</Badge>
        </div>
        <p className="gateway-amount">
          <span>{kind.label}</span>
          <strong className="tabular" data-testid="gateway-amount">
            {price}
          </strong>
        </p>
      </header>

      <div className="gateway-body">
        {phase === 'paid' ? (
          <Receipt receipt={receipt} message={kind.paid(price)} currency={currency} onDone={onClose} />
        ) : phase === 'unavailable' ? (
          <div className="gateway-message">
            <Notice
              tone="danger"
              title="The payment page could not be opened"
              action={
                <Button size="sm" onClick={retryOpening}>
                  Try again
                </Button>
              }
            >
              {problem}
            </Notice>
          </div>
        ) : (
          <PaymentCardForm
            onSubmit={pay}
            submitLabel={`Pay ${price}`}
            submitDisabled={phase === 'opening'}
            savedCards={saved.cards}
            savedCardsStatus={saved.status}
            notice={
              problem && (
                <div data-testid="gateway-problem">
                  <Notice tone="danger" title="Payment not completed">
                    {problem}
                  </Notice>
                </div>
              )
            }
            summary={
              <div className="gateway-summary">
                <dl>
                  <div>
                    <dt>Paying for</dt>
                    <dd>{kind.label}</dd>
                  </div>
                  <div>
                    <dt>Amount</dt>
                    <dd className="tabular">{price}</dd>
                  </div>
                  <div>
                    <dt>Checkout</dt>
                    <dd className="tabular" data-testid="gateway-reference">
                      {checkout ? `${checkout.reference}${checkout.attemptNo > 1 ? ` · attempt ${checkout.attemptNo}` : ''}` : 'Opening…'}
                    </dd>
                  </div>
                </dl>
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}

function Receipt({ receipt, message, currency, onDone }) {
  const { checkout, wallet } = receipt;
  return (
    <div className="gateway-message gateway-receipt" data-testid="gateway-receipt">
      <span className="gateway-receipt-mark">
        <Icon name="check" size={28} />
      </span>
      <h3 className="text-title2">Payment approved</h3>
      <p className="text-secondary">{message}</p>
      <DescriptionList
        columns={2}
        items={[
          { label: 'Amount', value: <span className="tabular">{formatMoney(checkout.amount, currency)}</span> },
          { label: 'Paid on', value: formatDateTime(checkout.paidAt) },
          { label: 'Payment reference', value: <span className="tabular">{checkout.reference}</span> },
          wallet && { label: 'Wallet entry', value: <span className="tabular">{wallet.ledgerReference}</span> },
          { label: 'Gateway transaction', value: <span className="mono">{checkout.transactionRef}</span>, wide: true },
          wallet && {
            label: 'New wallet balance',
            value: (
              <strong className="tabular" data-testid="gateway-new-balance">
                {formatMoney(wallet.balance, wallet.currency)}
              </strong>
            ),
            wide: true,
          },
        ]}
      />
      <Button variant="primary" onClick={onDone} data-testid="gateway-done">
        Done
      </Button>
    </div>
  );
}

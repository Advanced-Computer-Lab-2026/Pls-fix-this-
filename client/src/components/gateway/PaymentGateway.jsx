// The card payment page (Stripe sandbox): a sheet that slides in from the right over whatever page
// asked for a payment, leaving a strip of that page visible on the left.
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
//   onPaid({ checkout, wallet })  the server confirmed the payment (called before the student presses Done)
//
// How a payment runs: opening the sheet opens a checkout on the API (a pending PAY- payment and a
// Stripe PaymentIntent). The card is typed into the card form, whose number, expiry and security code
// are Stripe's own hosted fields (StripeCardForm), so card data never passes through this app. Stripe
// then tells the API through its webhook, and only that pays the checkout, so after Stripe takes the
// card this page asks the API until it says paid.
import { useEffect, useRef, useState } from 'react';
import { Elements } from '@stripe/react-stripe-js';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { stripePromise } from '../../lib/stripe.js';
import { Badge, Button, DescriptionList, Icon, Notice } from '../ui';
import { StripeCardForm } from '../PaymentCard/StripeCardForm.jsx';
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
const checkoutBody = (purpose, amount, financialRecordId) =>
  purpose === 'extra_hours' ? { purpose, financialRecordId } : { purpose, amount };

// How long the sheet takes to slide away (gateway.css), after which its content is unmounted
const EXIT_MS = 320;
// After Stripe takes the card, the API is asked this often, this many times, whether its webhook
// has arrived
const POLL_MS = 1000;
const POLL_TRIES = 15;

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
  // opening → ready ⇄ processing → confirming → paid (or received, if the webhook is slow);
  // unavailable when no checkout could be opened
  const [phase, setPhase] = useState(stripePromise ? 'opening' : 'unavailable');
  const [checkout, setCheckout] = useState(null);
  const [clientSecret, setClientSecret] = useState(null);
  const [problem, setProblem] = useState(
    stripePromise ? null : 'Card payments are not configured yet (the Stripe publishable key is missing).'
  );
  // Stripe took the card but the API refunded it instead of applying it (shown instead of the form)
  const [refunded, setRefunded] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [saved, setSaved] = useState({ status: 'loading', cards: [] });
  const opening = useRef(null);
  // Polling stops once the sheet is gone
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const kind = PURPOSES[purpose] ?? { label: 'Payment', paid: (text) => `${text} was paid.` };
  const price = formatMoney(amount, currency);

  const open = () => {
    opening.current = api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId));
    return opening.current;
  };
  const opened = (result) => {
    setCheckout(result.checkout);
    setClientSecret(result.clientSecret);
    setPhase('ready');
  };
  const notOpened = (error) => {
    setProblem(error.message);
    setPhase('unavailable');
  };

  // One checkout per opening of the sheet. The request is kept in a ref so React's development
  // double-run of effects reuses it instead of opening a second checkout.
  useEffect(() => {
    if (!stripePromise) return undefined;
    let ignore = false;
    (opening.current ?? open()).then(
      (result) => !ignore && opened(result),
      (error) => !ignore && notOpened(error)
    );
    return () => {
      ignore = true;
    };
  }, [purpose, amount, financialRecordId]);

  // The cards saved to the student's account on Stripe, offered above the card fields
  useEffect(() => {
    if (!stripePromise) return undefined;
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
    setProblem(null);
    setPhase('opening');
    open().then(opened, notOpened);
  };

  // Closing is refused while Stripe is taking the card; an unpaid checkout is cancelled
  const close = () => {
    if (phase === 'processing' || phase === 'confirming') return;
    if (checkout && phase !== 'paid' && phase !== 'received') {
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

  // Stripe took the card. The API decides when its webhook arrives; until then the page waits.
  const confirmed = async () => {
    setPhase('confirming');
    for (let i = 0; i < POLL_TRIES; i += 1) {
      await wait(POLL_MS);
      if (!alive.current) return;
      let result;
      try {
        result = await api.get(`/gateway/checkouts/${checkout.reference}`);
      } catch {
        continue;
      }
      if (!alive.current) return;
      if (result.checkout.status === 'paid') {
        setReceipt(result);
        setPhase('paid');
        onPaid?.(result);
        return;
      }
      if (result.checkout.status === 'failed') {
        // Taken by Stripe but refused here (e.g. the bill was settled another way): it was refunded
        setProblem(`${result.checkout.failureReason}. The money goes back to your card.`);
        setRefunded(true);
        setPhase('unavailable');
        return;
      }
    }
    setPhase('received');
  };

  // The form hands over Stripe's card field, or a saved card and the security code typed for it;
  // Stripe charges the card (3D Secure opens in its own window over the page when the bank asks for
  // it). A decline keeps the form as it was.
  const pay = async ({ stripe, card, name, savedCardId, cvc }) => {
    setPhase('processing');
    setProblem(null);
    const { error } = await stripe.confirmCardPayment(
      clientSecret,
      savedCardId
        ? { payment_method: savedCardId, payment_method_options: { card: { cvc } } }
        : { payment_method: { card, billing_details: { name } } }
    );
    if (error) {
      setProblem(`${error.message ?? 'The payment could not be completed.'} Nothing was charged. Try again or use another card.`);
      setPhase('ready');
      return;
    }
    await confirmed();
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
          disabled={phase === 'processing' || phase === 'confirming'}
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
        ) : phase === 'received' ? (
          <div className="gateway-message" data-testid="gateway-received">
            <Notice tone="info" title="Payment received">
              Stripe accepted your card. It can take a moment to show here; your{' '}
              {purpose === 'wallet_top_up' ? 'balance' : 'bill'} will update shortly.
            </Notice>
            <Button variant="primary" onClick={onClose} data-testid="gateway-done">
              Done
            </Button>
          </div>
        ) : phase === 'unavailable' ? (
          <div className="gateway-message">
            <Notice
              tone="danger"
              title={refunded ? 'Payment not applied' : 'The payment page could not be opened'}
              action={
                stripePromise &&
                !refunded && (
                  <Button size="sm" onClick={retryOpening}>
                    Try again
                  </Button>
                )
              }
            >
              {problem}
            </Notice>
          </div>
        ) : (
          <Elements stripe={stripePromise}>
            <StripeCardForm
              onSubmit={pay}
              submitLabel={phase === 'confirming' ? 'Confirming payment…' : `Pay ${price}`}
              submitDisabled={!clientSecret || phase === 'confirming'}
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
                        {checkout ? checkout.reference : 'Opening…'}
                      </dd>
                    </div>
                  </dl>
                </div>
              }
            />
          </Elements>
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
          wallet?.ledgerReference && { label: 'Wallet entry', value: <span className="tabular">{wallet.ledgerReference}</span> },
          { label: 'Stripe payment', value: <span className="mono">{checkout.transactionRef}</span>, wide: true },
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

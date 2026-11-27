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
// How a payment runs (Stripe sandbox): opening the sheet opens a checkout (a pending PAY- payment
// with a Stripe PaymentIntent) and loads the Stripe test cards saved to the student's account. Pay
// sends the typed card straight to Stripe (lib/stripe.js, never our server) and confirms the intent;
// 3D Secure opens in Stripe's own window. Stripe's webhook tells the server, which marks the payment
// paid; the page polls the checkout until it is. A declined card is saved as a failed attempt and a
// new attempt is opened; closing cancels it.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { createCardPaymentMethod, stripePromise } from '../../lib/stripe.js';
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

// After Stripe accepts the card, the checkout is read again this often until Stripe's webhook has
// marked it paid, for at most this long
const POLL_EVERY_MS = 1000;
const POLL_LIMIT_MS = 15000;

const NOT_CONFIGURED = 'Card payments are not configured (VITE_STRIPE_PUBLISHABLE_KEY is missing)';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What the student is told when the card was not charged
const declined = (message) => `${String(message).replace(/\.$/, '')}. Nothing was charged. Check with your bank or try another card.`;

// The checkout once Stripe's webhook has settled it (paid, or failed when the money had to be given
// back), or as it still is when the time is up → { checkout, wallet }
async function settledCheckout(reference) {
  const deadline = Date.now() + POLL_LIMIT_MS;
  for (;;) {
    const result = await api.get(`/gateway/checkouts/${reference}`);
    if (['paid', 'failed'].includes(result.checkout.status) || Date.now() >= deadline) return result;
    await wait(POLL_EVERY_MS);
  }
}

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
  // opening → ready ⇄ processing → paid, or received when Stripe took the card but its webhook has not
  // reached the server yet; unavailable when no checkout could be opened (or Stripe is not configured)
  const [phase, setPhase] = useState(stripePromise ? 'opening' : 'unavailable');
  const [checkout, setCheckout] = useState(null);
  // The PaymentIntent's client secret: what lets this page confirm the checkout with Stripe
  const [clientSecret, setClientSecret] = useState(null);
  const [problem, setProblem] = useState(stripePromise ? null : NOT_CONFIGURED);
  const [receipt, setReceipt] = useState(null);
  const [saved, setSaved] = useState({ status: 'loading', cards: [] });
  const opening = useRef(null);

  const kind = PURPOSES[purpose] ?? { label: 'Payment', paid: (text) => `${text} was paid.` };
  const price = formatMoney(amount, currency);

  const opened = (result) => {
    setCheckout(result.checkout);
    setClientSecret(result.clientSecret);
  };

  // One checkout per opening of the sheet. The request is kept in a ref so React's development
  // double-run of effects reuses it instead of opening a second checkout.
  useEffect(() => {
    if (!stripePromise) return undefined;
    let ignore = false;
    if (!opening.current) opening.current = api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId));
    opening.current.then(
      (result) => {
        if (ignore) return;
        opened(result);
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
    if (!stripePromise) return;
    opening.current = api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId));
    setProblem(null);
    setPhase('opening');
    opening.current.then(
      (result) => {
        opened(result);
        setPhase('ready');
      },
      (error) => {
        setProblem(error.message);
        setPhase('unavailable');
      }
    );
  };

  // Closing is refused while the payment is being processed; an open checkout is cancelled (never one
  // Stripe has already charged)
  const close = () => {
    if (phase === 'processing') return;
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

  // The next attempt after this one failed: that attempt stays on record as failed
  const openNextAttempt = async () => {
    opened(await api.post('/gateway/checkouts', checkoutBody(purpose, amount, financialRecordId, checkout.reference)));
  };

  // Returns false when the card was not charged, so the form keeps what was typed
  const pay = async ({ number, name, month, year, cvv }) => {
    setPhase('processing');
    setProblem(null);
    const shown = wait(PROCESSING_MS);
    try {
      const stripe = await stripePromise;

      // The card goes straight to Stripe. If Stripe cannot read it, no attempt was made, so the same
      // checkout stays open.
      let paymentMethod;
      try {
        paymentMethod = await createCardPaymentMethod({ number, name, month, year, cvv });
      } catch (error) {
        await shown;
        setProblem(declined(error.message));
        setPhase('ready');
        return false;
      }

      // Stripe charges the card (3D Secure opens in Stripe's own window when the card asks for it)
      const { error } = await stripe.confirmCardPayment(clientSecret, { payment_method: paymentMethod.id });
      if (error) {
        await shown;
        setProblem(declined(error.message));
        await openNextAttempt();
        setPhase('ready');
        return false;
      }

      // Stripe accepted the card; the server learns it from Stripe's webhook
      const [result] = await Promise.all([settledCheckout(checkout.reference), shown]);
      if (result.checkout.status === 'paid') {
        setReceipt(result);
        setPhase('paid');
        onPaid?.(result);
        return true;
      }
      if (result.checkout.status === 'failed') {
        // Stripe took the money but it could not be applied, so it was given back (the reason says why)
        setProblem(result.checkout.failureReason);
        await openNextAttempt().catch(() => {});
        setPhase('ready');
        return false;
      }
      setPhase('received');
      return true;
    } catch (error) {
      await shown;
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
        ) : phase === 'received' ? (
          <div className="gateway-message" data-testid="gateway-received">
            <Notice
              tone="success"
              title="Payment received"
              action={
                <Button size="sm" variant="primary" onClick={onClose} data-testid="gateway-done">
                  Done
                </Button>
              }
            >
              Stripe accepted your card; your balance will update shortly.
            </Notice>
          </div>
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
    <div className="gateway-receipt-wrap" data-testid="gateway-receipt">
      {/* Accent stripe at the top */}
      <div className="gateway-receipt-stripe" aria-hidden="true" />

      <div className="gateway-receipt-body">
        {/* Success mark + headline */}
        <div className="gateway-receipt-hero">
          <span className="gateway-receipt-mark">
            <Icon name="check" size={26} />
          </span>
          <div>
            <h3 className="gateway-receipt-title">Payment approved</h3>
            <p className="gateway-receipt-subtitle">{message}</p>
          </div>
        </div>

        {/* POS Printer Slot Simulation */}
        <div className="pos-printer-container">
          <div className="pos-printer-slot">
            <div className="pos-printer-slot-lip" />
          </div>

          <div className="pos-paper-viewport">
            {/* Authentic POS receipt slip */}
            <div className="gateway-receipt-card pos-printed-paper theme-light">
              {/* Slip Header */}
              <div className="receipt-slip-header">
                <div className="receipt-slip-title-row">
                  <span className="receipt-slip-brand">Advisely</span>
                  <span className="receipt-slip-meta mono">SLIP #{checkout.reference}</span>
                </div>
                <div className="receipt-slip-dotted-line" />
                <div className="receipt-badge-row">
                  <span className="receipt-pill-badge active">Extra Hours</span>
                  <span className="receipt-pill-badge">Approved</span>
                </div>
              </div>

              {/* Dotted Receipt Field Rows */}
              <div className="receipt-slip-fields">
                <div className="receipt-slip-row">
                  <span className="receipt-slip-key">AMOUNT</span>
                  <span className="receipt-slip-leader" />
                  <strong className="receipt-slip-val tabular">{formatMoney(checkout.amount, currency)}</strong>
                </div>

                <div className="receipt-slip-row">
                  <span className="receipt-slip-key">PAID ON</span>
                  <span className="receipt-slip-leader" />
                  <span className="receipt-slip-val tabular">{formatDateTime(checkout.paidAt)}</span>
                </div>

                <div className="receipt-slip-row">
                  <span className="receipt-slip-key">GATEWAY TX</span>
                  <span className="receipt-slip-leader" />
                  <span className="receipt-slip-val mono">{checkout.transactionRef}</span>
                </div>

                {wallet && (
                  <div className="receipt-slip-row">
                    <span className="receipt-slip-key">WALLET</span>
                    <span className="receipt-slip-leader" />
                    <span className="receipt-slip-val tabular">{wallet.ledgerReference}</span>
                  </div>
                )}

                {wallet && (
                  <div className="receipt-slip-row">
                    <span className="receipt-slip-key">NEW BALANCE</span>
                    <span className="receipt-slip-leader" />
                    <strong className="receipt-slip-val tabular" data-testid="gateway-new-balance">
                      {formatMoney(wallet.balance, wallet.currency)}
                    </strong>
                  </div>
                )}
              </div>

              <div className="receipt-slip-divider-dashed" />

              {/* Footnote matching image style */}
              <div className="receipt-slip-footer-text">
                <span>1 × extra credit hours payment</span>
                <span className="receipt-status-ok">Verified ✓</span>
              </div>

              {/* Action Button styled as the solid pill button from the reference image */}
              <div className="receipt-slip-btn-wrap">
                <button
                  type="button"
                  className="receipt-slip-button"
                  onClick={onDone}
                  data-testid="gateway-done"
                >
                  Done
                </button>
              </div>

              {/* Jagged / serrated zigzag cut bottom edge */}
              <div className="pos-receipt-tear" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

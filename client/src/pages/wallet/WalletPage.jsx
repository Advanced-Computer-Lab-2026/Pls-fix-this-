// Req 89: an advising student's wallet balance and every credit and debit. Amounts are stored in
// piasters. Normal students may open this page, but the API refuses them, so they see a notice.
// The balance is a charcoal card like a bank card, with what has been credited and debited in
// total beside it; the history is grouped by month, credits marked with an accent "+", debits with a
// charcoal "−", each row keeping its source, reference, date and the balance after it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Spinner, StatusBadge, useToast } from '../../components/ui';
import { PaymentGateway } from '../../components/gateway/PaymentGateway.jsx';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { TopUpDialog } from './TopUpDialog.jsx';
import { groupByMonth, walletTotals } from './walletFormat.js';
import './wallet.css';

const SOURCE_LABELS = {
  extra_hours_payment: 'Extra hours payment',
  refund: 'Refund',
  admin_adjustment: 'Adjustment',
  opening_balance: 'Opening balance',
  wallet_top_up: 'Card top-up',
};

// How many entries the history card shows before it scrolls
const VISIBLE_ENTRIES = 5;

// The entries, month by month. Past the first five the list scrolls inside the card: its height is
// measured to end at the fifth entry (rows change height as the card narrows, so it is measured,
// not fixed), and again whenever the card is resized.
function HistoryList({ months, currency }) {
  const scrollRef = useRef(null);
  const [maxHeight, setMaxHeight] = useState(null);
  const total = months.reduce((sum, month) => sum + month.entries.length, 0);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return undefined;
    const measure = () => {
      const fifth = scroller.querySelectorAll('.wallet-row')[VISIBLE_ENTRIES - 1];
      // The list is the rows' offset parent, so this is the fifth row's bottom inside it
      setMaxHeight(total > VISIBLE_ENTRIES && fifth ? fifth.offsetTop + fifth.offsetHeight + 2 : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [months, total]);

  const scrolls = maxHeight !== null;
  return (
    <div
      ref={scrollRef}
      className={`wallet-history-list${scrolls ? ' is-scrolling' : ''}`}
      // Five entries, but never taller than most of the screen (on a phone five tall rows would not fit)
      style={scrolls ? { maxHeight: `min(${maxHeight}px, 70vh)` } : undefined}
      // A list that scrolls can be scrolled from the keyboard too
      tabIndex={scrolls ? 0 : undefined}
      role={scrolls ? 'region' : undefined}
      aria-label={scrolls ? `Wallet history, ${total} entries` : undefined}
      data-testid="wallet-history-list"
    >
      {months.map((month) => (
        <div key={month.key} className="wallet-month">
          <h3 className="wallet-month-title">{month.label}</h3>
          <ul className="wallet-rows">
            {month.entries.map((entry) => (
              <HistoryRow key={entry.reference} entry={entry} currency={currency} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function HistoryRow({ entry, currency }) {
  const credit = entry.type === 'credit';
  return (
    <li className={`wallet-row ${credit ? 'is-credit' : 'is-debit'}`} data-testid="wallet-history-row">
      <span className="wallet-row-mark" aria-hidden="true">
        {credit ? '+' : '−'}
      </span>
      <span className="wallet-row-text">
        <strong>
          {credit ? 'Credit' : 'Debit'} · {SOURCE_LABELS[entry.source] ?? entry.source}
        </strong>
        <span>
          <span className="wallet-reference">Ref {entry.reference}</span> · {formatDateTime(entry.createdAt)}
        </span>
      </span>
      <span className="wallet-row-amounts">
        <strong className={`tabular ${credit ? 'wallet-credit' : 'wallet-debit'}`} data-testid="wallet-amount">
          {credit ? '+' : '−'}
          {formatMoney(entry.amount, currency)}
        </strong>
        <span className="tabular">Balance {formatMoney(entry.balanceAfter, currency)}</span>
      </span>
    </li>
  );
}

export function WalletPage() {
  const { profile } = useSession();
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState(null);
  // Topping up: first the amount (a small dialog), then the card gateway with that amount
  const [choosingAmount, setChoosingAmount] = useState(false);
  const [topUp, setTopUp] = useState({ open: false, amount: 0, paid: false });
  const toast = useToast();

  // After a top-up the balance and the history are read again, so both show the new credit
  const reloadWallet = useCallback(() => api.get('/wallets/me').then(setWallet).catch(() => {}), []);

  const closeGateway = () => {
    if (topUp.paid) toast.success(`${formatMoney(topUp.amount, wallet?.currency)} added to your wallet`);
    setTopUp((current) => ({ ...current, open: false }));
  };

  useEffect(() => {
    let cancelled = false;
    api
      .get('/wallets/me')
      .then((data) => !cancelled && setWallet(data))
      .catch((err) => !cancelled && setError(err));

    return () => {
      cancelled = true;
    };
  }, []);

  const header = (
    <header className="page-header">
      <div>
        <p className="page-eyebrow">Advising student</p>
        <h1>Wallet</h1>
        <p>Your credit balance for extra-hours payments and refunds.</p>
      </div>
    </header>
  );

  if (error) {
    const notAvailable = error.status === 403;
    return (
      <div className="page lina-page" data-testid="wallet-page">
        {header}
        <div className="panel empty-state" data-testid={notAvailable ? 'wallet-unavailable' : 'wallet-error'}>
          <h2>{notAvailable ? 'Wallet not available' : error.status === 404 ? 'No wallet yet' : 'Could not load your wallet'}</h2>
          <p className="muted">
            {notAvailable
              ? 'Only advising students have a wallet.'
              : error.status === 404
                ? 'Your wallet is created when your first credit is added.'
                : error.message}
          </p>
        </div>
      </div>
    );
  }

  if (!wallet) return <Spinner fullPage label="Loading your wallet" />;

  const totals = walletTotals(wallet.history);
  const months = groupByMonth(wallet.history);

  return (
    <div className="page lina-page" data-testid="wallet-page">
      {header}

      <div className="wallet-layout">
        <div className="wallet-side">
          <section className="wallet-card" aria-label="Balance">
            <span className="wallet-card-ring" aria-hidden="true" />
            <div className="wallet-card-top">
              <strong className="wallet-card-brand">Advisely wallet</strong>
              {wallet.status === 'frozen' ? (
                <StatusBadge status="Frozen" tone="warning" testId="wallet-status" />
              ) : (
                <span className="wallet-card-status">Active</span>
              )}
            </div>
            <div>
              <span className="wallet-balance-label">Current balance</span>
              <span className="wallet-balance-amount tabular" data-testid="wallet-balance">
                {formatMoney(wallet.balance, wallet.currency)}
              </span>
            </div>
            {profile && (
              <span className="wallet-card-owner">
                {profile.fullName} · <span className="tabular">{profile.studentId}</span>
              </span>
            )}
          </section>

          <dl className="wallet-totals">
            <div>
              <dt>Credited in total</dt>
              <dd className="tabular wallet-credit">+{formatMoney(totals.credits, wallet.currency)}</dd>
            </div>
            <div>
              <dt>Debited in total</dt>
              <dd className="tabular">−{formatMoney(totals.debits, wallet.currency)}</dd>
            </div>
          </dl>

          {/* Adds credit by card through the sandbox payment gateway */}
          <Button
            variant="primary"
            icon="plus"
            onClick={() => setChoosingAmount(true)}
            disabled={wallet.status === 'frozen'}
            data-testid="wallet-top-up"
          >
            Top up
          </Button>
          {wallet.status === 'frozen' && (
            <p className="wallet-frozen-note">A frozen wallet cannot be topped up.</p>
          )}

          {/* Team 1: what is still to pay (req 88) and what was paid or deferred (req 97) */}
          <Link to="/payment-requests" className="btn btn-secondary btn-md" data-testid="view-payment-requests-link">
            Payment requests
          </Link>
          <Link to="/payment-history" className="btn btn-secondary btn-md" data-testid="view-payment-history-link">
            Payment &amp; deferred-charge history
          </Link>
        </div>

        <section className="panel wallet-history" aria-labelledby="wallet-history-title" data-testid="wallet-history">
          <h2 id="wallet-history-title">History</h2>
          {months.length === 0 ? (
            <p className="muted">No credits or debits yet</p>
          ) : (
            <HistoryList months={months} currency={wallet.currency} />
          )}
        </section>
      </div>

      <TopUpDialog
        open={choosingAmount}
        currency={wallet.currency}
        onClose={() => setChoosingAmount(false)}
        onContinue={(amount) => {
          setChoosingAmount(false);
          setTopUp({ open: true, amount, paid: false });
        }}
      />
      <PaymentGateway
        open={topUp.open}
        purpose="wallet_top_up"
        amount={topUp.amount}
        currency={wallet.currency}
        onClose={closeGateway}
        onPaid={() => {
          setTopUp((current) => ({ ...current, paid: true }));
          reloadWallet();
        }}
      />
    </div>
  );
}

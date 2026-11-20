// Req 89: an advising student's wallet balance and every credit and debit. Amounts are stored in
// piasters. Normal students may open this page, but the API refuses them, so they see a notice.
// The balance is a charcoal card like a bank card, with what has been credited and debited in
// total beside it; the history is grouped by month, credits marked with an accent "+", debits with a
// charcoal "−", each row keeping its source, reference, date and the balance after it.
import { useCallback, useEffect, useState } from 'react';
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
  const [approvedRequests, setApprovedRequests] = useState([]);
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

    api
      .get('/financial-records/my-approved')
      .then((res) => {
        if (!cancelled) {
          const list = res?.data ?? res?.records ?? [];
          setApprovedRequests(list);
        }
      })
      .catch(() => {});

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

          {/* Team 1: payments and deferred charges (req 97) */}
          <Link to="/payment-history" className="btn btn-secondary btn-md" data-testid="view-payment-history-link">
            Payment &amp; deferred-charge history
          </Link>
        </div>

        <section className="panel wallet-history" aria-labelledby="wallet-history-title" data-testid="wallet-history">
          <h2 id="wallet-history-title">History</h2>
          {months.length === 0 ? (
            <p className="muted">No credits or debits yet</p>
          ) : (
            months.map((month) => (
              <div key={month.key} className="wallet-month">
                <h3 className="wallet-month-title">{month.label}</h3>
                <ul className="wallet-rows">
                  {month.entries.map((entry) => (
                    <HistoryRow key={entry.reference} entry={entry} currency={wallet.currency} />
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
      </div>

      {/* Below the card and history. Team 1: the coordinator-approved extra-hours requests and their bills (req 88) */}
      {approvedRequests.length > 0 && (
        <section className="panel stack" aria-labelledby="approved-extra-hours-title">
          <h2 id="approved-extra-hours-title">Approved extra-hours requests</h2>
          <ul className="rows">
            {approvedRequests.map((req) => (
              <li key={req._id} className="inline-between" data-testid={`approved-extra-hours-${req.reference}`}>
                <span className="stack-xs">
                  <span className="inline">
                    <strong className="tabular">{req.reference}</strong>
                    <StatusBadge status={req.statusLabel || req.status} />
                  </span>
                  <span className="text-footnote text-secondary">
                    {req.items?.length || 0} course(s) · {req.items?.reduce((sum, it) => sum + (it.creditHours || 0), 0)} credit hours ·
                    Total <strong>{req.formattedTotal || formatMoney(req.totalAmount)}</strong>
                  </span>
                </span>
                <Link
                  to={`/financial-records/${req._id}`}
                  state={{ from: '/wallet' }}
                  className="btn btn-secondary btn-sm"
                  data-testid="view-extra-hours-btn"
                >
                  Cost breakdown &amp; details
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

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

// Req 89: an advising student's wallet balance and every credit and debit. Amounts are stored in
// piasters. Normal students may open this page, but the API refuses them, so they see a notice.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { DataTable, Spinner, StatusBadge } from '../../components/ui';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import './wallet.css';

const SOURCE_LABELS = {
  extra_hours_payment: 'Extra hours payment',
  refund: 'Refund',
  admin_adjustment: 'Adjustment',
  opening_balance: 'Opening balance',
};

function columns(currency) {
  return [
    { key: 'createdAt', header: 'Date', render: (e) => formatDateTime(e.createdAt) },
    {
      key: 'type',
      header: 'Type',
      render: (e) => <StatusBadge status={e.type === 'credit' ? 'Credit' : 'Debit'} tone={e.type === 'credit' ? 'success' : 'neutral'} />,
    },
    { key: 'source', header: 'Source', render: (e) => SOURCE_LABELS[e.source] ?? e.source },
    { key: 'reference', header: 'Reference', render: (e) => <span className="wallet-reference">{e.reference}</span> },
    {
      key: 'amount',
      header: 'Amount',
      numeric: true,
      render: (e) => (
        <span className={e.type === 'credit' ? 'wallet-credit' : 'wallet-debit'} data-testid="wallet-amount">
          {e.type === 'credit' ? '+' : '−'}
          {formatMoney(e.amount, currency)}
        </span>
      ),
    },
    { key: 'balanceAfter', header: 'Balance after', numeric: true, render: (e) => formatMoney(e.balanceAfter, currency) },
  ];
}

export function WalletPage() {
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState(null);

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
        <h1>Wallet</h1>
        <p>Your credit balance for extra-hours payments and refunds.</p>
      </div>
    </header>
  );

  if (error) {
    const notAvailable = error.status === 403;
    return (
      <div className="page" data-testid="wallet-page">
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

  return (
    <div className="page" data-testid="wallet-page">
      {header}

      <section className="panel wallet-balance" aria-label="Balance">
        <span className="wallet-balance-label">Current balance</span>
        <span className="wallet-balance-amount tabular" data-testid="wallet-balance">
          {formatMoney(wallet.balance, wallet.currency)}
        </span>
        {wallet.status === 'frozen' && <StatusBadge status="Frozen" tone="warning" testId="wallet-status" />}
      </section>

      <section className="stack" aria-labelledby="wallet-history-title">
        <h2 id="wallet-history-title">History</h2>
        <DataTable
          columns={columns(wallet.currency)}
          rows={wallet.history}
          rowKey="reference"
          emptyMessage="No credits or debits yet"
          caption="Wallet history, newest first"
          testId="wallet-history"
        />
      </section>
    </div>
  );
}

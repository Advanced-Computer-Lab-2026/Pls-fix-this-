// Req 97: Advising student views extra-hours payment and deferred-charge history
// including each record's settlement option and status.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, DataTable, Icon, Spinner, StatusBadge } from '../../components/ui';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import {
  financialStatusLabel,
  settlementOptionLabel,
} from '../financial/financialFormat.js';
import '../financial/financial.css';

export function PaymentHistoryPage() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filterType, setFilterType] = useState('all');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get('/payments/my-history')
      .then((res) => {
        if (!cancelled) {
          const list = res?.data ?? res?.history ?? [];
          setHistory(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || 'Failed to load payment history');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredHistory = history.filter((item) => {
    if (filterType === 'all') return true;
    return item.type === filterType;
  });

  const columns = [
    {
      key: 'reference',
      header: 'Reference',
      render: (r) => (
        <Link
          to={`/financial-records/${r.id}`}
          state={{ from: '/payment-history' }}
          className="financial-ref-link"
          style={{ fontWeight: 600, color: 'var(--color-primary)' }}
          data-testid={`history-ref-${r.reference}`}
        >
          {r.reference}
        </Link>
      ),
    },
    {
      key: 'type',
      header: 'Charge Type',
      render: (r) => (
        <span
          className="badge"
          style={{
            fontSize: '0.8rem',
            padding: '0.2rem 0.5rem',
            borderRadius: '4px',
            backgroundColor: r.type === 'deferred-charge' ? '#fef3c7' : '#e0e7ff',
            color: r.type === 'deferred-charge' ? '#92400e' : '#3730a3',
            fontWeight: 500,
          }}
        >
          {r.type === 'deferred-charge' ? 'Deferred Charge' : 'Extra Hours Payment'}
        </span>
      ),
    },
    {
      key: 'settlementOption',
      header: 'Settlement Option',
      render: (r) => settlementOptionLabel(r.settlementOption),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={r.statusLabel || financialStatusLabel(r.status)}
          testId={`history-status-${r.reference}`}
        />
      ),
    },
    {
      key: 'totalAmount',
      header: 'Amount',
      numeric: true,
      render: (r) => (
        <strong data-testid={`history-amount-${r.reference}`}>
          {r.formattedTotal || formatMoney(r.totalAmount)}
        </strong>
      ),
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (r) => formatDateTime(r.createdAt),
    },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <Button
          size="sm"
          icon="invoice"
          to={`/payments/receipts/${r.id}`}
          state={{ from: '/payment-history' }}
          data-testid={`history-receipt-btn-${r.reference}`}
        >
          {/* Req 94: a deferred bill gets a confirmation, never a receipt */}
          {['deferred', 'deferred_cancelled'].includes(r.status) ? 'View confirmation' : 'View receipt'}
        </Button>
      ),
    },
  ];

  if (loading) return <Spinner fullPage label="Loading payment and deferred-charge history..." />;

  return (
    <div className="page financial-records-page" data-testid="payment-history-page">
      <header className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Link to="/wallet" className="back-link" style={{ marginRight: '0.5rem' }}>
              <Icon name="arrowLeft" size={16} /> Back to wallet
            </Link>
          </div>
          <h1 style={{ marginTop: '0.5rem' }}>Payment & Deferred-Charge History</h1>
          <p className="muted">
            Track all your extra-hours payments and deferred tuition charges, including settlement options and status.
          </p>
        </div>
      </header>

      {error && (
        <div className="banner banner-danger" style={{ marginBottom: '1rem' }} data-testid="history-error">
          {error}
        </div>
      )}

      <div
        className="panel"
        style={{
          display: 'flex',
          gap: '1rem',
          alignItems: 'center',
          marginBottom: '1rem',
          padding: '0.75rem 1rem',
        }}
      >
        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Filter by:</span>
        <button
          type="button"
          className={`btn ${filterType === 'all' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ fontSize: '0.85rem', padding: '0.35rem 0.75rem' }}
          onClick={() => setFilterType('all')}
          data-testid="filter-all-btn"
        >
          All Records ({history.length})
        </button>
        <button
          type="button"
          className={`btn ${filterType === 'extra-hours-payment' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ fontSize: '0.85rem', padding: '0.35rem 0.75rem' }}
          onClick={() => setFilterType('extra-hours-payment')}
          data-testid="filter-payments-btn"
        >
          Extra-Hours Payments ({history.filter((h) => h.type === 'extra-hours-payment').length})
        </button>
        <button
          type="button"
          className={`btn ${filterType === 'deferred-charge' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ fontSize: '0.85rem', padding: '0.35rem 0.75rem' }}
          onClick={() => setFilterType('deferred-charge')}
          data-testid="filter-deferred-btn"
        >
          Deferred Charges ({history.filter((h) => h.type === 'deferred-charge').length})
        </button>
      </div>

      <section className="stack">
        <DataTable
          columns={columns}
          rows={filteredHistory}
          rowKey={(row) => row.id}
          empty={{
            icon: 'wallet',
            title: 'No payments or deferred charges yet',
            text: 'Requests you still have to pay or defer are on the Payment requests page.',
            action: (
              <Button to="/payment-requests" size="sm">
                Open payment requests
              </Button>
            ),
          }}
          label="Payment and deferred-charge history"
        />
      </section>
    </div>
  );
}

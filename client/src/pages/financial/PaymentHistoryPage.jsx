// Req 97: Advising student views extra-hours payment and deferred-charge history
// including each record's settlement option and status.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import {
  Button, ClearFilters, DataTable, FilterChips, FilterMenu, Icon, Panel, Spinner, StatusBadge, Toolbar,
} from '../../components/ui';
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
  // '' shows every record; otherwise the record type to show
  const [filterType, setFilterType] = useState('');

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

  const filteredHistory = filterType ? history.filter((item) => item.type === filterType) : history;
  const countOf = (type) => history.filter((item) => item.type === type).length;
  const typeOptions = [
    { value: 'extra-hours-payment', label: `Extra-hours payments (${countOf('extra-hours-payment')})` },
    { value: 'deferred-charge', label: `Deferred charges (${countOf('deferred-charge')})` },
  ];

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

      <Panel padded={false}>
        <Toolbar>
          <FilterChips>
            <FilterMenu
              label="Type"
              value={filterType}
              onChange={setFilterType}
              options={typeOptions}
              anyLabel={`All records (${history.length})`}
              testId="history-type-filter"
            />
            <ClearFilters visible={Boolean(filterType)} onClear={() => setFilterType('')} />
          </FilterChips>
        </Toolbar>

        <DataTable
          columns={columns}
          rows={filteredHistory}
          rowKey={(row) => row.id}
          empty={
            filterType
              ? { icon: 'wallet', title: 'No records of this type' }
              : {
                  icon: 'wallet',
                  title: 'No payments or deferred charges yet',
                  text: 'Requests you still have to pay or defer are on the Payment requests page.',
                  action: (
                    <Button to="/payment-requests" size="sm">
                      Open payment requests
                    </Button>
                  ),
                }
          }
          label="Payment and deferred-charge history"
        />
      </Panel>
    </div>
  );
}

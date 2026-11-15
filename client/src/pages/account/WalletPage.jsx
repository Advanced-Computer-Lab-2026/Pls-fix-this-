// Req 13: an advising student's wallet: the balance and every entry, newest first. Normal students
// have no wallet; they see why instead of an error.
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, DataTable, EmptyState, Notice, Pagination, Panel, Skeleton } from '../../components/ui';
import './account.css';

const SOURCES = {
  extra_hours_payment: 'Extra hours payment',
  refund: 'Refund',
  admin_adjustment: 'Adjustment',
  opening_balance: 'Opening balance',
};

const COLUMNS = [
  { key: 'createdAt', header: 'Date', render: (e) => <span className="tabular nowrap">{formatDateTime(e.createdAt)}</span> },
  {
    key: 'description',
    header: 'Description',
    render: (e) => (
      <span className="cell-two">
        <span>{e.description || SOURCES[e.source] || e.source}</span>
        <span className="mono">{e.reference}</span>
      </span>
    ),
  },
  { key: 'source', header: 'Kind', render: (e) => <Badge tone={e.type === 'credit' ? 'success' : 'neutral'}>{SOURCES[e.source] ?? e.source}</Badge> },
  {
    key: 'amount',
    header: 'Amount',
    align: 'end',
    render: (e) => (
      <span className={e.type === 'credit' ? 'amount-credit' : undefined}>
        {e.type === 'credit' ? '+' : '−'}
        {formatMoney(Math.abs(e.amount))}
      </span>
    ),
  },
  { key: 'balanceAfter', header: 'Balance', align: 'end', render: (e) => formatMoney(e.balanceAfter) },
];

export function WalletPage() {
  const [query, setQuery] = useQueryState();
  const { data: wallet, error } = useLoad(() => api.get('/wallets/me'), []);
  const paged = usePaged(wallet?.history ?? [], query.page, 12);

  if (error?.status === 403) {
    return (
      <>
        <PageHeader title="Wallet" />
        <Panel>
          <EmptyState icon="wallet" title="Wallets are for advising students">
            Normal students don’t pay through a wallet, so there’s nothing to show here.
          </EmptyState>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Wallet" subtitle="Your balance and every payment and refund." />
      <div className="stack">
        {error && <Notice tone="danger">{error.message}</Notice>}
        <Panel>
          <div className="inline-between">
            <div className="stack-xs">
              <span className="text-footnote text-secondary">Balance</span>
              {wallet ? <span className="wallet-balance">{formatMoney(wallet.balance, wallet.currency)}</span> : <Skeleton width="10rem" height="2.5rem" />}
            </div>
            {wallet && (
              <Badge tone={wallet.status === 'frozen' ? 'danger' : 'success'}>{wallet.status === 'frozen' ? 'Frozen' : 'Active'}</Badge>
            )}
          </div>
        </Panel>
        <Panel title="History" padded={false}>
          <DataTable
            label="Wallet history"
            columns={COLUMNS}
            rows={paged.pageRows}
            rowKey={(e) => e.reference}
            loading={!wallet && !error}
            empty={{ icon: 'wallet', title: 'No entries yet', text: 'Payments and refunds show up here.' }}
          />
          <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="entries" />
        </Panel>
      </div>
    </>
  );
}

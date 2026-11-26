// Req 88: an advising student's extra-hours requests that still need settling. Each approved request
// shows its courses, credit hours, price per hour, subtotals and total, with two actions:
//   Pay now (req 91): from the wallet balance or by card through the sandbox gateway
//   Defer to next installment (req 92): a deferred charge on the next installment; nothing is charged now
// Choosing either one confirms it (req 90). Requests of the same term are grouped together under the
// term's heading, but each one is still settled on its own: its own actions, dialog and payment.
// Requests the Coordinator rejected are listed read-only below.
// Settled requests move to Payment history (req 97). Amounts from the API are in piasters.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, DataTable, EmptyState, Notice, Panel, Skeleton, StatusBadge, useToast } from '../../components/ui';
import { PaymentGateway } from '../../components/gateway/PaymentGateway.jsx';
import { PayNowDialog } from './PayNowDialog.jsx';
import { DeferDialog } from './DeferDialog.jsx';
import './payments.css';

const itemColumns = (currency) => [
  {
    key: 'course',
    header: 'Course',
    render: (item) => (
      <span className="stack-xs">
        <strong className="tabular">{item.courseCode}</strong>
        {item.courseName && <span className="text-footnote text-secondary">{item.courseName}</span>}
      </span>
    ),
  },
  { key: 'creditHours', header: 'Credit hours', align: 'end', render: (item) => <span className="tabular">{item.creditHours}</span> },
  { key: 'pricePerHour', header: 'Price per hour', align: 'end', render: (item) => <span className="tabular nowrap">{formatMoney(item.pricePerHour, currency)}</span> },
  { key: 'subtotal', header: 'Subtotal', align: 'end', render: (item) => <span className="tabular nowrap">{formatMoney(item.subtotal, currency)}</span> },
];

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Bills of the same term go together. Terms keep the order of their most recently approved bill (the
// API sends bills newest first), and bills keep that order inside their term.
function groupByTerm(bills) {
  const groups = new Map();
  for (const bill of bills) {
    const key = bill.term?.id ?? 'no-term';
    if (!groups.has(key)) groups.set(key, { key, term: bill.term, bills: [] });
    groups.get(key).bills.push(bill);
  }
  return [...groups.values()];
}

// One term's requests on a shared band. The heading sums them up, but nothing here settles them
// together: each card below keeps its own Pay now and Defer actions.
function TermGroup({ group, onPay, onDefer }) {
  const { key, term, bills } = group;
  const count = bills.length;
  const hours = bills.reduce((sum, bill) => sum + bill.creditHours, 0);
  const total = bills.reduce((sum, bill) => sum + bill.totalAmount, 0);
  const headingId = `payment-term-${key}`;

  return (
    <section className="payment-term" aria-labelledby={headingId} data-testid={headingId}>
      <header className="payment-term-header">
        <div className="stack-xs">
          <h2 id={headingId} className="text-title2">
            {term?.name ?? 'Other requests'}
          </h2>
          <p className="text-footnote text-secondary">
            {plural(count, 'request', 'requests')} · {plural(hours, 'extra credit hour', 'extra credit hours')}
            {count > 1 && ' · pay or defer each one on its own'}
          </p>
        </div>
        {count > 1 && (
          <p className="payment-term-total">
            <span className="text-footnote text-secondary">Combined</span>
            <strong className="tabular nowrap" data-testid="payment-term-total">
              {formatMoney(total, bills[0].currency)}
            </strong>
          </p>
        )}
      </header>

      <div className="stack">
        {bills.map((bill) => (
          <BillCard key={bill.id} bill={bill} onPay={onPay} onDefer={onDefer} />
        ))}
      </div>
    </section>
  );
}

function BillCard({ bill, onPay, onDefer }) {
  return (
    <Panel
      padded={false}
      className="payment-bill"
      headingLevel={3}
      title={plural(bill.creditHours, 'extra credit hour', 'extra credit hours')}
      description={`${bill.reference} · approved ${formatDate(bill.approvedAt)}`}
      actions={<StatusBadge status={bill.statusLabel} />}
    >
      <div data-testid={`payment-request-${bill.reference}`}>
        {(bill.lastFailure || bill.decisionNote) && (
          <div className="panel-body stack-sm">
            {bill.lastFailure && (
              <Notice tone="danger" title="Your last card payment did not go through">
                {bill.lastFailure.reason ?? 'The payment failed'}. Nothing was charged. You can try again with another card or
                your wallet, or add the amount to your next installment.
              </Notice>
            )}
            {bill.decisionNote && (
              <p className="text-callout">
                <span className="text-secondary">Coordinator’s note: </span>
                {bill.decisionNote}
              </p>
            )}
          </div>
        )}

        <DataTable
          label={`Charges for ${bill.reference}`}
          columns={itemColumns(bill.currency)}
          rows={bill.items}
          rowKey={(item) => item.courseCode}
          footer={{
            course: <strong>Total</strong>,
            creditHours: <strong className="tabular">{bill.creditHours}</strong>,
            subtotal: (
              <strong className="tabular nowrap" data-testid="payment-request-total">
                {formatMoney(bill.totalAmount, bill.currency)}
              </strong>
            ),
          }}
        />

        <div className="payment-bill-actions">
          {bill.canDefer && (
            <Button icon="clock" onClick={() => onDefer(bill)} data-testid="defer-btn">
              Defer to next installment
            </Button>
          )}
          {bill.canPayNow && (
            <Button variant="primary" icon="wallet" onClick={() => onPay(bill)} data-testid="pay-now-btn">
              Pay now · {formatMoney(bill.totalAmount, bill.currency)}
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

const rejectedColumns = [
  { key: 'term', header: 'Term', render: (r) => r.term?.name ?? '—' },
  { key: 'courses', header: 'Courses', render: (r) => r.courses.map((c) => c.courseCode).join(', ') },
  { key: 'hours', header: 'Hours', align: 'end', render: (r) => <span className="tabular">{r.requestedHours}</span> },
  { key: 'amount', header: 'Amount', align: 'end', render: (r) => <span className="tabular nowrap">{formatMoney(r.totalAmount, r.currency)}</span> },
  { key: 'note', header: 'Coordinator’s note', render: (r) => r.decisionNote ?? '—' },
  { key: 'decidedAt', header: 'Decided', render: (r) => formatDate(r.decidedAt) },
  { key: 'status', header: 'Status', render: () => <StatusBadge status="Rejected" /> },
];

export function PaymentRequestsPage() {
  const toast = useToast();
  const requests = useLoad(() => api.get('/payments/my-requests').then((res) => res.data), []);
  const [paying, setPaying] = useState(null);
  const [deferring, setDeferring] = useState(null);
  // The card step: the bill being paid, and whether the payment went through before the sheet closed
  const [card, setCard] = useState({ open: false, bill: null, paid: false });

  const { bills = [], rejected = [], wallet = null } = requests.data ?? {};

  const settled = (message) => {
    toast.success(message);
    requests.reload();
  };

  const closeCard = () => {
    if (card.paid) settled(`${formatMoney(card.bill.totalAmount, card.bill.currency)} paid by card. Your extra hours are now active.`);
    else requests.reload();
    setCard((current) => ({ ...current, open: false }));
  };

  return (
    <div data-testid="payment-requests-page">
      <PageHeader
        title="Payment requests"
        subtitle="Extra-hours requests your Coordinator approved, grouped by term. Pay each one now or add it to your next installment."
      />

      {requests.error && <Notice tone="danger" title="Could not load your payment requests">{requests.error.message}</Notice>}

      {!requests.data && !requests.error && (
        <Panel>
          <div className="stack-sm" aria-busy="true" aria-label="Loading your payment requests">
            <Skeleton width="40%" height="1.25rem" />
            <Skeleton width="90%" />
            <Skeleton width="85%" />
            <Skeleton width="60%" />
          </div>
        </Panel>
      )}

      {requests.data && (
        <div className="stack">
          {bills.length === 0 ? (
            <Panel>
              <EmptyState
                icon="check"
                title="Nothing to pay right now"
                action={
                  <Button to="/payment-history" size="sm">
                    Open payment history
                  </Button>
                }
              >
                When your Coordinator approves extra hours for you, the request shows here so you can pay or defer it.
              </EmptyState>
            </Panel>
          ) : (
            groupByTerm(bills).map((group) => (
              <TermGroup key={group.key} group={group} onPay={setPaying} onDefer={setDeferring} />
            ))
          )}

          {rejected.length > 0 && (
            <Panel
              padded={false}
              title="Rejected by the Coordinator"
              description="Nothing to pay for these. They are listed so you can see the Coordinator’s decision."
            >
              <DataTable label="Rejected extra-hours requests" columns={rejectedColumns} rows={rejected} rowKey={(r) => r.id} />
            </Panel>
          )}
        </div>
      )}

      <PayNowDialog
        bill={paying}
        wallet={wallet}
        onClose={() => setPaying(null)}
        onPaid={(message) => {
          setPaying(null);
          settled(message);
        }}
        onCard={(bill) => {
          setPaying(null);
          setCard({ open: true, bill, paid: false });
        }}
      />

      <DeferDialog
        bill={deferring}
        onClose={() => setDeferring(null)}
        onDeferred={(message) => {
          setDeferring(null);
          settled(message);
        }}
      />

      {card.bill && (
        <PaymentGateway
          open={card.open}
          purpose="extra_hours"
          financialRecordId={card.bill.id}
          amount={card.bill.totalAmount}
          currency={card.bill.currency}
          onPaid={() => setCard((current) => ({ ...current, paid: true }))}
          onClose={closeCard}
        />
      )}
    </div>
  );
}

// Req 88: an advising student's extra-hours requests that still need settling. Each approved request
// shows its courses, credit hours, price per hour, subtotals and total, with two actions:
//   Pay now (req 91): from the wallet balance or by card through the sandbox gateway
//   Defer to next installment (req 92): a deferred charge on the next installment; nothing is charged now
// Choosing either one confirms it (req 90). Requests the Coordinator rejected are listed read-only below.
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

function BillCard({ bill, onPay, onDefer }) {
  const title = `${bill.term?.name ?? 'Extra hours'} · ${bill.creditHours} extra credit ${bill.creditHours === 1 ? 'hour' : 'hours'}`;
  return (
    <Panel
      padded={false}
      className="payment-bill"
      title={title}
      description={`${bill.reference} · approved ${formatDate(bill.approvedAt)}`}
      actions={<StatusBadge status={bill.statusLabel} />}
    >
      <div data-testid={`payment-request-${bill.reference}`}>
        {(bill.lastFailure || bill.status === 'awaiting_payment' || bill.decisionNote) && (
          <div className="panel-body stack-sm">
            {bill.lastFailure ? (
              <Notice tone="danger" title="Your last card payment did not go through">
                {bill.lastFailure.reason ?? 'The payment failed'}. Nothing was charged. You can try again with another card or
                your wallet.
              </Notice>
            ) : (
              bill.status === 'awaiting_payment' && (
                <Notice tone="info" title="You chose to pay now">
                  Pay with your wallet balance or by card to activate these hours.
                </Notice>
              )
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
        subtitle="Extra-hours requests your Coordinator approved, waiting for you to pay now or add to your next installment."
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
            bills.map((bill) => <BillCard key={bill.id} bill={bill} onPay={setPaying} onDefer={setDeferring} />)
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

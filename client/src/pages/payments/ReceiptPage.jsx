// Req 94: the document of a settled extra-hours bill, opened from Payment history and downloadable
// as a PDF:
//   a paid bill            → Payment receipt (payment method and transaction reference)
//   a deferred bill        → Deferred-payment confirmation (related installment, amount due and
//                            confirmation date), never labelled as a paid receipt
// A refund or a cancellation (req 102) shows on the same document. Students see their own;
// Coordinators and Administrators can open any (from a financial record).
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, DataTable, DescriptionList, Notice, Panel, Spinner, StatusBadge, useToast } from '../../components/ui';
import { financialStatusLabel } from '../financial/financialFormat.js';
import './payments.css';

const termName = (term) => (term?.season ? `${term.season} ${term.academicYear}` : null);
const CHARGE_STATUS = { pending: 'Outstanding', billed: 'Billed to the installment', cancelled: 'Cancelled' };
const METHOD = { wallet: 'Wallet balance', gateway: 'Card (sandbox payment gateway)' };

// The document's own facts: what was paid and how, or what is owed and on which installment
function documentFacts(record) {
  if (record.document.kind === 'receipt') {
    const paid = record.paidPayment;
    return [
      { label: 'Receipt no.', value: <span className="tabular">{paid?.reference ?? record.reference}</span> },
      { label: 'Paid on', value: formatDateTime(paid?.paidAt) },
      { label: 'Amount paid', value: <strong className="tabular">{formatMoney(paid?.amount ?? record.totalAmount)}</strong> },
      { label: 'Payment method', value: METHOD[paid?.method] ?? '—' },
      { label: 'Transaction reference', value: <span className="mono">{record.transactionReference ?? '—'}</span>, wide: true },
    ];
  }
  const charge = record.deferredCharge;
  const amount = formatMoney(charge?.amount ?? record.totalAmount);
  const facts = [
    { label: 'Confirmation no.', value: <span className="tabular">{charge?.reference ?? record.reference}</span> },
    { label: 'Confirmed on', value: formatDateTime(charge?.createdAt) },
    {
      label: 'Amount due',
      // Req 102: a cancelled charge is no longer owed
      value:
        charge?.status === 'cancelled' ? (
          <span className="tabular">None ({amount} cancelled)</span>
        ) : (
          <strong className="tabular">{amount}</strong>
        ),
    },
    { label: 'Related installment', value: charge?.installmentLabel },
    { label: 'Charge status', value: CHARGE_STATUS[charge?.status] ?? '—' },
  ];

  if (charge?.status === 'cancelled' && charge?.cancelled?.reason) {
    facts.push({
      label: 'Cancellation Reason',
      value: (
        <span style={{ color: 'var(--color-danger)', fontWeight: 500 }}>
          {charge.cancelled.reason}
        </span>
      ),
      wide: true,
    });
  }

  return facts;
}

// A refund (paid) or a cancellation (deferred) by staff, req 102
function Reversal({ record }) {
  const refund = record.paidPayment?.refund;
  const cancelled = record.deferredCharge?.status === 'cancelled' ? record.deferredCharge.cancelled : null;
  if (refund) {
    return (
      <Notice tone="warning" title={`Refunded to the wallet on ${formatDateTime(refund.at)}`}>
        <p>{formatMoney(refund.amount)} was refunded ({refund.reference}) and the extra-hours request was cancelled.</p>
        <p style={{ marginTop: '0.4rem' }}>
          <strong>Reason for cancellation:</strong> {refund.reason}
        </p>
      </Notice>
    );
  }
  if (cancelled) {
    return (
      <Notice tone="warning" title={`Removed from the installment on ${formatDateTime(cancelled.at)}`}>
        <p>This amount is no longer due and the extra-hours request was cancelled.</p>
        <p style={{ marginTop: '0.4rem' }}>
          <strong>Reason for cancellation:</strong> {cancelled.reason}
        </p>
      </Notice>
    );
  }
  return null;
}

const itemColumns = [
  {
    key: 'course',
    header: 'Course',
    render: (item) => (
      <span className="stack-xs">
        <strong className="tabular">{item.courseCode}</strong>
        {item.course?.name && <span className="text-footnote text-secondary">{item.course.name}</span>}
      </span>
    ),
  },
  { key: 'creditHours', header: 'Credit hours', align: 'end', render: (item) => item.creditHours },
  { key: 'pricePerHour', header: 'Price per hour', align: 'end', render: (item) => <span className="nowrap">{formatMoney(item.pricePerHour)}</span> },
  { key: 'subtotal', header: 'Subtotal', align: 'end', render: (item) => <span className="nowrap">{formatMoney(item.subtotal)}</span> },
];

export function ReceiptPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const loaded = useLoad(() => api.get(`/financial-records/${id}`).then((res) => res.data), [id]);

  const isStudent = user?.role === 'student';
  const from = location.state?.from;
  const back = from
    ? { to: from, label: from === '/payment-history' ? 'Payment history' : 'Back' }
    : isStudent
      ? { to: '/payment-history', label: 'Payment history' }
      : { to: `/financial-records/${id}`, label: 'Financial record' };

  if (loaded.error) {
    return (
      <>
        <PageHeader title="Receipt" back={back} />
        <Notice tone="danger" title={loaded.error.status === 404 ? 'Not found' : 'Could not load it'}>
          {loaded.error.message}
        </Notice>
      </>
    );
  }
  if (!loaded.data) return <Spinner fullPage label="Loading" />;

  const record = loaded.data;
  const student = record.student ?? {};
  const term = termName(record.extraHoursRequest?.term);
  const credits = record.items.reduce((sum, item) => sum + item.creditHours, 0);
  const title = record.document?.title ?? 'Receipt';
  const fileName = `${record.document?.kind === 'deferral' ? 'deferred-payment-confirmation' : 'receipt'}-${record.reference}.pdf`;

  const download = async () => {
    setDownloading(true);
    try {
      await api.download(`/payments/${id}/receipt`, fileName);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div data-testid="receipt-page">
      <PageHeader
        title={title}
        subtitle={`${record.reference}${term ? ` · extra credit hours, ${term}` : ''}`}
        back={back}
        actions={
          record.document && (
            <Button variant="primary" icon="download" loading={downloading} onClick={download} data-testid="receipt-download">
              Download PDF
            </Button>
          )
        }
      />

      {!record.document ? (
        <Notice tone="info" title="Nothing issued yet">
          A payment receipt is issued once this request is paid, and a deferred-payment confirmation once it is added to
          the next installment.
          {isStudent && ' You can settle it from Payment requests.'}
        </Notice>
      ) : (
        <div className="stack">
          <Reversal record={record} />
          <Panel padded={false} className="invoice-sheet theme-light">
            <div className="panel-body invoice-head">
              <div className="stack-xs">
                <span className="invoice-issuer" data-testid="receipt-title">
                  {title}
                </span>
                <span className="text-footnote text-secondary">Advisely · German University in Cairo</span>
              </div>
              <div className="invoice-meta">
                <StatusBadge status={financialStatusLabel(record.status)} />
              </div>
            </div>

            <div className="panel-body stack">
              <DescriptionList columns={3} items={documentFacts(record)} />
              <DescriptionList
                columns={3}
                items={[
                  { label: 'Student', value: student.fullName },
                  { label: 'Student ID', value: <span className="tabular">{student.studentId}</span> },
                  { label: 'Email', value: student.gucEmail },
                  term && { label: 'Term', value: term },
                  { label: 'Bill', value: <span className="tabular">{record.reference}</span> },
                ]}
              />
              {record.document.kind === 'deferral' && (
                <p className="text-footnote text-secondary">
                  {record.deferredCharge?.status === 'cancelled'
                    ? 'This is not a payment receipt: nothing was paid, and this charge was removed from the installment above.'
                    : 'This is not a payment receipt: nothing has been paid yet. The amount due is added to the installment above.'}
                </p>
              )}
            </div>

            <DataTable
              label="Extra credit hours"
              columns={itemColumns}
              rows={record.items}
              rowKey={(item) => item.courseCode}
              footer={{
                course: <strong>Total</strong>,
                creditHours: <strong>{credits}</strong>,
                subtotal: (
                  <strong className="nowrap" data-testid="receipt-total">
                    {formatMoney(record.totalAmount)}
                  </strong>
                ),
              }}
            />
          </Panel>
        </div>
      )}
    </div>
  );
}

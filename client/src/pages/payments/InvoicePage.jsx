// Req 97: the invoice of a settled extra-hours bill (paid, deferred to an installment, refunded or
// cancelled), opened from Payment history. The same invoice downloads as a PDF. Students see their
// own; Coordinators and Administrators can open any (from a financial record).
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, DataTable, DescriptionList, Notice, Panel, Spinner, StatusBadge, useToast } from '../../components/ui';
import { financialStatusLabel, settlementOptionLabel } from '../financial/financialFormat.js';
import './payments.css';

const SETTLED = ['paid', 'deferred', 'refunded', 'deferred_cancelled'];

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);
const termName = (term) => (term?.season ? `${term.season} ${term.academicYear}` : null);

function settlementItems(record) {
  const paid = record.payments?.find((p) => p.status === 'paid');
  const charge = record.deferredCharge;
  const items = [{ label: 'Settlement', value: settlementOptionLabel(record.settlementOption) }];
  if (paid) {
    items.push(
      { label: 'Paid with', value: paid.method === 'wallet' ? 'Wallet balance' : 'Card (sandbox gateway)' },
      { label: 'Payment reference', value: <span className="tabular">{paid.reference}</span> },
      { label: 'Paid on', value: formatDateTime(paid.paidAt) },
      paid.gateway?.transactionRef && { label: 'Gateway transaction', value: <span className="mono">{paid.gateway.transactionRef}</span>, wide: true },
      paid.refund && {
        label: 'Refunded',
        value: `${formatMoney(paid.refund.amount)} on ${formatDateTime(paid.refund.at)} (${paid.refund.reference}) · ${paid.refund.reason}`,
        wide: true,
      }
    );
  }
  if (charge) {
    items.push(
      { label: 'Deferred charge', value: <span className="tabular">{charge.reference}</span> },
      { label: 'Added to', value: charge.installmentLabel },
      { label: 'Charge status', value: capitalize(charge.status) },
      charge.cancelled?.reason && { label: 'Cancelled', value: charge.cancelled.reason, wide: true }
    );
  }
  return items;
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

export function InvoicePage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const invoice = useLoad(() => api.get(`/financial-records/${id}`).then((res) => res.data), [id]);

  const isStudent = user?.role === 'student';
  const from = location.state?.from;
  const back = from
    ? { to: from, label: from === '/payment-history' ? 'Payment history' : 'Back' }
    : isStudent
      ? { to: '/payment-history', label: 'Payment history' }
      : { to: `/financial-records/${id}`, label: 'Financial record' };

  const download = async () => {
    setDownloading(true);
    try {
      await api.download(`/payments/${id}/invoice`, `invoice-${invoice.data.reference}.pdf`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  };

  if (invoice.error) {
    return (
      <>
        <PageHeader title="Invoice" back={back} />
        <Notice tone="danger" title={invoice.error.status === 404 ? 'Invoice not found' : 'Could not load the invoice'}>
          {invoice.error.message}
        </Notice>
      </>
    );
  }
  if (!invoice.data) return <Spinner fullPage label="Loading the invoice" />;

  const record = invoice.data;
  const student = record.student ?? {};
  const term = termName(record.extraHoursRequest?.term);
  const issued = SETTLED.includes(record.status);
  const paidAt = record.payments?.find((p) => p.status === 'paid')?.paidAt;
  const credits = record.items.reduce((sum, item) => sum + item.creditHours, 0);

  return (
    <div data-testid="invoice-page">
      <PageHeader
        title={`Invoice ${record.reference}`}
        subtitle={term ? `Extra credit hours · ${term}` : 'Extra credit hours'}
        back={back}
        actions={
          issued && (
            <Button variant="primary" icon="download" loading={downloading} onClick={download} data-testid="invoice-download">
              Download PDF
            </Button>
          )
        }
      />

      {!issued ? (
        <Notice tone="info" title="No invoice yet">
          An invoice is issued once this request is paid or added to your next installment.
          {isStudent && ' You can settle it from Payment requests.'}
        </Notice>
      ) : (
        <Panel padded={false} className="invoice-sheet">
          <div className="panel-body invoice-head">
            <div className="stack-xs">
              <span className="invoice-issuer">Advisely · German University in Cairo</span>
              <span className="text-footnote text-secondary">Academic advising · extra credit hours</span>
            </div>
            <div className="invoice-meta">
              <StatusBadge status={financialStatusLabel(record.status)} />
              <span className="text-footnote text-secondary">
                Issued {formatDateTime(paidAt ?? record.deferredCharge?.createdAt ?? record.updatedAt)}
              </span>
            </div>
          </div>

          <div className="panel-body">
            <DescriptionList
              columns={3}
              items={[
                { label: 'Billed to', value: student.fullName },
                { label: 'Student ID', value: <span className="tabular">{student.studentId}</span> },
                { label: 'Email', value: student.gucEmail },
                term && { label: 'Term', value: term },
                { label: 'Invoice no.', value: <span className="tabular">{record.reference}</span> },
              ]}
            />
          </div>

          <DataTable
            label="Invoice charges"
            columns={itemColumns}
            rows={record.items}
            rowKey={(item) => item.courseCode}
            footer={{
              course: <strong>Total</strong>,
              creditHours: <strong>{credits}</strong>,
              subtotal: (
                <strong className="nowrap" data-testid="invoice-total">
                  {formatMoney(record.totalAmount)}
                </strong>
              ),
            }}
          />

          <div className="panel-body">
            <DescriptionList columns={3} items={settlementItems(record)} />
          </div>
        </Panel>
      )}
    </div>
  );
}

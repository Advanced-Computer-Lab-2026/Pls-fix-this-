// Req 101: View and select an extra-hours financial record to open its details.
// Preserves search & filter state on in-app back navigation.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Icon, Spinner, StatusBadge } from '../../components/ui';
import { useSession } from '../../session/SessionContext.jsx';
import { useToast } from '../../components/ui';
import { ReversalPanel } from './ReversalPanel.jsx';
import {
  financialStatusLabel,
  formatDateTime,
  formatMoney,
  paymentMethodLabel,
  settlementOptionLabel,
} from './financialFormat.js';
import './financial.css';

export function FinancialRecordDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const toast = useToast();

  // Preserve search & filter state for staff, or route back to student's wallet
  const isStudent = user?.role === 'student';
  const defaultBack = isStudent ? '/payment-requests' : '/financial-records';
  const [backTo] = useState(
    () => location.state?.from || (location.state?.fromList ? `/financial-records${location.state.fromList}` : defaultBack)
  );
  const backLabel = isStudent ? 'Back' : 'Back to financial records';
  const isStaff = ['coordinator', 'administrator'].includes(user?.role);

  useEffect(() => {
    setLoading(true);
    setError('');
    api
      .get(`/financial-records/${id}`)
      .then((res) => {
        const data = res?.data ?? res?.financialRecord ?? res;
        setRecord(data);
      })
      .catch((err) => {
        setError(err.status === 404 ? 'Financial record not found' : err.message);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return <Spinner fullPage />;
  }

  if (error || !record) {
    return (
      <div className="page financial-details-page">
        <Link to={backTo} className="back-link" data-testid="financial-back-link">
          <Icon name="arrowLeft" size={16} /> {backLabel}
        </Link>
        <div className="banner banner-danger" style={{ marginTop: '1rem' }}>
          {error || 'Financial record not found'}
        </div>
      </div>
    );
  }

  const student = record.student;
  const payment = record.payment;
  const deferredCharge = record.deferredCharge;

  return (
    <div className="page financial-details-page" data-testid="financial-details-page">
      {/* In-app back navigation preserving filter and search criteria */}
      <Link to={backTo} className="back-link" data-testid="financial-back-link">
        <Icon name="arrowLeft" size={16} /> {backLabel}
      </Link>

      {isStudent && ['awaiting_payment_choice', 'awaiting_payment'].includes(record.status) && (
        <div className="banner banner-info" style={{ marginTop: '1rem' }} data-testid="awaiting-payment-banner">
          <strong>Waiting for you:</strong> this extra-hours request is approved. Pay it now or add it to your next
          installment from <Link to="/payment-requests">Payment requests</Link>.
        </div>
      )}

      {/* Req 94: the receipt or confirmation; req 102: staff refund or cancel the deferred charge */}
      <ReversalPanel
        record={record}
        isStaff={isStaff}
        onReversed={(updated, message) => {
          setRecord(updated);
          toast.success(message);
        }}
      />

      <header className="page-header" style={{ marginTop: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h1 data-testid="financial-record-reference">
              {isStudent ? `Extra-Hours Request: ${record.reference}` : record.reference}
            </h1>
            <StatusBadge
              status={financialStatusLabel(record.status)}
              testId="financial-record-status"
            />
          </div>
          <p className="muted">
            Created on {formatDateTime(record.createdAt)} · Last updated {formatDateTime(record.updatedAt)}
          </p>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div className="financial-pair-label">Total Amount Due</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-primary)' }}>
            {formatMoney(record.totalAmount)}
          </div>
        </div>
      </header>

      <div className="financial-details-grid">
        {/* Student Information Card */}
        <div className="financial-card">
          <h2 className="financial-card-title">Student Information</h2>
          <div className="financial-pairs">
            <div className="financial-pair">
              <span className="financial-pair-label">Full Name</span>
              <span className="financial-pair-value">{student?.fullName ?? '—'}</span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Student ID</span>
              <span className="financial-pair-value">{student?.studentId ?? '—'}</span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">GUC Email</span>
              <span className="financial-pair-value">{student?.gucEmail ?? '—'}</span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Major & Semester</span>
              <span className="financial-pair-value">
                {student?.major ?? '—'} · Semester {student?.currentSemester ?? '—'}
              </span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Academic Standing</span>
              <span className="financial-pair-value" style={{ textTransform: 'capitalize' }}>
                {student?.academicStanding?.replace('_', ' ') ?? '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Settlement Overview Card */}
        <div className="financial-card">
          <h2 className="financial-card-title">Settlement Summary</h2>
          <div className="financial-pairs">
            <div className="financial-pair">
              <span className="financial-pair-label">Settlement Option</span>
              <span className="financial-pair-value">
                {settlementOptionLabel(record.settlementOption)}
              </span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Extra-Hours Request</span>
              <span className="financial-pair-value">
                {record.extraHoursRequest?.reference ?? String(record.extraHoursRequest?._id ?? record.extraHoursRequest ?? '—')}
              </span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Total Credit Hours</span>
              <span className="financial-pair-value">
                {record.items?.reduce((sum, item) => sum + (item.creditHours || 0), 0)} hours
              </span>
            </div>
            <div className="financial-pair">
              <span className="financial-pair-label">Current Status</span>
              <span className="financial-pair-value">
                <StatusBadge status={financialStatusLabel(record.status)} />
              </span>
            </div>
          </div>
        </div>

        {/* Itemized Breakdown Card */}
        <div className="financial-card financial-card-full">
          <h2 className="financial-card-title">Itemized Extra-Hours Charges</h2>
          <table className="financial-items-table" data-testid="financial-items-table">
            <thead>
              <tr>
                <th>Course</th>
                <th className="is-numeric">Credit Hours</th>
                <th className="is-numeric">Price Per Hour</th>
                <th className="is-numeric">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {record.items?.map((item, idx) => (
                <tr key={idx}>
                  <td>
                    <strong>{item.courseCode}</strong>
                    {item.course?.name && <span className="muted"> · {item.course.name}</span>}
                  </td>
                  <td className="is-numeric">{item.creditHours} hrs</td>
                  <td className="is-numeric">{formatMoney(item.pricePerHour)}</td>
                  <td className="is-numeric">{formatMoney(item.subtotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Total</td>
                <td className="is-numeric">{formatMoney(record.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Payment Attempts / Deferred Charge Details */}
        {(payment || deferredCharge) && (
          <div className="financial-card financial-card-full">
            <h2 className="financial-card-title">
              {payment ? 'Payment Details' : 'Deferred Charge Details'}
            </h2>

            {payment && (
              <div className="financial-pairs">
                <div className="financial-pair">
                  <span className="financial-pair-label">Payment Reference</span>
                  <span className="financial-pair-value">{payment.reference}</span>
                </div>
                <div className="financial-pair">
                  <span className="financial-pair-label">Method</span>
                  <span className="financial-pair-value">
                    {paymentMethodLabel(payment.method)}
                  </span>
                </div>
                <div className="financial-pair">
                  <span className="financial-pair-label">Payment Status</span>
                  <span className="financial-pair-value">
                    <StatusBadge status={payment.status.toUpperCase()} />
                  </span>
                </div>
                {payment.paidAt && (
                  <div className="financial-pair">
                    <span className="financial-pair-label">Paid At</span>
                    <span className="financial-pair-value">{formatDateTime(payment.paidAt)}</span>
                  </div>
                )}
                {payment.gateway?.transactionRef && (
                  <div className="financial-pair">
                    <span className="financial-pair-label">Gateway Transaction Reference</span>
                    <span className="financial-pair-value">{payment.gateway.transactionRef}</span>
                  </div>
                )}
                {payment.failureReason && (
                  <div className="financial-pair">
                    <span className="financial-pair-label">Failure Reason</span>
                    <span className="financial-pair-value text-danger">{payment.failureReason}</span>
                  </div>
                )}
                {payment.refund && (
                  <div className="financial-pair" style={{ marginTop: '0.5rem', padding: '0.5rem', background: 'var(--color-bg)' }}>
                    <span className="financial-pair-label">Refund Information</span>
                    <span className="financial-pair-value">
                      Ref: {payment.refund.reference} · Amount: {formatMoney(payment.refund.amount)} · Reason: {payment.refund.reason} ({formatDateTime(payment.refund.at)})
                    </span>
                  </div>
                )}
              </div>
            )}

            {deferredCharge && (
              <div className="financial-pairs">
                <div className="financial-pair">
                  <span className="financial-pair-label">Deferred Charge Reference</span>
                  <span className="financial-pair-value">{deferredCharge.reference}</span>
                </div>
                <div className="financial-pair">
                  <span className="financial-pair-label">Linked Installment</span>
                  <span className="financial-pair-value">{deferredCharge.installmentLabel}</span>
                </div>
                <div className="financial-pair">
                  <span className="financial-pair-label">Charge Status</span>
                  <span className="financial-pair-value">
                    <StatusBadge status={deferredCharge.status.toUpperCase()} />
                  </span>
                </div>
                <div className="financial-pair">
                  <span className="financial-pair-label">Amount Deferred</span>
                  <span className="financial-pair-value">{formatMoney(deferredCharge.amount)}</span>
                </div>
                {deferredCharge.cancelled?.reason && (
                  <div className="financial-pair">
                    <span className="financial-pair-label">Cancellation Reason</span>
                    <span className="financial-pair-value text-danger">
                      {deferredCharge.cancelled.reason} ({formatDateTime(deferredCharge.cancelled.at)})
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Status History Audit Log */}
        {record.statusHistory && record.statusHistory.length > 0 && (
          <div className="financial-card financial-card-full">
            <h2 className="financial-card-title">Status History Audit Trail</h2>
            <ul className="financial-history-list" data-testid="financial-history-list">
              {record.statusHistory.map((entry, idx) => (
                <li key={idx} className="financial-history-item">
                  <div className="financial-history-header">
                    <span>
                      {entry.from ? `${financialStatusLabel(entry.from)} → ` : ''}
                      <strong>{financialStatusLabel(entry.to)}</strong>
                    </span>
                    <span>{formatDateTime(entry.at)}</span>
                  </div>
                  {entry.actor?.name && (
                    <div className="financial-history-body muted">
                      By: {entry.actor.name} ({entry.actor.email}) [{entry.actor.role}]
                    </div>
                  )}
                  {entry.note && (
                    <div className="financial-history-body" style={{ fontStyle: 'italic' }}>
                      Note: {entry.note}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

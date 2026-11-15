// Req 101: View and select an extra-hours financial record to open its details.
// Preserves search & filter state on in-app back navigation.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Icon, Spinner, StatusBadge } from '../../components/ui';
import { useSession } from '../../session/SessionContext.jsx';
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
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);

  // Preserve search & filter state for staff, or route back to student's wallet
  const isStudent = user?.role === 'student';
  const defaultBack = isStudent ? '/wallet' : '/financial-records';
  const [backTo] = useState(
    () => location.state?.from || (location.state?.fromList ? `/financial-records${location.state.fromList}` : defaultBack)
  );
  const backLabel = isStudent ? 'Back to wallet' : 'Back to financial records';

  const handleChooseSettlement = async (option) => {
    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await api.post(`/financial-records/${id}/settlement-choice`, {
        settlementOption: option,
      });
      const updated = res?.data ?? res?.financialRecord;
      if (updated) {
        setRecord(updated);
      } else {
        // Refresh
        const fresh = await api.get(`/financial-records/${id}`);
        setRecord(fresh?.data ?? fresh?.financialRecord ?? fresh);
      }
      setActionMessage({
        type: 'success',
        text: `Settlement option confirmed: ${option === 'pay_now' ? 'Pay Now' : 'Add to Next Installment'}.`,
      });
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err.message || 'Failed to submit settlement option.',
      });
    } finally {
      setActionLoading(false);
    }
  };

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

      {isStudent && record.status === 'awaiting_payment_choice' && (
        <div className="banner banner-info" style={{ marginTop: '1rem' }} data-testid="awaiting-payment-banner">
          <strong>Coordinator Approved:</strong> This extra-hours request has been approved by the Coordinator. Review the itemized credit hours, rates, and total cost below, then choose how to settle this bill.
        </div>
      )}

      {actionMessage && (
        <div
          className={`banner ${actionMessage.type === 'error' ? 'banner-danger' : 'banner-success'}`}
          style={{ marginTop: '1rem' }}
          data-testid="settlement-action-message"
        >
          {actionMessage.text}
        </div>
      )}

      {/* Req 90: Settlement Choice Card for Advising Student */}
      {isStudent && record.status === 'awaiting_payment_choice' && (
        <div
          className="panel"
          style={{
            marginTop: '1rem',
            padding: '1.25rem',
            background: 'var(--color-surface, #fff)',
            border: '2px solid var(--color-primary, #6366f1)',
            borderRadius: '8px',
          }}
          data-testid="settlement-choice-panel"
        >
          <h2 style={{ margin: '0 0 0.5rem 0', fontSize: '1.2rem' }}>
            Choose Payment Settlement Option
          </h2>
          <p className="muted" style={{ margin: '0 0 1.25rem 0' }}>
            Select how you would like to settle the total amount of{' '}
            <strong>{formatMoney(record.totalAmount)}</strong> for your approved extra hours.
            The request remains in <em>Awaiting Payment Choice</em> until you confirm one of the options below.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '1rem',
            }}
          >
            {/* Option 1: Pay Now */}
            <div
              className="panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '1rem',
                border: '1px solid var(--color-border, #e2e8f0)',
                borderRadius: '6px',
              }}
              data-testid="option-pay-now-card"
            >
              <div>
                <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.05rem' }}>
                  Option 1: Pay Now
                </h3>
                <p className="muted" style={{ fontSize: '0.9rem', marginBottom: '1rem' }}>
                  Pay immediately using your Advisely wallet balance or an external payment gateway.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleChooseSettlement('pay_now')}
                disabled={actionLoading}
                data-testid="choose-pay-now-btn"
              >
                {actionLoading ? 'Processing...' : 'Choose Pay Now'}
              </button>
            </div>

            {/* Option 2: Add to Next Installment */}
            <div
              className="panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '1rem',
                border: '1px solid var(--color-border, #e2e8f0)',
                borderRadius: '6px',
              }}
              data-testid="option-next-installment-card"
            >
              <div>
                <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.05rem' }}>
                  Option 2: Add to Next Installment
                </h3>
                <p className="muted" style={{ fontSize: '0.9rem', marginBottom: '1rem' }}>
                  Defer payment to your upcoming university tuition installment without charging your wallet today.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleChooseSettlement('next_installment')}
                disabled={actionLoading}
                data-testid="choose-next-installment-btn"
              >
                {actionLoading ? 'Processing...' : 'Add to Next Installment'}
              </button>
            </div>
          </div>
        </div>
      )}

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

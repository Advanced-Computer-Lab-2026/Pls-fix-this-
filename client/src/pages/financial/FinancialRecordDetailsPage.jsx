// Req 101: one extra-hours financial record (a bill), opened from the financial records list.
// Laid out like the app's other detail screens: the header (reference, status, receipt and reversal
// actions), a summary of the bill with where it is in its life (approved -> paid or deferred ->
// refunded or cancelled), the charges, how it was settled, and its history; the student on the side.
// The back link returns to the list as it was left (search and filters kept).
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, DescriptionList, EmptyState, Icon, Notice, Panel, PersonAvatar, Skeleton, StatusBadge, useToast,
} from '../../components/ui';
import { useSession } from '../../session/SessionContext.jsx';
import { ReversalActions } from './ReversalPanel.jsx';
import {
  financialStatusLabel, formatDateTime, formatMoney, paymentMethodLabel, settlementOptionLabel,
} from './financialFormat.js';
import './financial.css';

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—');
const ROLE_LABELS = { student: 'Student', coordinator: 'Coordinator', administrator: 'Administrator', advisor: 'Advisor', system: 'System' };

// A history entry in words: what happened, with an icon and tone
function eventOf(entry) {
  if (!entry.from) return { title: 'Approved', detail: 'Waiting for the student to choose how to pay', icon: 'check', tone: 'accent' };
  switch (entry.to) {
    case 'paid':
      return { title: 'Paid', icon: 'wallet', tone: 'success' };
    case 'deferred':
      return { title: 'Added to the next installment', icon: 'clock', tone: 'success' };
    case 'refunded':
      return { title: 'Refunded to the wallet', icon: 'swap', tone: 'warning' };
    case 'deferred_cancelled':
      return { title: 'Deferred charge cancelled', icon: 'close', tone: 'warning' };
    default:
      return { title: financialStatusLabel(entry.to), detail: `From ${financialStatusLabel(entry.from)}`, icon: 'history', tone: 'neutral' };
  }
}

// A panel heading: a coloured icon chip and the title (the panel's colour comes from its fin-tone class)
const heading = (icon, text) => (
  <span className="fin-heading">
    <span className="fin-heading-icon" aria-hidden="true">
      <Icon name={icon} size={18} strokeWidth={2.25} />
    </span>
    {text}
  </span>
);
// The summary's colour follows the bill: waiting (accent), settled (green), reversed (amber)
const SUMMARY_TONE = { paid: 'success', deferred: 'success', refunded: 'warning', deferred_cancelled: 'warning' };

// Where the bill is in its life, as steps: done, current or still to come
function lifecycle(record) {
  const { status, payment, deferredCharge } = record;
  const settled = ['paid', 'deferred', 'refunded', 'deferred_cancelled'].includes(status);
  const deferred = status === 'deferred' || status === 'deferred_cancelled' || record.settlementOption === 'next_installment';
  const steps = [
    // the first history entry is the approval (the record can be created later, e.g. by a seed)
    { label: 'Approved', detail: formatDateTime(record.statusHistory?.[0]?.at ?? record.createdAt), state: 'done' },
    settled
      ? deferred
        ? { label: 'Added to installment', detail: deferredCharge?.installmentLabel ?? 'Next installment', state: 'done' }
        : { label: 'Paid', detail: payment?.paidAt ? formatDateTime(payment.paidAt) : paymentMethodLabel(payment?.method), state: 'done' }
      : { label: 'Student chooses', detail: 'Pay now or next installment', state: 'current' },
  ];
  if (status === 'refunded') {
    steps.push({ label: 'Refunded', detail: payment?.refund?.at ? formatDateTime(payment.refund.at) : 'To the wallet', state: 'reversed' });
  } else if (status === 'deferred_cancelled') {
    steps.push({ label: 'Charge cancelled', detail: deferredCharge?.cancelled?.at ? formatDateTime(deferredCharge.cancelled.at) : '', state: 'reversed' });
  } else {
    steps.push({ label: 'Settled', detail: settled ? 'Hours active' : 'Hours not active yet', state: settled ? 'done' : 'todo' });
  }
  return steps;
}

export function FinancialRecordDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const toast = useToast();
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const isStudent = user?.role === 'student';
  const isStaff = ['coordinator', 'administrator'].includes(user?.role);
  const defaultBack = isStudent ? '/payment-requests' : '/financial-records';
  const [backTo] = useState(
    () => location.state?.from || (location.state?.fromList ? `/financial-records${location.state.fromList}` : defaultBack)
  );
  const back = { to: backTo, label: isStudent ? 'Back' : 'Financial records' };

  useEffect(() => {
    setLoading(true);
    setError('');
    api
      .get(`/financial-records/${id}`)
      .then((res) => setRecord(res?.data ?? res?.financialRecord ?? res))
      .catch((err) => setError(err.status === 404 ? 'Financial record not found' : err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <>
        <PageHeader title="Financial record" back={back} />
        <Panel>
          <div className="stack-sm">
            <Skeleton width="40%" />
            <Skeleton width="70%" />
            <Skeleton width="55%" />
          </div>
        </Panel>
      </>
    );
  }

  if (error || !record) {
    return (
      <>
        <PageHeader title="Financial record" back={back} />
        <Notice tone="danger" title="Couldn’t open this record">
          {error || 'Financial record not found'}
        </Notice>
      </>
    );
  }

  const { student, payment, deferredCharge } = record;
  const items = record.items ?? [];
  const totalHours = items.reduce((sum, item) => sum + (item.creditHours || 0), 0);
  const steps = lifecycle(record);
  const history = record.statusHistory ?? [];

  return (
    <div className="financial-details-page" data-testid="financial-details-page">
      <PageHeader
        title={isStudent ? `Extra-hours bill ${record.reference}` : record.reference}
        subtitle={`Extra-hours bill · created ${formatDateTime(record.createdAt)} · updated ${formatDateTime(record.updatedAt)}`}
        back={back}
        actions={
          <span className="inline">
            <ReversalActions
              record={record}
              isStaff={isStaff}
              onReversed={(updated, message) => {
                setRecord(updated);
                toast.success(message);
              }}
            />
          </span>
        }
      />
      <span hidden data-testid="financial-record-reference">
        {record.reference}
      </span>

      <div className="stack">
        {isStudent && record.status === 'awaiting_payment_choice' && (
          <div data-testid="awaiting-payment-banner">
            <Notice tone="info" title="Waiting for you">
              This extra-hours request is approved. Pay it now or add it to your next installment from{' '}
              <Link to="/payment-requests">Payment requests</Link>.
            </Notice>
          </div>
        )}

        {/* The bill at a glance: the amount, what it's for, and where it is in its life */}
        <section className={`fin-summary is-${SUMMARY_TONE[record.status] ?? 'accent'}`} aria-label="Summary">
          <div className="fin-summary-top">
            <div className="fin-amount">
              <span className="fin-amount-label inline">
                {record.status === 'refunded' ? 'Amount refunded' : 'Total amount'}
                <span data-testid="financial-record-status">
                  <StatusBadge status={financialStatusLabel(record.status)} />
                </span>
              </span>
              <span className="fin-amount-value tabular">{formatMoney(record.totalAmount)}</span>
            </div>
            <dl className="fin-facts">
              <div>
                <dt>Credit hours</dt>
                <dd className="tabular">{totalHours}</dd>
              </div>
              <div>
                <dt>Courses</dt>
                <dd className="tabular">{items.length}</dd>
              </div>
              <div>
                <dt>Settlement</dt>
                <dd>{record.settlementOption ? settlementOptionLabel(record.settlementOption) : 'Not chosen'}</dd>
              </div>
              {payment?.method && (
                <div>
                  <dt>Paid with</dt>
                  <dd>{paymentMethodLabel(payment.method)}</dd>
                </div>
              )}
            </dl>
          </div>
          <ol className="fin-steps" aria-label="Progress">
            {steps.map((step) => (
              <li key={step.label} className={`fin-step is-${step.state}`}>
                <span className="fin-step-dot" aria-hidden="true">
                  {step.state === 'done' && <Icon name="check" size={12} strokeWidth={3} />}
                  {step.state === 'reversed' && <Icon name="swap" size={12} strokeWidth={2.5} />}
                </span>
                <span className="fin-step-text">
                  <span className="fin-step-label">{step.label}</span>
                  {step.detail && <span className="fin-step-detail">{step.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className={isStudent ? 'stack' : 'split'}>
          <div className="stack">
            {/* What the bill charges for */}
            <Panel className="fin-panel fin-tone-blue" padded={false} title={heading('invoice', 'Charges')} description={`${items.length} course${items.length === 1 ? '' : 's'}, ${totalHours} credit hours`}>
              <table className="fin-table" data-testid="financial-items-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th className="is-numeric">Hours</th>
                    <th className="is-numeric">Per hour</th>
                    <th className="is-numeric">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr key={idx}>
                      <td>
                        <span className="cell-two">
                          <strong className="tabular">{item.courseCode}</strong>
                          {item.course?.name && <span className="cell-clamp-2">{item.course.name}</span>}
                        </span>
                      </td>
                      <td className="is-numeric tabular">{item.creditHours}</td>
                      <td className="is-numeric tabular">{formatMoney(item.pricePerHour)}</td>
                      <td className="is-numeric tabular">{formatMoney(item.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Total</td>
                    <td className="is-numeric tabular">{formatMoney(record.totalAmount)}</td>
                  </tr>
                </tfoot>
              </table>
            </Panel>

            {/* How it was settled */}
            {payment && (
              <Panel className="fin-panel fin-tone-green" title={heading('wallet', 'Payment')} actions={<StatusBadge status={payment.refund ? 'Refunded' : capitalize(payment.status)} />}>
                <div className="stack-sm">
                  <DescriptionList
                    columns={2}
                    items={[
                      { label: 'Reference', value: <span className="tabular">{payment.reference}</span> },
                      { label: 'Method', value: paymentMethodLabel(payment.method) },
                      payment.paidAt && { label: 'Paid on', value: formatDateTime(payment.paidAt) },
                      payment.gateway?.transactionRef && { label: 'Gateway reference', value: <span className="tabular">{payment.gateway.transactionRef}</span> },
                    ]}
                  />
                  {payment.failureReason && (
                    <Notice tone="danger" title="Payment failed">
                      {payment.failureReason}
                    </Notice>
                  )}
                  {payment.refund && (
                    <Notice tone="warning" title={`Refunded ${formatMoney(payment.refund.amount)} to the wallet`}>
                      {payment.refund.reason} · {payment.refund.reference} · {formatDateTime(payment.refund.at)}
                    </Notice>
                  )}
                </div>
              </Panel>
            )}
            {deferredCharge && (
              <Panel className="fin-panel fin-tone-violet" title={heading('clock', 'Deferred to the next installment')} actions={<StatusBadge status={capitalize(deferredCharge.status)} />}>
                <div className="stack-sm">
                  <DescriptionList
                    columns={2}
                    items={[
                      { label: 'Reference', value: <span className="tabular">{deferredCharge.reference}</span> },
                      { label: 'Installment', value: deferredCharge.installmentLabel },
                      { label: 'Amount', value: formatMoney(deferredCharge.amount) },
                    ]}
                  />
                  {deferredCharge.cancelled?.reason && (
                    <Notice tone="warning" title="Charge cancelled">
                      {deferredCharge.cancelled.reason} · {formatDateTime(deferredCharge.cancelled.at)}
                    </Notice>
                  )}
                </div>
              </Panel>
            )}

            {/* Every status change, newest last, with who made it */}
            <Panel className="fin-panel fin-tone-accent" title={heading('history', 'History')} description="Every change to this bill and who made it.">
              {history.length === 0 ? (
                <EmptyState icon="history" title="No changes yet" />
              ) : (
                <ol className="fin-timeline" data-testid="financial-history-list">
                  {history.map((entry, idx) => {
                    const event = eventOf(entry);
                    return (
                      <li key={idx} className={`fin-event is-${event.tone}`}>
                        <span className="fin-event-icon" aria-hidden="true">
                          <Icon name={event.icon} size={14} strokeWidth={2.25} />
                        </span>
                        <div className="fin-event-body">
                          <div className="fin-event-head">
                            <strong>{event.title}</strong>
                            <time className="text-footnote text-secondary tabular">{formatDateTime(entry.at)}</time>
                          </div>
                          <span className="text-footnote text-secondary">
                            {[event.detail, entry.actor?.name && `by ${entry.actor.name} (${ROLE_LABELS[entry.actor.role] ?? capitalize(entry.actor.role)})`]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {entry.note && <p className="fin-event-note">“{entry.note}”</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>
          </div>

          {/* The student (staff only: a student sees their own bill) */}
          {!isStudent && (
            <aside className="fin-aside">
              <Panel
                className="fin-panel fin-tone-teal"
                title={heading('profile', 'Student')}
                actions={
                  student?._id && (
                    <Button size="sm" variant="plain" to={`/students/${student._id}`}>
                      Open profile
                    </Button>
                  )
                }
              >
                <div className="stack-sm">
                  <div className="fin-person">
                    <PersonAvatar name={student?.fullName ?? '?'} />
                    <span className="cell-two">
                      <strong>{student?.fullName ?? '—'}</strong>
                      <span className="tabular">{student?.studentId ?? '—'}</span>
                    </span>
                  </div>
                  <DescriptionList
                    columns={1}
                    items={[
                      { label: 'GUC email', value: student?.gucEmail },
                      { label: 'Major', value: student?.major ? `${student.major} · semester ${student.currentSemester ?? '—'}` : null },
                      {
                        label: 'Standing',
                        value: student?.academicStanding ? (
                          <Badge tone={student.academicStanding === 'probation' ? 'warning' : 'success'}>{capitalize(student.academicStanding)}</Badge>
                        ) : null,
                      },
                      record.extraHoursRequest?.reference && { label: 'Extra-hours request', value: record.extraHoursRequest.reference },
                    ]}
                  />
                </div>
              </Panel>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

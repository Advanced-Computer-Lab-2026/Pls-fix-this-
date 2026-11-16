// Reqs 84, 86: an extra-hours request's cost and the names of its settlement option and status,
// shared by the coordinator's list, the request page and the student's Extra hours tab.
import { formatMoney } from '../../lib/format.js';
import { StatusBadge } from '../../components/ui';

const SETTLEMENT = {
  awaiting_payment_choice: 'Awaiting payment choice',
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid',
  deferred: 'Deferred to next installment',
  failed: 'Payment failed',
  refunded: 'Refunded',
  deferred_cancelled: 'Cancelled',
  pay_now: 'Pay now',
  next_installment: 'Next installment',
  none: 'Not chosen yet',
};
export const settlementLabel = (v) => SETTLEMENT[v] ?? v;

// The cost is in whole pounds; formatMoney takes piasters
export const money = (pounds, currency) => formatMoney((pounds ?? 0) * 100, currency);

// In a list row: only the total of the itemized cost (the per-course lines are on the request's page)
export function CostTotal({ cost }) {
  if (!cost) return '—';
  return <span className="tabular nowrap">{money(cost.total, cost.currency)}</span>;
}

// The settlement status of an approved request ('—' while there is none)
export function SettlementBadge({ status }) {
  if (!status) return <span className="text-secondary">—</span>;
  return <StatusBadge status={settlementLabel(status)} tone={status === 'paid' ? 'success' : undefined} />;
}

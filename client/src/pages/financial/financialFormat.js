// Display helpers and filter definitions for financial records screens
import { formatMoney, formatDate, formatDateTime } from '../../lib/format.js';

export { formatMoney, formatDate, formatDateTime };

export const FINANCIAL_STATUS_LABELS = {
  awaiting_payment_choice: 'Awaiting Payment Choice',
  awaiting_payment: 'Awaiting Payment',
  paid: 'Paid',
  deferred: 'Deferred',
  refunded: 'Refunded',
  deferred_cancelled: 'Deferred Cancelled',
};

export const SETTLEMENT_OPTION_LABELS = {
  pay_now: 'Pay now',
  next_installment: 'Next installment',
};

export const PAYMENT_METHOD_LABELS = {
  wallet: 'Wallet',
  gateway: 'Payment Gateway',
};

export const financialStatusLabel = (status) =>
  FINANCIAL_STATUS_LABELS[status] ?? status ?? '—';

export const settlementOptionLabel = (option) =>
  SETTLEMENT_OPTION_LABELS[option] ?? option ?? '—';

export const paymentMethodLabel = (method) =>
  PAYMENT_METHOD_LABELS[method] ?? method ?? '—';

export const FILTER_KEYS = ['status', 'settlementOption', 'startDate', 'endDate'];

export function buildFinancialFilterDefinitions() {
  return [
    {
      key: 'status',
      label: 'Status',
      options: Object.entries(FINANCIAL_STATUS_LABELS).map(([value, label]) => ({
        value,
        label,
      })),
    },
    {
      key: 'settlementOption',
      label: 'Settlement option',
      options: Object.entries(SETTLEMENT_OPTION_LABELS).map(([value, label]) => ({
        value,
        label,
      })),
    },
  ];
}

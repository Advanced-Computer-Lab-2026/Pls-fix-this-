// Tools: bills, payments and the wallet (advising students only). The payments and wallet modules
// keep money in piasters; inEGP turns every amount into pounds before the assistant sees it.
import { getMyPaymentRequests, getStudentPaymentHistory } from '../../payments/payments.service.js';
import { getMyWalletHistory } from '../../wallet/wallet.service.js';
import { inEGP } from '../chatbot.rules.js';
import { NO_INPUT } from './common.js';

export const financesTools = [
  {
    name: 'get_payment_requests',
    description:
      "What the advising student still has to pay: approved extra-hours bills waiting for a payment choice (courses, hours, price per hour, total in EGP, whether Pay now and Add to next installment are possible, the last failed card payment), rejected requests with the coordinator's note, and the wallet balance. Use it for 'what do I owe', 'did my card payment fail', 'can I pay from my wallet'.",
    schema: NO_INPUT,
    // The same call the Payment requests page makes (it also brings newly approved requests in as bills)
    run: async ({ user }) => inEGP(await getMyPaymentRequests(user)),
  },
  {
    name: 'get_payment_history',
    description:
      "The advising student's settled extra-hours bills: paid ones (method, date, transaction reference) and ones added to an installment (deferred charge and its status), with amounts in EGP and status history, including refunds and cancelled deferrals.",
    schema: NO_INPUT,
    run: async ({ user }) => inEGP(await getStudentPaymentHistory(user)),
  },
  {
    name: 'get_wallet',
    description:
      "The advising student's wallet: balance in EGP, status, and every credit (top-up, refund) and debit (payment) with its amount and the balance after it, newest first.",
    schema: NO_INPUT,
    maxItems: 30,
    run: async ({ user }) => inEGP(await getMyWalletHistory(user.id)),
  },
];

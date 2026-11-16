// The sandbox gateway's test cards. The card never leaves the browser, so the "bank's answer" is
// decided here from the number and only that answer is sent to the API.
//   outcome: approved | declined | insufficient_funds | expired_card (the API's SANDBOX_OUTCOMES)
export const SANDBOX_CARDS = [
  { number: '4242424242424242', brand: 'Visa', outcome: 'approved', result: 'Approved' },
  { number: '5555555555554444', brand: 'Mastercard', outcome: 'approved', result: 'Approved' },
  { number: '378282246310005', brand: 'Amex', outcome: 'approved', result: 'Approved' },
  { number: '4000000000000002', brand: 'Visa', outcome: 'declined', result: 'Declined' },
  { number: '4000000000009995', brand: 'Visa', outcome: 'insufficient_funds', result: 'Insufficient funds' },
  { number: '4000000000000069', brand: 'Visa', outcome: 'expired_card', result: 'Expired card' },
];

// Any other valid card is approved
export function sandboxOutcome(number) {
  const digits = String(number ?? '').replace(/\D/g, '');
  return SANDBOX_CARDS.find((card) => card.number === digits)?.outcome ?? 'approved';
}

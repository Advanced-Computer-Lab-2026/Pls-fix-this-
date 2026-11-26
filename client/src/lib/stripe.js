// Stripe.js for the card page (Stripe sandbox only). No Stripe Elements: the student types the card
// into our own PaymentCardForm, and the browser sends it straight to Stripe with the publishable key
// ("publishable-key card tokenization", enabled on the sandbox account). The card never reaches our
// server; only Stripe's signed webhook tells the server a payment succeeded.
//
// SANDBOX ONLY: the digits pass through this page's JavaScript, which puts a live integration in the
// heaviest PCI scope. A real integration would use Stripe's own card fields instead.
import { loadStripe } from '@stripe/stripe-js';

const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const usable = typeof publishableKey === 'string' && publishableKey.startsWith('pk_test_');

// Loaded once, at module level. Null when the key is missing or is not a sandbox publishable key.
export const stripePromise = usable ? loadStripe(publishableKey) : null;

// Sends the typed card straight to Stripe (publishable key, never our server) → { id: 'pm_...', card }
export async function createCardPaymentMethod({ number, name, month, year, cvv }) {
  const body = new URLSearchParams({
    type: 'card',
    'card[number]': number,
    'card[exp_month]': month,
    'card[exp_year]': year,
    'card[cvc]': cvv,
    'billing_details[name]': name,
  });
  const res = await fetch('https://api.stripe.com/v1/payment_methods', {
    method: 'POST',
    headers: { Authorization: `Bearer ${publishableKey}` },
    body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message ?? 'The card could not be read');
  return data;
}

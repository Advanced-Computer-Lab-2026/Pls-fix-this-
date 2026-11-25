// Stripe in the browser (sandbox only). loadStripe runs once, when this module is first imported,
// never per render. Only the publishable key lives here: Vite exposes VITE_* variables to the page.
import { loadStripe } from '@stripe/stripe-js';

const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;

// Live keys are refused: this project only ever takes test payments. A secret key (sk_) put here by
// mistake is never used either.
const usable = typeof publishableKey === 'string' && publishableKey.startsWith('pk_test_');

// Null when card payments are not configured (the card page says so instead of loading Stripe)
export const stripePromise = usable ? loadStripe(publishableKey) : null;

// Fallbacks match tokens.css, for when the page's styles have not loaded (tests, jsdom)
const FALLBACK = {
  '--color-text': '#1c1c1e',
  '--color-text-tertiary': '#8e8e94',
  '--color-danger': '#d1242f',
  '--font-text': "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

// The text inside Stripe's card fields (StripeCardForm), matching our inputs (components/ui/Field.css).
// Stripe draws it in its own frame, so the design tokens are read from the page and passed as values;
// the field's box (border, radius, focus) is our own element, styled in paymentCard.css.
export function cardElementStyle() {
  const styles = typeof window === 'undefined' ? null : window.getComputedStyle(document.documentElement);
  const t = (name) => styles?.getPropertyValue(name).trim() || FALLBACK[name];
  return {
    base: {
      color: t('--color-text'),
      fontFamily: t('--font-text'),
      fontSize: '15px',
      lineHeight: '20px',
      '::placeholder': { color: t('--color-text-tertiary') },
    },
    invalid: { color: t('--color-danger'), iconColor: t('--color-danger') },
  };
}

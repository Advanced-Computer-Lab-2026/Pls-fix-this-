# PaymentCard

An interactive card-entry form in React: a virtual card fills in digit by digit, highlights the part that matches the focused input, and flips to its back for the CVV. The look and behaviour follow Muhammed Erdem's "Interactive Paycard" (Vue), rebuilt with function components and hooks and styled with this project's design tokens.

It is used by the sandbox gateway page ([../gateway/PaymentGateway.jsx](../gateway/PaymentGateway.jsx)), which also passes the student's saved cards.

## Usage

```jsx
import { PaymentCardForm } from './components/PaymentCard/PaymentCardForm.jsx';

<PaymentCardForm
  onSubmit={async (card) => { /* card: { number, name, month, year, cvv } */ }}
  submitLabel="Pay EGP 250.00"
/>
```

### `<PaymentCardForm>` props

| Prop | Type | What it does |
|---|---|---|
| `onSubmit` | `(card) => any \| Promise` | Called only when every field is valid. `card.number` is digits only, `month` is `"01"`..`"12"`, `year` is four digits. The form shows a loading state until it settles. Return `false` to keep what was typed (e.g. the card was declined); anything else clears the form. |
| `submitLabel` | string | The button's text. Default `"Pay"`. |
| `submitDisabled` | boolean | Blocks paying, not typing, while the caller is not ready. |
| `summary` | node | Shown under the card (what is being paid). |
| `notice` | node | Shown above the fields (e.g. "card declined"). |
| `savedCards` | `[{ id, brand, number, last4, holderName, expMonth, expYear, expired }]` | Listed above the fields as a radio group, with "Use a new card" last. Picking one fills in the number, name and expiry, leaves the CVV empty and moves focus to it (on a click or tap; arrowing through the group does not move focus). The card on screen takes the saved card's design. |
| `savedCardsStatus` | `'loading' \| 'ready' \| 'error'` | Loading shows placeholder rows; error shows a one-line note and the form still works. |

### `<CardPreview>` on its own

The card is purely presentational, so it can be driven by anything:

```jsx
<CardPreview data={{ number, name, month, year, cvv }} focused="number" brand="visa" />
```

| Prop | Type | What it does |
|---|---|---|
| `data` | `{ number, name, month, year, cvv }` | What to show. The middle digits are always drawn as `*`, and the CVV as one `*` per digit. |
| `focused` | `'number' \| 'name' \| 'expiry' \| 'cvv' \| null` | Where the highlight sits; `'cvv'` flips the card. |
| `brand` | string | Defaults to the brand detected from `data.number`. |
| `background` | number | Which of the four card designs to show. |
| `onFieldClick` | `(field) => void` | A part of the card was clicked (`'number'`, `'name'` or `'expiry'`). |

## Behaviour

- **Brand detection** from the first digits: Visa, Mastercard (including the 2-series), Amex, Discover, UnionPay, Diners Club, JCB and Troy. Amex and Diners use their own number grouping; Amex has a 4-digit CVV. Meeza is not detected: its BIN ranges could not be confirmed.
- **Validation** runs when a field is left and on submit, not on every keystroke: Luhn and length for the number, a name, an expiry month and year chosen, and the CVV length. Whether the card has **expired** is not decided here: the server checks it against today's date (past months of the current year still cannot be picked by hand, and a saved card's past year is added to the year list so the card can be shown as it is). Errors are text under the field, linked with `aria-describedby`.
- **Accessibility:** the card graphic is `aria-hidden`; every input has a real label. With `prefers-reduced-motion` the flip, the sliding characters and the moving highlight switch instantly.
- **Responsive:** card on the left and form on the right; below 900px the card sits above the form. The card keeps the bank-card shape (1.586:1) at every width.

## Two ways to drive it

**Stripe sandbox with publishable-key tokenization (what is built).** The form's own inputs drive the card and hold the card data, exactly as before. On Pay, `PaymentGateway` sends the card straight from the browser to Stripe with the **publishable** key (`client/src/lib/stripe.js`: `POST https://api.stripe.com/v1/payment_methods` → `pm_...`), then confirms the checkout's PaymentIntent with `stripe.confirmCardPayment` (3D Secure opens in Stripe's own window). The card never reaches our server; Stripe decides approved or why not, and only Stripe's signed webhook tells the server the payment succeeded. This needs "card tokenization with the publishable key" enabled on the Stripe account, which Stripe allows for test mode. The saved cards are Stripe's public test numbers (4242…, 5555…4444, 4000…9995, 2223…3222, 4000…0002).

**Sandbox only.** The digits pass through this page's JavaScript, so this is not the setup for live keys (see PCI below).

**A live gateway (not built).** Hosted-field gateways (Stripe Elements, Paymob, Adyen, Checkout.com Frames) keep the number inside their own iframe, so the page cannot read it. Render the provider's fields in place of this form's inputs and drive `<CardPreview>` from the provider's events: `brand` from its change event, `focused` from its focus and blur events, and `data.number` left empty or set to bullets plus the last four digits when the provider gives them. Nothing in `CardPreview` needs to change for that.

## Security and PCI scope

- Card data lives only in `PaymentCardForm`'s React state. It is never logged, never written to `localStorage`, `sessionStorage` or cookies, and leaves only through `onSubmit`. It is cleared after a successful submit and gone on unmount. The saved-cards list shows only the last four digits.
- The middle digits are masked on the card graphic, and the CVV is never drawn.
- **PCI DSS:** a page that collects raw card numbers in its own inputs is in the heavier **SAQ A-EP** scope, and **SAQ D** once the numbers touch your own server. Here they go from the page straight to Stripe, never to our server, but the page's JavaScript still sees every digit. That is acceptable only because the keys are Stripe test keys and no real card is involved. For real payments use the provider's hosted fields as described above.

## Files

| File | Job |
|---|---|
| `PaymentCardForm.jsx` | Owns the card data, focus and errors; renders the card and the inputs |
| `CardPreview.jsx` | The card, front and back |
| `CardNumberDisplay.jsx`, `CardHolderDisplay.jsx`, `SlideText.jsx` | The per-character animations |
| `FocusBox.jsx` | The moving highlight |
| `SavedCards.jsx` | The saved-cards radio list and "Use a new card" |
| `CardSelect.jsx` | The themed expiry month and year dropdowns: a select-only combobox (WAI-ARIA) with native-select keyboard. It can also render a hidden native `<select>` for browser autofill (`autoComplete` prop), which the card form leaves off: the fields carry `autocomplete="off"`, so the browser never treats the form as a payment form (no autofill prompt, and no "Automatic payment methods filling is disabled" warning over http). Saved cards fill it instead. |
| `CardArt.jsx` | The chip and brand marks, drawn as SVG |
| `cardUtils.js` | Brand detection, masks, formatting, Luhn, expiry, validation |
| `paymentCard.css` | Styles, in the project's tokens |

## Tests

`npm test` in `client/` runs Vitest: `cardUtils.test.js` (brands, formatting, masking, Luhn, expiry lists, validation) and `PaymentCardForm.test.jsx` (flip on CVV focus, masking, Amex, validation, submit, no logging or storage, and saved cards: listing, filling all but the CVV, expired cards, switching to a new card).

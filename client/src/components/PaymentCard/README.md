# PaymentCard

An interactive card-entry form in React: a virtual card fills in digit by digit, highlights the part that matches the focused input, and flips to its back for the CVV. The look and behaviour follow Muhammed Erdem's "Interactive Paycard" (Vue), rebuilt with function components and hooks and styled with this project's design tokens.

The card payment page ([../gateway/PaymentGateway.jsx](../gateway/PaymentGateway.jsx)) uses it through `StripeCardForm`, where Stripe's hosted fields replace the number, expiry and CVV inputs (see "Two ways to drive it").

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

**Own inputs (`PaymentCardForm`).** The form's own inputs drive the card and hold the card data, and `onSubmit` receives it. This was used with the earlier sandbox bank; it is no longer used by the payment page, because Stripe never accepts raw card numbers from a page's own inputs.

**Stripe's hosted fields (`StripeCardForm`, what the payment page uses).** The card number, expiry and CVV are Stripe Elements (`CardNumberElement`, `CardExpiryElement`, `CardCvcElement`), each in Stripe's iframe, so the page never sees the digits. The holder name is our own input. `<CardPreview>` is driven by Stripe's events: `brand` from the number's change event, `focused` from each field's focus and blur, and the number shown as stars (`numberChars`) as Stripe reports it empty, partial or complete. Must be rendered inside `<Elements>`; `onSubmit({ stripe, card, name })` hands the number element to `stripe.confirmCardPayment`. It takes the same `savedCards` / `savedCardsStatus` props as `PaymentCardForm` (cards saved on Stripe: `{ id, brand, last4, holderName, expMonth, expYear, expired }`). Picking one shows it on the card with its last four digits, fills the fields and moves to Stripe's CVV field; then `onSubmit({ stripe, savedCardId, cvc, name })`. It behaves like `PaymentCardForm` otherwise: the holder starts empty, clicking a part of the card focuses its field, and with a saved card picked the name can be changed (the card stays picked). A saved card's number and expiry cannot be put into Stripe's fields, so they are shown in our own fields; typing in either switches to a new card in Stripe's field there, keeping the name.

## Security and PCI scope

- Card data lives only in `PaymentCardForm`'s React state. It is never logged, never written to `localStorage`, `sessionStorage` or cookies, and leaves only through `onSubmit`. It is cleared after a successful submit and gone on unmount. The saved-cards list shows only the last four digits.
- The middle digits are masked on the card graphic, and the CVV is never drawn.
- **PCI DSS:** a page that collects raw card numbers in its own inputs is in the heavier **SAQ A-EP** scope, and **SAQ D** once the numbers touch your own server, as they do with the sandbox bank. That is acceptable only because no real card is involved. For real payments use the provider's hosted fields as described above.

## Files

| File | Job |
|---|---|
| `StripeCardForm.jsx` | The form the payment page uses: Stripe's hosted fields drive the card |
| `PaymentCardForm.jsx` | Owns the card data, focus and errors; renders the card and its own inputs |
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

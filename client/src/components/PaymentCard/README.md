# PaymentCard

An interactive card-entry form in React: a virtual card fills in digit by digit, highlights the part that matches the focused input, and flips to its back for the CVV. The look and behaviour follow Muhammed Erdem's "Interactive Paycard" (Vue), rebuilt with function components and hooks and styled with this project's design tokens.

It is used by the sandbox gateway page ([../gateway/PaymentGateway.jsx](../gateway/PaymentGateway.jsx)).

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
| `testCards` | `[{ number, brand, result }]` | Sandbox only: listed under the button as one-click fills. |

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
- **Validation** runs when a field is left and on submit, not on every keystroke: Luhn and length for the number, a name, an expiry that has not passed (past months of the current year cannot be picked), and the CVV length. Errors are text under the field, linked with `aria-describedby`.
- **Accessibility:** the card graphic is `aria-hidden`; every input has a real label. With `prefers-reduced-motion` the flip, the sliding characters and the moving highlight switch instantly.
- **Responsive:** card on the left and form on the right; below 900px the card sits above the form. The card keeps the bank-card shape (1.586:1) at every width.

## Two ways to drive it

**Demo / sandbox mode (what is built).** The form's own inputs drive the card and hold the card data. With the sandbox gateway that data never leaves the browser: the outcome is decided locally (`sandboxCards.js`) and only the outcome is sent to the API.

**A real gateway (not built).** Hosted-field gateways (Stripe Elements, Paymob, Adyen, Checkout.com Frames) keep the number inside their own iframe, so the page cannot read it. Render the provider's fields in place of this form's inputs and drive `<CardPreview>` from the provider's events: `brand` from its change event, `focused` from its focus and blur events, and `data.number` left empty or set to bullets plus the last four digits when the provider gives them. Nothing in `CardPreview` needs to change for that.

## Security and PCI scope

- Card data lives only in `PaymentCardForm`'s React state. It is never logged, never written to `localStorage`, `sessionStorage` or cookies, and leaves only through `onSubmit`. It is cleared after a successful submit and gone on unmount.
- The middle digits are masked on the card graphic, and the CVV is never drawn.
- **PCI DSS:** a page that collects raw card numbers in its own inputs and passes them to a real processor is in the heavier **SAQ A-EP** scope (or SAQ D if the numbers touch your server). That is acceptable here only because the sandbox never receives them. For real payments use the provider's hosted fields as described above.

## Files

| File | Job |
|---|---|
| `PaymentCardForm.jsx` | Owns the card data, focus and errors; renders the card and the inputs |
| `CardPreview.jsx` | The card, front and back |
| `CardNumberDisplay.jsx`, `CardHolderDisplay.jsx`, `SlideText.jsx` | The per-character animations |
| `FocusBox.jsx` | The moving highlight |
| `CardSelect.jsx` | The themed expiry month and year dropdowns: a select-only combobox (WAI-ARIA) with native-select keyboard, plus a hidden native `<select>` that keeps card autofill working |
| `CardArt.jsx` | The chip and brand marks, drawn as SVG |
| `cardUtils.js` | Brand detection, masks, formatting, Luhn, expiry, validation |
| `sandboxCards.js` | The sandbox test cards and their outcomes |
| `paymentCard.css` | Styles, in the project's tokens |

## Tests

`npm test` in `client/` runs Vitest: `cardUtils.test.js` (brands, formatting, masking, Luhn, expiry, test cards) and `PaymentCardForm.test.jsx` (flip on CVV focus, masking, Amex, validation, submit, no logging or storage).

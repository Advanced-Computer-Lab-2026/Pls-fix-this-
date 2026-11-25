# Task: put Stripe (sandbox) behind the ui/seif2 card gateway, without changing its UI

> **SECRETS INSIDE.** This file contains real keys (Stripe sandbox, MongoDB Atlas, JWT, Resend, Google).
> It is listed in `.gitignore`. Never commit it, paste it into an issue or PR, or send it to anyone
> outside the team. Delete it when the task is done.

## 1. Goal

Branch `ui/seif2` has a home-made **sandbox card gateway**: a fake bank (`gatewaycards` collection)
that checks typed card numbers on our server. Replace that fake bank with **Stripe in test mode**
(account "Advisely sandbox"), so that:

- the card page, its animations, the saved-cards list and every message look and behave **exactly as
  on ui/seif2** (same components, same `data-testid`s, same texts);
- a payment is a real Stripe PaymentIntent, charged by Stripe;
- **only Stripe's signed webhook** marks a payment paid and credits the wallet / settles the bill,
  exactly once.

Work on a new branch from `ui/seif2` (e.g. `team1/stripe-seif2-ui`). Follow `CLAUDE.md` (module layout,
thin controllers, services throw, rules are pure, modules talk only through services).

## 2. The approach (decided, do not change it)

Stripe normally only accepts cards typed into its own iframe fields (Stripe Elements), which would
hide the digits from the page and break the ui/seif2 card animation. Instead, **publishable-key card
tokenization has been enabled** in the sandbox Dashboard (Settings > Integration). So:

1. The student types the card into the **existing** `PaymentCardForm` (unchanged).
2. On Pay, the **browser** sends the card directly to Stripe with the **publishable key**:
   `POST https://api.stripe.com/v1/payment_methods` → `pm_...`. The card never reaches our server.
3. The browser calls `stripe.confirmCardPayment(clientSecret, { payment_method: pm.id })` (3D Secure
   opens in Stripe's own modal over the page).
4. Stripe sends `payment_intent.succeeded` / `payment_intent.payment_failed` to our webhook; the
   server applies it; the page polls the checkout until it is paid, then shows the existing receipt.

Verified on 2026-11-25 against this sandbox: tokenization with the publishable key works, and the
charge outcomes are:

| Test card | Charge result |
|---|---|
| `4242 4242 4242 4242` | succeeded |
| `5555 5555 5555 4444` | succeeded |
| `2223 0031 2200 3222` (Mastercard 2-series) | succeeded |
| `4000 0000 0000 9995` | declined `insufficient_funds`: "Your card has insufficient funds. …" |
| `4000 0000 0000 0069` | declined `expired_card`: "Your card has expired." |
| `4000 0000 0000 0002` | declined `card_declined`: "Your card was declined." |
| `4000 0025 0000 3155` | `requires_action` (3D Secure), then succeeded |
| any card with an expiry in the past | declined `expired_card`: "Your card has expired." |

Any CVC works in test mode. A number that is not a Stripe test card is refused by Stripe.

> This deliberately differs from `STRIPE_INTEGRATION.md` ("raw card data must never pass through our
> code"): the digits pass through our page's JavaScript (never our server). Acceptable only for the
> sandbox; say so in `DOCUMENTATION.md`.

## 3. Secrets and environment

Both `.env` files are git-ignored (`.gitignore` has `.env`). Make them contain the following.

### `server/.env` (complete file)

```
PORT=5000
MONGO_URI=mongodb+srv://youssef:Youssef26@pls-fix-this.gw6mjoj.mongodb.net/?appName=Pls-fix-this

# Auth: two different random secrets
JWT_ACCESS_SECRET=284d91451bfe0ebbe06d9622a9fbec673b132f401a7ba156b0579d40a5f079d25ab5998c401326d3f5e34697f2893ac1
JWT_REFRESH_SECRET=90dfa62a72a7208aa6ba4ca34d587ff808ee244142b88e876205b42370d41a98b9fcb16494d33bb41168d8ab9e3610bd

# Email (Resend): paste the API key after the = sign
RESEND_API_KEY=re_Y1viN7HJ_36bvcdvSf5sDrMhn7JvapX5B
EMAIL_FROM="Advisely <no-reply@auth.guc-advisely.com>"
EMAIL_FROM_NOTIFY="Advisely <no-reply@notify.guc-advisely.com>"
OTP_TTL_MINUTES=10
OTP_MAX_ATTEMPTS=5

# Google Calendar sync (OAuth client "advisely-514517")
GOOGLE_CLIENT_ID=11840168948-ufil16h5fmvh9hg7nb809n8orppe817c.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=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
CALENDAR_TOKEN_KEY=5d1e18224c02a8fd07f25cd092a3cb786ec2be3a1e446c781d6e13520617c399

# Stripe sandbox (test mode only). Secret key: Dashboard > Advisely sandbox > Developers > API keys.
STRIPE_SECRET_KEY=sk_test_51Ufge51ZMcPHLAiNFmuKy3qYKNUmtmkkTCjoRtN6ftUzOmwKPKi1XyRmXebeSXdEribmtENZjySLm9z2n8QqfXvD00SWA0u8lq
# Printed by: stripe listen --forward-to localhost:5000/api/gateway/webhook
STRIPE_WEBHOOK_SECRET=whsec_EqrYOXPZV2KXN3OOxQvI5ws8XtI2nLiP
```

### `client/.env` (complete file)

```
# Stripe sandbox publishable key (pk_test_...). Only publishable values belong here: Vite sends VITE_* to the browser.
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_51Ufge51ZMcPHLAiNNaUv0GPiwLbkjKN1cNOehinv79kptVQEMfAQdLFZLevfsEBv4m9z8zcQ7qQIob5jwOYK5X8g00fVxdneYI
```

Notes:
- `STRIPE_WEBHOOK_SECRET` above is the secret the **Stripe CLI** uses on this computer for this
  account (stable across `stripe listen` runs). On another computer, run `stripe listen --print-secret`
  and use that value instead.
- `MONGO_URI` is the **shared team database** on Atlas (database `test`). Never run tests, seeds,
  migrations or cleanups against it without the user's explicit OK. Tests use `Timeplex_test` (see §8).
- Only `VITE_*` values reach the browser: put **only** the `pk_test_` key in `client/.env`, never an
  `sk_` key.
- Add placeholders (no real values) for the three Stripe variables to `server/.env.example`, and create
  `client/.env.example` with `VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...`.

## 4. Install

```bash
# server
cd server
npm i stripe

# client (only Stripe.js is needed: no Elements, no React wrapper)
cd ../client
npm i @stripe/stripe-js
```

Stripe CLI (to receive webhooks locally), Windows. Either:

```powershell
scoop bucket add stripe https://github.com/stripe/scoop-stripe-cli.git
scoop install stripe
```

or download `stripe_<version>_windows_x86_64.zip` from https://github.com/stripe/stripe-cli/releases,
check it against `stripe-windows-checksums.txt` from the same release, and unzip `stripe.exe`.
No `stripe login` is needed if you pass the secret key:

```bash
# Git Bash, from server/ (reads the key from .env without printing it)
export STRIPE_API_KEY=$(grep "^STRIPE_SECRET_KEY=" .env | cut -d= -f2- | tr -d '\r')
stripe listen --forward-to localhost:5000/api/gateway/webhook \
  --events payment_intent.succeeded,payment_intent.payment_failed
```

Keep it running while testing payments. Without it, payments are charged by Stripe but never applied.

## 5. Server changes

### 5.1 `server/src/config/stripe.js` (new)

```js
import Stripe from 'stripe';
import { AppError } from '../core/errors/AppError.js';

const API_VERSION = '2026-11-18.endive'; // what stripe@23 ships with; pin it
export const STRIPE_CURRENCY = 'egp';    // amounts are piasters = Stripe's smallest EGP unit

let client = null;
let testClient = null;

export function getStripe() {
  if (testClient) return testClient;
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new AppError(503, 'Card payments are not configured on this server');
  if (!key.startsWith('sk_test_')) throw new AppError(503, 'Only Stripe sandbox (sk_test_) keys are allowed');
  client = new Stripe(key, { apiVersion: API_VERSION, appInfo: { name: 'Advisely' } });
  return client;
}

// Verifies the webhook signature against the RAW body; needs only the webhook secret
export function constructWebhookEvent(rawBody, signature) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new AppError(503, 'The Stripe webhook is not configured on this server');
  return Stripe.webhooks.constructEvent(rawBody, signature ?? '', secret);
}

export function setStripeForTests(fake) { testClient = fake; }
```

### 5.2 Webhook route and raw body (`app.js`)

The signature is computed over the exact bytes, so the webhook must get the raw body and be mounted
**before** `app.use(express.json())`:

```js
import { webhookRouter as stripeWebhook } from './modules/gateway/gateway.routes.js';
// ...
app.use('/api/gateway/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.use(express.json());
```

In `gateway.routes.js` export `webhookRouter` (`POST /` → `controller.handleWebhook`, **no** `auth`).
Controller: `const event = service.verifyEvent(req.body, req.get('stripe-signature')); await service.handleEvent(event); res.json({ received: true });`
`verifyEvent` turns any signature failure into `AppError(400, 'Invalid Stripe signature')`.

### 5.3 Endpoints (keep ui/seif2 paths and response shapes)

| Route | Change |
|---|---|
| `GET /api/gateway/cards` | keep; cards are now Stripe test cards (§5.5); same shape `{ id, brand, number, last4, holderName, expMonth, expYear, expired }` |
| `POST /api/gateway/checkouts` | keep body `{ purpose, amount }` / `{ purpose, financialRecordId }`, `retryOf` optional; now also creates the PaymentIntent and returns `201 { checkout, clientSecret }` |
| `GET /api/gateway/checkouts/:reference` | **new**: `{ checkout, wallet }` for polling; `wallet` = `{ balance, currency, status, ledgerReference }` for a paid top-up, else `null` |
| `POST /api/gateway/checkouts/:reference/cancel` | keep; also cancel the PaymentIntent on Stripe (best effort, ignore errors) |
| `POST /api/gateway/checkouts/:reference/complete` | **remove** (the browser pays through Stripe now); remove `completeCheckoutSchema` |
| `POST /api/gateway/webhook` | **new**, Stripe only (§5.2) |

`req.user` is `{ id, name, email, role }` (use `req.user.id`, not `_id`).

### 5.4 Opening a checkout (`gateway.service.createCheckout`)

1. Same checks as today: top-up → `amountProblem` + `assertCanTopUp`; bill → `prepareBillCheckout`
   (the amount comes from the database, never from the browser).
2. **Top-up minimum becomes EGP 50** (`AMOUNT_LIMITS.wallet_top_up.min = 50_00`, max stays 20,000):
   Stripe refuses charges worth less than about USD 0.50. Update `client/src/pages/wallet/walletFormat.js`
   (`TOP_UP_LIMITS`, message "The smallest top-up is EGP 50") and the `TopUpDialog` placeholder
   ("Between 50 and 20,000"). This is the only visible text change.
3. **Retry** (`retryOf`): the decline's webhook may not have arrived yet when the page asks for attempt 2.
   If the previous attempt is still `pending`, retrieve its PaymentIntent from Stripe; if it has
   `last_payment_error` (status `requires_payment_method`), close the previous payment as `failed` with
   that message (and for a bill call `recordBillPaymentFailure`), cancel that intent, then continue.
   `mayRetry` stays as it is.
4. `createGatewayPayment(... provider: 'stripe')` (cancels abandoned pending checkouts; return their
   `gateway.sessionId`s too and cancel those intents on Stripe, best effort).
5. `stripe.paymentIntents.create({ amount, currency: 'egp', automatic_payment_methods: { enabled: true }, description, metadata: { paymentId, paymentReference, studentId, purpose, financialRecordId? } }, { idempotencyKey: 'checkout:' + paymentId })`.
   On a Stripe error: close the payment as `failed`, answer `400 This amount is too small for a card payment`
   for `code === 'amount_too_small'`, else `502` with a generic message (log Stripe's message server-side only).
6. Save the intent id in `payment.gateway.sessionId`; return `{ checkout: publicCheckout(payment), clientSecret }`.

### 5.5 Saved cards = Stripe test cards (keep the ui/seif2 list and its five slots)

Keep `GatewayCard` (`gatewaycards`) and `listSavedCards` / `issueStarterCards`, but the cards are now
Stripe's public test numbers (no balance, no CVV hash, no status: **Stripe** decides the outcome):

| Slot | Brand | Number | Expiry when issued | Outcome on Stripe |
|---|---|---|---|---|
| 1 | visa | `4242424242424242` | 36 months ahead | approved |
| 2 | mastercard | `5555555555554444` | end of this month | approved until the month ends, then "Your card has expired." |
| 3 | visa | `4000000000009995` | 24 months ahead | "Your card has insufficient funds." |
| 4 | mastercard | `2223003122003222` | 8 months ago | "Your card has expired." |
| 5 | visa | `4000000000000002` | 30 months ahead | "Your card was declined." |

- Remove `cvvHash`, `balance`, `status` from the schema and the rules that used them (`cardDecision`,
  `resultOf`, `SANDBOX_CVV`, balance logic, `cardNumberFrom`/random digits). Keep `addMonths`,
  `isCardExpired`, `holderNameOf`, `publicSavedCard`, `mayRetry`, `publicCheckout`, `amountProblem`.
- **Every student now has the same numbers**, so drop the `unique: true` on `number` (keep the unique
  `{ holder, slot }` index).
- **Existing data** (the shared DB already has old random-number cards and the old unique index
  `number_1`): write `server/seed/migrateGatewayCards.js` + `npm run migrate:gateway-cards` that drops
  `number_1` if present and deletes the old starter cards (they are re-issued with Stripe numbers on the
  next `GET /cards`). Make `listSavedCards` also re-issue a student's set when any saved number is not
  one of the Stripe test numbers. **Ask the user before running the migration on the shared DB.**

### 5.6 Webhook handling (`gateway.service.handleEvent`)

Find our payment **by the intent id** (`gateway.sessionId`), never by metadata.

- `payment_intent.succeeded`:
  - unknown intent or already `paid` → ignore;
  - amount or currency different from the payment → ignore (log the intent id);
  - in one `mongoose.connection.transaction`: `markGatewayPaymentPaid(paymentId, intent.id)` **from
    `pending`, `failed` or `cancelled`** (a later success after a decline or a closed page is real money;
    set `paidAt`, `gateway.transactionRef = intent.id`, `$unset failureReason`), then `creditTopUp`
    (top-up) or `settleBillByGateway` (bill). `markGatewayPaymentPaid` returning `null` = already applied.
  - if applying is refused (bill paid from the wallet or deferred meanwhile, wallet frozen, student gone,
    duplicate key on `one_paid_per_bill`): `stripe.refunds.create({ payment_intent }, { idempotencyKey: 'refund:' + intent.id })`
    and close the payment as `failed` with `Refunded: <reason>`. Rethrow anything else (DB down → 500, so
    Stripe retries).
  - `settleBillByGateway` / `recordBillPaymentFailure` need the student as `{ id, name, email, role }`:
    load it with `users.service.findUserById` (`fullName`, `gucEmail`).
- `payment_intent.payment_failed`: if the payment is still `pending`, close it `failed` with
  `intent.last_payment_error.message`; for a bill also `recordBillPaymentFailure`.
- anything else → ignore. Always answer `200 { received: true }` once handled.

Exactly-once is guaranteed by: the status-guarded update, `LedgerEntry.idempotencyKey` `pay:<paymentId>`
(unique) and `Payment.gateway.transactionRef` (unique sparse). **No other schema change.**

Helpers to add in `payments.service.js`: `attachGatewaySession(paymentId, sessionId)`,
`findGatewayPaymentBySession(sessionId)`; `closeGatewayPayment(paymentId, status, reason, fromStatuses = ['pending'])`.
In `wallet.service.js`: `findPaymentLedgerReference(paymentId, type = 'debit')` (use `'credit'` for the
top-up receipt).

## 6. Client changes (the UI must not change)

**Do not touch** `components/PaymentCard/*` (card, form, saved cards, selects, CSS, tests) or the
markup/CSS of `components/gateway/PaymentGateway.jsx` / `gateway.css`. Only the payment logic inside
`PaymentGateway.jsx` changes.

### 6.1 `client/src/lib/stripe.js` (new)

```js
import { loadStripe } from '@stripe/stripe-js';

const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const usable = typeof publishableKey === 'string' && publishableKey.startsWith('pk_test_');

// loaded once, at module level
export const stripePromise = usable ? loadStripe(publishableKey) : null;

// Sends the typed card straight to Stripe (publishable key, never our server) → pm_...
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
  return data; // { id: 'pm_...', card: { brand, last4, ... } }
}
```

### 6.2 `PaymentGateway.jsx`: only the logic

- Opening: `POST /gateway/checkouts` now returns `{ checkout, clientSecret }`; keep `clientSecret` in state
  (also for every retry checkout).
- `pay(card)` (the `onSubmit` of `PaymentCardForm`; return `false` to keep what was typed, as today),
  keeping the existing `PROCESSING_MS` minimum and phases:
  1. `pm = await createCardPaymentMethod(card)`. If it throws, show the message the same way a decline is
     shown and return `false` (no attempt was made, so no retry checkout).
  2. `const stripe = await stripePromise; const { error } = await stripe.confirmCardPayment(clientSecret, { payment_method: pm.id });`
  3. `error` → exactly the current decline path: show
     `` `${error.message.replace(/\.$/, '')}. Nothing was charged. Check with your bank or try another card.` ``,
     open the retry checkout with `retryOf: checkout.reference` (attempt 2 shows in the summary as today),
     return `false`.
  4. no error → poll `GET /gateway/checkouts/:reference` (about every 1 s, up to ~15 s). `paid` → existing
     receipt with `{ checkout, wallet }` and `onPaid(result)`; `failed` → show its `failureReason`
     (a refund case); still pending after the time limit → a `Notice` "Payment received: Stripe accepted
     your card; your balance will update shortly." with a Done button (the only new message).
- Remove the `/complete` call. Keep everything else (saved cards from `GET /gateway/cards`, cancel on
  close, badge "Sandbox", receipt fields). The receipt's "Gateway transaction" now shows the `pi_...` id.
- If `stripePromise` is `null`, show the existing "could not be opened" notice with "Card payments are
  not configured (VITE_STRIPE_PUBLISHABLE_KEY is missing)".

## 7. Docs

Update `DOCUMENTATION.md` §2.5 (Stripe sandbox, env vars, `stripe listen`, test cards and saved-card
table, webhook, exactly-once, the sandbox-only tokenization trade-off, the migration) and
`client/src/components/PaymentCard/README.md` ("Two ways to drive it": the form now feeds Stripe through
publishable-key tokenization).

## 8. Tests

- `npm test` in `server/` uses `Timeplex_test` (forced by `tests/helpers/testDb.js`). Transactions need
  a replica set: Atlas is one. If Atlas refuses this IP, start a throwaway local replica set (never touch
  the `mongodb://127.0.0.1:27017` service, it holds the user's other databases):
  ```bash
  mongod --dbpath <temp dir> --port 27027 --bind_ip 127.0.0.1 --replSet sbx
  # once: rs.initiate({ _id: 'sbx', members: [{ _id: 0, host: '127.0.0.1:27027' }] })
  TEST_MONGO_URI="mongodb://127.0.0.1:27027/?directConnection=true" npm test
  ```
- Add `tests/helpers/stripeFake.js`: a fake client set with `setStripeForTests()` that records
  `paymentIntents.create/retrieve/cancel` and `refunds.create`; sign webhook bodies with the **real**
  `Stripe.webhooks.generateTestHeaderString({ payload, secret })` and send them with
  `Content-Type: application/json` and `Stripe-Signature` (no mocking of verification).
- Rewrite `tests/gateway.api.test.js` / `gateway.rules.test.js` for the new flow; update the card
  payments in `payment-requests.api.test.js` and `payment-reversals.api.test.js` to pay through the
  webhook. Cover: checkout creates a pending payment + intent; amount limits (EGP 50 / 20,000); bad or
  missing signature → 400; `succeeded` credits once (same event twice and in parallel → one ledger entry);
  `payment_failed` → failed, wallet unchanged; success after failure/cancel → paid; amount/currency
  mismatch ignored; retry while the previous attempt is still pending; refund when the bill was settled
  another way or the wallet is frozen; starter cards are the Stripe numbers; only own checkouts; 401/403.
- Client: `npm test` (Vitest). `PaymentCardForm.test.jsx` and `cardUtils.test.js` must pass unchanged.
  (`src/components/ui/FilterMenu.test.jsx` already fails on ui/seif2: not part of this task.)

## 9. Check it in Chrome (Playwright)

Never test against the user's own dev servers (ports 5000/5173, shared Atlas DB) or send real emails.
Run a sandbox pair on other ports with a throwaway DB on the local replica set:

```bash
# server/ (Git Bash)
PORT=5055 MONGO_URI="mongodb://127.0.0.1:27027/stripe_e2e?directConnection=true" \
  RESEND_API_KEY=re_mock RESEND_BASE_URL=http://127.0.0.1:5999 CLIENT_ORIGIN=http://localhost:5199 node server.js
# client/
PORT=5055 npx vite --port 5199 --strictPort
# Stripe CLI → the sandbox API
stripe listen --forward-to localhost:5055/api/gateway/webhook --events payment_intent.succeeded,payment_intent.payment_failed
```

Express 5 prints "API listening" even when the port is taken: check which process owns 5055 before
trusting a run. Seed one advising student in `stripe_e2e` (`studentType: 'advising'`) with a wallet.
Playwright: `npm i playwright-core` in a temp folder and launch the installed Chrome
(`executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe'`). Two Vite servers sharing one
`node_modules` invalidate each other's dependency cache ("504 Outdated Optimize Dep"): run one at a time
or start with `--force`.

Useful selectors (unchanged ui/seif2 ones): `wallet-top-up`, `topup-amount-input`, `saved-card`
(`data-last4`), `saved-card-new`, `card-number-input`, `card-name-input`, `card-month-select` /
`card-year-select` (custom listboxes: click, then pick `role=option`), `card-cvv-input`, `card-submit`,
`card-preview`, `card-number-display`, `gateway-problem`, `gateway-receipt`, `gateway-new-balance`,
`gateway-done`, `gateway-close`, `gateway-reference`. The 3D Secure test page's approve button is
`#test-source-authorize-3ds` inside nested frames: wait until it is visible before clicking.

Acceptance (all through the page):
1. The page looks and animates exactly like ui/seif2 (compare screenshots); typed digits show on the
   card (first 4 + last 4), clicking the card focuses the matching field, saved cards fill the form.
2. Saved slot 1 (4242) and a typed 4242 / 5555…4444 → receipt; wallet +amount; one ledger entry.
3. Saved slot 3 (9995) → "Your card has insufficient funds. Nothing was charged…", attempt 2 opens;
   slots 4 and 5 → expired / declined; wallet unchanged after each.
4. Typed `4000 0025 0000 3155` → 3D Secure modal → approve → receipt.
5. A decline then a good card on attempt 2 → paid.
6. `stripe events resend <evt_id>` of a success → no second ledger entry.
7. Webhook with a bad signature → 400. Top-up of EGP 20 → refused by the amount dialog.
8. An extra-hours bill paid by card (Payment requests page) → bill Paid, extra hours active.

Afterwards stop the sandbox processes and delete the throwaway data.

## 10. Don't

- Don't use live keys (`sk_live_` / `pk_live_`); the code refuses them.
- Don't log or return the secret key, the webhook secret, or card data.
- Don't credit the wallet anywhere except the verified webhook (not on the browser's word, not on a
  return URL).
- Don't send card numbers to our server; don't store anything about a typed card on the payment.
- Don't change the ui/seif2 look, components or texts beyond the EGP 50 minimum and the
  "Payment received" fallback.
- Don't commit `.env` files or this file.

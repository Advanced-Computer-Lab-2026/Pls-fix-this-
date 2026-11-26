# Task: Connect the website's payment UI to the Stripe sandbox (demo gateway)

## Context

- **Project:** Advisely, a GUC scheduling and advising system (ACL project, Team 1).
- **Stack:** MERN with a React (Vite) frontend, Express backend, and MongoDB via Mongoose.
- **The site already has:**
  - A **payment UI** (a page/component where the student enters an amount and clicks Pay). Keep its layout and styling.
  - A **wallet + ledger** finance module: Mongoose models for wallets, ledger entries, payments and financial records, plus a `walletService` with transaction-based credit/debit logic. **Money is stored as integer piasters** (1 EGP = 100 piasters), never floats.
- **Gateway:** Stripe, in a **sandbox** (test mode only, no real money). Sandbox account name: "Advisely sandbox".
- **Currency:** `egp`. Stripe amounts are in the smallest unit, which is piasters, so they match our storage directly.

## Goal

Students can top up their wallet from our own payment page:

1. The student enters an amount in our existing UI.
2. Our backend creates a Stripe **PaymentIntent**.
3. Stripe's **Payment Element** shows the card fields inside our page, styled to match.
4. The student pays with a test card.
5. A Stripe **webhook** tells our backend the payment succeeded.
6. The backend credits the wallet through the existing `walletService`, adding a ledger entry. This happens exactly once per payment.

## Before writing code

1. Explore the repo and find:
   - The existing payment UI component(s) in the frontend.
   - The wallet/ledger/payment models and `walletService` (or equivalent) in the backend.
   - How auth works (the middleware that sets `req.user`), the Express entry file, the API base URL and the server port.
2. Reuse existing names and functions. Don't create a parallel wallet system. If there's no credit/top-up function in the wallet service, add one that follows the existing pattern: a Mongo transaction that updates the balance and appends a ledger entry.
3. Summarize what you found and your plan before making large changes.

## Environment variables

Backend `server/.env` (never commit; make sure `.env` is in `.gitignore`):
```
STRIPE_SECRET_KEY=sk_test_...        # Stripe Dashboard → sandbox → Developers → API keys
STRIPE_WEBHOOK_SECRET=whsec_...      # printed by `stripe listen` (see Testing)
CLIENT_URL=http://localhost:5173
```

Frontend `.env` (Vite exposes `VITE_*` vars to the browser, so only publishable values go here):
```
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

Add both to `.env.example` files with placeholder values.

## Backend implementation

Install: `npm i stripe`

### 1. Stripe client
Create one shared client (e.g. `server/config/stripe.js`) using `process.env.STRIPE_SECRET_KEY`.

### 2. `POST /api/stripe/create-intent` (authenticated)
- Input: `{ amountEgp }` (number, EGP).
- Convert to piasters with `Math.round(amountEgp * 100)`. Validate: an integer, minimum 1000 (EGP 10) and a sensible maximum (e.g. 5,000,000 = EGP 50,000).
- Create the PaymentIntent:
  ```js
  stripe.paymentIntents.create({
    amount,                       // piasters
    currency: 'egp',
    automatic_payment_methods: { enabled: true },
    metadata: { studentId: String(req.user._id), purpose: 'wallet_topup' },
  });
  ```
- Return `{ clientSecret: intent.client_secret }`.
- Optional: save a `pending` payment record with the PaymentIntent id so pending/failed attempts can be shown.

### 3. `POST /api/stripe/webhook` (NOT authenticated; verified by signature)
- **Must receive the raw body.** Mount this route with `express.raw({ type: 'application/json' })` **before** the global `app.use(express.json())`, otherwise signature verification fails.
- Verify: `stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)`. On failure, respond `400`.
- Handle:
  - `payment_intent.succeeded` where `metadata.purpose === 'wallet_topup'`: credit the wallet of `metadata.studentId` with `paymentIntent.amount` (piasters). Use `paymentIntent.id` as the external reference.
  - `payment_intent.payment_failed`: mark the pending payment record as failed, if one exists. Don't touch the wallet.
- **Idempotency is required.** Stripe can deliver the same event more than once. Put a **unique index** on the ledger entry's or payment record's external reference field (e.g. `externalRef` / `stripePaymentIntentId`). If the credit hits a duplicate-key error, treat it as already processed and return `200`.
- Always respond `200 { received: true }` quickly once the event is handled or ignored.

### 4. Never credit the wallet anywhere else
Don't credit on the client's return URL or on the client's word that the payment succeeded. **Only the verified webhook credits the wallet.**

## Frontend implementation

Install: `npm i @stripe/react-stripe-js @stripe/stripe-js`

1. Call `loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY)` **once, at module level** (not inside a component).
2. In the existing payment UI:
   - Keep the amount input, summary and button design.
   - When the student confirms the amount, call `POST /api/stripe/create-intent` and receive the `clientSecret`.
   - Render `<Elements stripe={stripePromise} options={{ clientSecret, appearance }}>` around a form containing `<PaymentElement />` where the old card inputs were. **Remove any custom card number/expiry/CVC inputs.** Raw card data must never pass through our code.
   - On submit:
     ```js
     const { error } = await stripe.confirmPayment({
       elements,
       confirmParams: { return_url: `${window.location.origin}/wallet?topup=done` },
     });
     if (error) showError(error.message);
     ```
   - Disable the Pay button while `!stripe || !elements` or while submitting.
3. **Styling:** match the site's design system (neo-brutalist: orange primary, black 2px borders, square corners, hard offset shadows) with the Appearance API. Read the real colors from the project's CSS/Tailwind config instead of hardcoding these:
   ```js
   const appearance = {
     theme: 'flat',
     variables: { colorPrimary: '<brand orange>', borderRadius: '0px', fontFamily: 'inherit' },
     rules: { '.Input': { border: '2px solid #000', boxShadow: '4px 4px 0 #000' } },
   };
   ```
4. **Return page (`/wallet`):** Stripe appends `payment_intent` and `redirect_status` to the URL. Show a status message ("Payment received, your balance will update shortly" / "Payment failed"). Then refetch the wallet balance, polling a few times for a couple of seconds, since the webhook may arrive slightly after the redirect.

## Testing

1. Install the Stripe CLI once (`winget install Stripe.StripeCli` on Windows, `brew install stripe/stripe-cli/stripe` on macOS), open a new terminal, then start the API with `npm run dev` in `server/`. It uses `STRIPE_SECRET_KEY` from `server/.env` (no `stripe login`), gets the webhook secret from the CLI, passes it to the API as `STRIPE_WEBHOOK_SECRET`, and runs `stripe listen --forward-to localhost:<PORT>/api/gateway/webhook` next to nodemon. Without the CLI it warns and starts the API alone (card payments then stay Pending).

   Running the API another way (`npm run dev:api`, `npm start`): run the listener yourself with the key in `STRIPE_API_KEY`, and put the secret from `stripe listen --print-secret` into `STRIPE_WEBHOOK_SECRET`:
   ```
   stripe listen --forward-to localhost:<PORT>/api/gateway/webhook
   ```
2. Test cards (any future expiry date, any CVC):
   - `4242 4242 4242 4242`: succeeds.
   - `4000 0000 0000 0002`: declined. The error should show in the UI and the wallet must not change.
   - `4000 0025 0000 3155`: requires 3D Secure. Complete the popup and the payment should succeed.
3. Check:
   - After a successful payment, the wallet balance increases by exactly the paid amount, and one ledger entry exists.
   - `stripe events resend <evt_id>` on the same success event does **not** create a second ledger entry.
   - A request to the webhook with a bad signature returns `400`.
   - Amounts below the minimum are rejected by `/create-intent`.
4. If the project has tests, add some for the webhook handler (mock `constructEvent`) and for the idempotent credit.

## Not in scope / don't do

- Don't use live keys (`sk_live_` / `pk_live_`).
- Don't log or expose the secret key or webhook secret.
- Don't change the wallet/ledger schema beyond adding the external reference field and its unique index, if missing.
- A Stripe-hosted payment link also exists in the sandbox (`https://buy.stripe.com/test_fZu00c4hKdIraXR1CugjC00`). It's **not** part of this integration; leave it unused.

## Optional follow-up (paying a specific bill)

To pay an existing financial record (e.g. extra-hours fees) instead of topping up, use the same flow. Create the PaymentIntent with the record's amount, **read from the database, never from the client**, and set `metadata: { purpose: 'financial_record', financialRecordId, studentId }`. Then mark that record paid in the webhook.

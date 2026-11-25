# Project Documentation

This file explains what each feature of the GUC scheduling and advising system does, how it is implemented, and how to use it from your own feature. It also lists the conventions every feature must follow.

It is a shared file: when you finish a feature, add a section for it (see [Adding your feature](#3-adding-your-feature-to-this-file)).

The rules for folder structure and layers (routes, controller, service, rules, model) are in [CLAUDE.MD](CLAUDE.MD) and are not repeated here.

## Contents

1. [Conventions](#1-conventions)
   - [User roles are lowercase](#11-user-roles-are-lowercase)
   - [Error responses](#12-error-responses)
2. [Features](#2-features)
   - [Authentication (login)](#21-authentication-login)
   - [Password reset by email code](#22-password-reset-by-email-code)
   - [My profile](#23-my-profile)
   - [Financial records](#24-financial-records)
   - [Card gateway (Stripe sandbox): wallet top-ups and extra-hours bills](#25-card-gateway-stripe-sandbox-wallet-top-ups-and-extra-hours-bills)
3. [Adding your feature to this file](#3-adding-your-feature-to-this-file)

---

## 1. Conventions

### 1.1 User roles are lowercase

There are exactly four roles. They are stored in the `role` field of a user and are always written in lowercase, in full:

| Role | Email must end with |
|---|---|
| `student` | `@student.guc.edu.eg` |
| `advisor` | `@guc.edu.eg` |
| `coordinator` | `@guc.edu.eg` |
| `administrator` | `@guc.edu.eg` |

Use these exact strings everywhere: in `requireRole(...)`, in database queries, in seed data, in tests and in API responses.

```js
// Correct
router.get('/students', auth, requireRole('advisor'), controller.listStudents);
router.post('/terms', auth, requireRole('administrator'), controller.createTerm);
router.get('/records', auth, requireRole('student', 'advisor', 'coordinator'), controller.list);

// Wrong: each of these returns 403 Forbidden for every user
requireRole('Advisor');   // capital letter
requireRole('Admin');     // shortened name
requireRole('ADMINISTRATOR');
```

Why it matters: `requireRole` compares the role with an exact, case-sensitive match. A role written any other way never matches, so the route rejects everyone, including the people who should have access.

If the interface needs to show "Advisor" or "Administrator", format the text in the frontend. Do not change the stored value.

### 1.2 Error responses

Every error from the API is JSON with a single key, `message`. The HTTP status says what kind of error it is.

```json
{ "message": "Invalid email or password" }
```

These errors can come from any endpoint. Each feature section lists the errors that are specific to it.

| Status | Message | When |
|---|---|---|
| 400 | `Invalid JSON body` | The body is not valid JSON |
| 400 | One or more validation messages, described below | A field is missing or has the wrong format |
| 400 | `Invalid <field>: <value>` | An id in the URL or the body is not a valid database id |
| 401 | `Not authenticated`, `Invalid token` or `Token expired` | A protected route was called without a valid access token. See [2.1](#21-authentication-login) |
| 403 | `Forbidden` | The user is logged in, but their role is not allowed |
| 404 | `Not Found` | The URL does not exist, or it does not accept that method |
| 409 | `Duplicate value for <field>` | A value that must be unique is already used |
| 413 | `Request body too large` | The body is larger than 100 kB |
| 500 | `Server Error` | Something unexpected failed on the server. The cause is logged on the server and never sent |

**Validation messages.** A validation message names the field in double quotes. When several things are wrong, they are all returned in one string, separated by commas:

```json
{ "message": "\"email\" is required, \"password\" is required" }
```

Every validated field can produce these messages:

| Message | When |
|---|---|
| `"body" is required` | No JSON body was sent, or the `Content-Type` is not `application/json` |
| `"body" must be of type object` | The body is JSON but not an object, for example an array |
| `"<field>" is required` | The field is missing |
| `"<field>" is not allowed to be empty` | The field is an empty string |
| `"<field>" must be a string` | The field has another type, for example a number |

One case to know: a request that declares `Content-Type: application/json` and has an empty body is read as `{}`. The answer then names the missing fields, for example `"email" is required`, and not `"body" is required`.

Because the wording comes from the validation library, the frontend should use the status code to decide what to do and show `message` to the user as text. It should not compare `message` with a fixed string for validation errors.

---

## 2. Features

### 2.1 Authentication (login)

**Owner:** Team 1 · **Code:** [server/src/modules/auth/](server/src/modules/auth/) · **Base URL:** `/api/auth`

#### What it does

A user logs in with their GUC email and password. There is no sign-up: accounts already exist in the database. Only active accounts can log in.

After login the user holds two tokens:

- an **access token**, which proves who they are on every request, and
- a **refresh token**, which is used only to get a new access token when the old one expires.

#### Using it in your feature

This is the part most teams need. To protect a route, add `auth`. To limit it to certain roles, add `requireRole` after it.

```js
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';

// Any logged-in user
router.get('/', auth, controller.list);

// Only advisors
router.get('/students', auth, requireRole('advisor'), controller.listStudents);

// Every route in this file
router.use(auth);
```

After `auth` runs, the logged-in user is available as `req.user`:

```js
req.user = {
  id: '66f1c0…',                  // the user's _id, as a string
  name: 'Ahmed Hassan',
  email: 'ahmed.hassan@guc.edu.eg',
  role: 'advisor',
};
```

`req.user` is loaded from the database on every request, so it is always current. If you need more fields (for example a student's major), call the users service with `req.user.id`. Do not import the User model into your module.

You do not handle authentication errors yourself. The middleware responds for you:

| Situation | Status | Body |
|---|---|---|
| No token, or the user is logged out or deactivated | 401 | `{ "message": "Not authenticated" }` |
| Token is malformed or was changed | 401 | `{ "message": "Invalid token" }` |
| Token is too old | 401 | `{ "message": "Token expired" }` |
| Logged in, but the role is not allowed | 403 | `{ "message": "Forbidden" }` |

> **If your branch used the temporary mock** (the `x-mock-user-id` header): it stops working once auth is merged. Send a real access token instead. Your routes do not need to change, because `auth`, `requireRole` and `req.user` keep the same names and shape.

#### Setup

The server needs two secret keys in `server/.env`, and refuses to start without them:

```
JWT_ACCESS_SECRET=<long random string>
JWT_REFRESH_SECRET=<a different long random string>
```

Generate each one yourself by running this command twice:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

- Every developer needs both variables. On your own machine you can use your own values; they do not have to match your teammates'.
- The two values must be different from each other.
- Never commit them. `.env` is ignored by git, and [server/.env.example](server/.env.example) lists the variable names.

What the secrets are for: the server uses them to sign every token it issues. A token with a valid signature can only have come from the server, and it cannot be edited without breaking the signature. Anyone who has a secret can create valid tokens for any user, which is why they stay private.

Optional variables:

| Variable | Effect |
|---|---|
| `CLIENT_ORIGIN` | Comma-separated list of frontend addresses allowed to call the API, for example `http://localhost:5173`. When not set, every address is allowed (development only). |
| `NODE_ENV=production` | The refresh cookie is then sent over HTTPS only. |

#### Endpoints

| Method and path | Needs | Purpose |
|---|---|---|
| `POST /api/auth/login` | Email and password in the body | Log in |
| `POST /api/auth/refresh` | The refresh cookie | Get a new access token |
| `POST /api/auth/logout` | The refresh cookie | Log out |
| `GET /api/auth/me` | An access token | Get the logged-in user |

**`POST /api/auth/login`**

```json
{ "email": "ahmed.hassan@guc.edu.eg", "password": "…" }
```

Success, 200:

```json
{
  "accessToken": "eyJhbGciOi…",
  "user": { "id": "66f1c0…", "name": "Ahmed Hassan", "email": "ahmed.hassan@guc.edu.eg", "role": "advisor" }
}
```

The response also sets the refresh token as a cookie. The refresh token is never in the body.

| Status | Message | When |
|---|---|---|
| 400 | Describes the problem, for example `"password" is required` | The body is missing or invalid, or the email is not a GUC email |
| 401 | `Invalid email or password` | The email does not exist or the password is wrong. The response is the same for both, so nobody can find out which emails exist. |
| 403 | `Account is deactivated` | The password is correct but the account is not active |

The email is not case-sensitive, and spaces around it are ignored.

The 400 messages for login are the general ones in [1.2](#12-error-responses) for `body`, `email` and `password`, plus these two:

| Message | When |
|---|---|
| `email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)` | The email does not end with one of the two GUC domains |
| `"password" must be at most 72 bytes long` | The password is longer than 72 bytes. See [Password rules](#password-rules) for why the limit is in bytes |

None of the four endpoints in this section is rate limited, so they never answer 429. Only the password-reset endpoints in [2.2](#22-password-reset-by-email-code) do.

**`POST /api/auth/refresh`**

No body. The browser sends the refresh cookie automatically. Success returns the same shape as login (a new `accessToken` and the `user`) and replaces the cookie with a new refresh token.

| Status | Message | When |
|---|---|---|
| 401 | `Not authenticated` | The cookie is missing |
| 401 | `Invalid token` | The cookie is malformed or was changed, the token was already used, or its session was ended |
| 401 | `Token expired` | The refresh token is older than 7 days |
| 403 | `Account is deactivated` | The account was deactivated |

For all four, send the user to the login page.

**`POST /api/auth/logout`**

No body. Always answers 204 with no content, ends the session and removes the cookie. It is safe to call more than once.

**`GET /api/auth/me`**

Send `Authorization: Bearer <accessToken>`. Returns `{ "user": { id, name, email, role } }`.

#### How the two tokens work

Both tokens are JWTs: signed pieces of text that contain a user id and an expiry time.

| | Access token | Refresh token |
|---|---|---|
| Purpose | Proves who you are on every request | Gets a new access token |
| Lifetime | 15 minutes | 7 days |
| Where the client keeps it | In the frontend's memory | In a cookie that JavaScript cannot read |
| How it is sent | `Authorization: Bearer <token>` header | Automatically by the browser, only to `/api/auth` |
| Stored on the server | No | Yes, as a hash, in the `refreshtokens` collection |
| How many times it can be used | Any number, until it expires | Once |

**Why two tokens.** The access token is sent with every request, so it is the one most likely to leak. Keeping its life short limits the damage. The refresh token lives much longer, so it is hidden from JavaScript and only ever sent to the auth endpoints.

**The normal flow**

1. **Login.** The server checks the email and password, creates a *session*, and returns an access token plus a refresh cookie.
2. **Requests.** The client sends the access token with each request. The server checks the signature, the expiry, that the session is still open, and that the account is still active.
3. **Refresh.** After about 15 minutes a request fails with 401. The client calls `POST /api/auth/refresh`, receives a new access token, and repeats the request. The user notices nothing.
4. **Logout.** The server ends the session. Both tokens stop working immediately.

A session stays alive as long as the user returns within 7 days, because every refresh issues a new 7-day refresh token.

**Sessions.** A session is one login on one device. Logging in on a phone and on a laptop creates two separate sessions, and logging out of one does not affect the other. Every access token carries the id of its session.

**Refresh tokens are single-use (rotation).** Each call to `/refresh` marks the old refresh token as used and issues a new one. If a used refresh token is ever sent again, the server treats it as stolen and ends that whole session: the refresh token and every access token of that session stop working, and the user has to log in again.

**The 60-second leeway.** A token is still accepted for up to 60 seconds after its expiry time. This covers small clock differences and requests that were already on their way. In practice an access token works for at most 16 minutes.

**What ends a session**

| Event | Result |
|---|---|
| Logout | That session's tokens are rejected from the next request on |
| A used refresh token is sent again | Same, for that session |
| The account is deactivated | Every request is rejected immediately, in every session |
| The password is reset (see [2.2](#22-password-reset-by-email-code)) | Every session of that account ends |
| The refresh token expires (7 days without use) | The user has to log in again |

**Example timeline**

| Time | What happens |
|---|---|
| 10:00 | Login. The access token expires at 10:15; the refresh token expires in 7 days. |
| 10:05 | Logout. The session is marked as ended in the database. |
| 10:06 | A request with the old access token is rejected with 401. |
| 10:20 | The user logs in again. This is a new session, unrelated to the old one. |
| 7 days later | MongoDB deletes the old session's rows automatically. |

#### What is stored in the database

Access tokens are never stored. Each refresh token has one row in the `refreshtokens` collection:

| Field | Meaning |
|---|---|
| `user` | The user the token belongs to |
| `family` | The session id. All tokens that came from the same login share it. |
| `tokenHash` | A SHA-256 hash of the token. The token itself is never stored, so a database leak does not expose usable tokens. |
| `expiresAt` | When the token expires. MongoDB deletes the row one hour after this. |
| `usedAt` | Set when the token is exchanged for a new one |
| `revokedAt` | Set when the session is ended |

Do not empty this collection on a running system: a token whose session cannot be found is rejected, so every user would be logged out.

#### Notes for the frontend

The frontend is not built yet. When it is:

- Keep the access token in memory (a variable or app state), not in `localStorage`.
- Send `credentials: 'include'` on calls to `/api/auth/*`, otherwise the browser does not send or save the refresh cookie:

  ```js
  await fetch('http://localhost:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, password }),
  });
  ```

- When the page loads there is no access token yet. Call `POST /api/auth/refresh`: it returns a new access token and the user if the person is still logged in, or 401 if not.
- When any request returns 401, call `/refresh` once, then repeat the request. If `/refresh` also fails, send the user to the login page.
- **Never run two `/refresh` calls at the same time.** The second one sends a refresh token that was just used, which ends the session and logs the user out. Make all waiting requests share a single refresh call.

#### Trying it in Postman

1. Send `POST http://localhost:5000/api/auth/login` with a JSON body containing `email` and `password`.
2. Copy `accessToken` from the response.
3. On other requests, open the **Authorization** tab, choose **Bearer Token**, and paste it.
4. When it expires, send `POST /api/auth/refresh` and copy the new token. Postman keeps and sends the cookie by itself.

You need an account that already exists in the `users` collection. When creating test accounts in a seed script, use `User.create(...)` or `.save()` so the password is hashed; `insertMany` and update queries skip the hashing.

#### Where the code is

| File | What it does |
|---|---|
| [auth.routes.js](server/src/modules/auth/auth.routes.js) | The four endpoints |
| [auth.validation.js](server/src/modules/auth/auth.validation.js) | Checks the login body, including the GUC email format |
| [auth.controller.js](server/src/modules/auth/auth.controller.js) | Reads the cookie, calls the service, sets or clears the cookie |
| [auth.service.js](server/src/modules/auth/auth.service.js) | Login, refresh, logout, and the check that runs on every protected request |
| [auth.rules.js](server/src/modules/auth/auth.rules.js) | The GUC email pattern and the status of a refresh token |
| [refreshToken.model.js](server/src/modules/auth/refreshToken.model.js) | The `refreshtokens` collection |
| [core/middleware/auth.js](server/src/core/middleware/auth.js) | The `auth` middleware: reads the token and sets `req.user` |
| [core/middleware/requireRole.js](server/src/core/middleware/requireRole.js) | The `requireRole` middleware |
| [core/utils/tokens.js](server/src/core/utils/tokens.js) | Creates and checks the JWTs |
| [config/auth.js](server/src/config/auth.js) | Token lifetimes, the leeway, cookie settings, the secrets |
| [users.service.js](server/src/modules/users/users.service.js) | Finds a user by id, or by email and password |

To change a lifetime or the leeway, edit the constants at the top of `config/auth.js`.

#### Tests

From `server/`:

```
npm test
```

The tests never use the shared `Timeplex` database. They create a separate database named `Timeplex_test` on the same cluster and delete it when they finish. If Atlas refuses your connection, run them against a local MongoDB instead:

```
TEST_MONGO_URI=mongodb://127.0.0.1:27017 npm test
```

The test files are in [server/tests/](server/tests/).

#### Known limitations

- Two `/refresh` calls at the same moment (for example from two browser tabs) end the session. See the frontend notes above.

### 2.2 Password reset by email code

**Owner:** Team 1 · **Code:** [server/src/modules/auth/](server/src/modules/auth/) and [server/src/shared/](server/src/shared/) · **Base URL:** `/api/auth/password-reset`

#### What it does

A user who forgot their password resets it without logging in. They enter their GUC email, receive a 6-digit code by email, enter the code, and then choose a new password. After that they log in normally with the new password.

Emails are sent through [Resend](https://resend.com) from `Advisely <no-reply@auth.advisely.site>`.

#### The three steps

Each step is one endpoint and matches one page of the frontend. None of them needs an access token.

| Step | Page | Call | On success |
|---|---|---|---|
| 1 | Enter your email | `POST /api/auth/password-reset/request` | Go to the code page |
| 2 | Enter the 6-digit code | `POST /api/auth/password-reset/verify` | Keep the `resetToken` from the response and go to the new-password page |
| 3 | Enter a new password | `POST /api/auth/password-reset/confirm` | Go to the login page |

#### Endpoints

**`POST /api/auth/password-reset/request`**

```json
{ "email": "ahmed.hassan@student.guc.edu.eg" }
```

| Status | Message | When |
|---|---|---|
| 200 | `If this email has an account, a verification code has been sent to it` | Every valid GUC email, whether or not it has an account |
| 400 | Describes the problem | The body is missing, or the email is not a GUC email |
| 429 | `A code was requested moments ago. Wait a minute before requesting another` | The same email asked for a code less than 60 seconds ago |
| 429 | `Too many codes requested for this email. Try again later` | More than 3 requests for one email in 15 minutes |
| 429 | `Too many password reset requests. Try again later` | More than 20 requests from one IP address in 15 minutes |
| 503 | `We could not send the email. Please try again later` | Resend refused or could not be reached, or the email settings are missing |

The answer is the same for an unknown email, a deactivated account and a real account, so the response does not show which emails are registered. Only an active account is actually sent a code. The frontend should always continue to the code page after a 200.

**`POST /api/auth/password-reset/verify`**

```json
{ "email": "ahmed.hassan@student.guc.edu.eg", "code": "482913" }
```

Send the code as a string. Success, 200:

```json
{ "resetToken": "9f2c…(64 characters)" }
```

| Status | Message | When |
|---|---|---|
| 400 | Describes the problem | The body is invalid, for example the code is not 6 digits |
| 400 | `Code expired or invalid` | The code is wrong, expired or already used, or no code was requested for this email |
| 429 | `Too many incorrect attempts. Request a new code` | The code was already tried 5 times. It can no longer be used, so the user has to go back to step 1 |
| 429 | `Too many attempts. Try again later` | More than 50 verifications from one IP address in 15 minutes |

**`POST /api/auth/password-reset/confirm`**

```json
{ "resetToken": "9f2c…", "newPassword": "New-Passw0rd!" }
```

Success, 200:

```json
{ "message": "Password updated. Log in with your new password" }
```

| Status | Message | When |
|---|---|---|
| 400 | Names each rule the password breaks, for example `"newPassword" must contain a digit` | The new password is too weak. The reset token is not used up, so the user can try again |
| 400 | `Reset token expired or invalid` | The token is wrong, older than 10 minutes or already used, or the account was deactivated |

This call does not log the user in. Send them to the login page.

#### Every error of the three endpoints

The tables above give the errors of the reset flow itself. This is the complete list, including validation and rate limiting. The general errors in [1.2](#12-error-responses) (`Invalid JSON body`, `Not Found`, `Server Error`) also apply.

Validation, status 400. The general messages in 1.2 apply to `body` and to every field. These are the extra ones:

| Endpoint | Field | Message |
|---|---|---|
| request, verify | `email` | `email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)` |
| verify | `code` | `code must be the 6-digit code from the email` |
| confirm | `resetToken` | `"resetToken" length must be less than or equal to 256 characters long` |
| confirm | `newPassword` | `"newPassword" length must be at least 8 characters long` |
| confirm | `newPassword` | `"newPassword" must be at most 72 bytes long` |
| confirm | `newPassword` | `"newPassword" must contain an uppercase letter` |
| confirm | `newPassword` | `"newPassword" must contain a lowercase letter` |
| confirm | `newPassword` | `"newPassword" must contain a digit` |
| confirm | `newPassword` | `"newPassword" must contain a special character` |

A weak password returns every rule it breaks in one message, separated by commas.

Rate limiting, status 429:

| Endpoint | Message | Limit | Clears after |
|---|---|---|---|
| request | `A code was requested moments ago. Wait a minute before requesting another` | 1 request per email | 60 seconds |
| request | `Too many codes requested for this email. Try again later` | 3 requests per email | Up to 15 minutes |
| request | `Too many password reset requests. Try again later` | 20 requests per IP address | Up to 15 minutes |
| verify | `Too many incorrect attempts. Request a new code` | 5 attempts per code | When a new code is requested |
| verify | `Too many attempts. Try again later` | 50 verifications per IP address | Up to 15 minutes |

The confirm endpoint is not rate limited.

**`Retry-After`.** Every 429 except `Too many incorrect attempts` has a `Retry-After` header: the number of whole seconds until the limit clears. The server exposes it through CORS, so the frontend can read it from another origin and show a countdown:

```js
const res = await fetch('http://localhost:5000/api/auth/password-reset/request', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email }),
});
if (res.status === 429) {
  const { message } = await res.json();
  const seconds = Number(res.headers.get('Retry-After')); // e.g. 42
  // show `message`, and enable the button again after `seconds`
}
```

`Too many incorrect attempts` has no `Retry-After`, because waiting does not help: the user has to request a new code.

Everything else:

| Endpoint | Status | Message |
|---|---|---|
| request | 503 | `We could not send the email. Please try again later` |
| verify | 400 | `Code expired or invalid` |
| confirm | 400 | `Reset token expired or invalid` |

#### Notes for the frontend

The frontend is not built yet. When it is:

- Keep the email from step 1, because step 2 sends it again together with the code.
- Keep `resetToken` in memory only (a variable or app state) and send it in step 3. It is valid for 10 minutes and works once.
- Disable the "Resend code" button for 60 seconds after each request. "Resend code" is the same call as step 1.
- On a 429, read the `Retry-After` header and show the user how many seconds to wait (see the example above).
- On `Too many incorrect attempts. Request a new code`, the old code can no longer be used: send the user back to request a new one.
- Show the `message` of an error response to the user as it is. Every error has the shape `{ "message": "…" }`.

#### Password rules

A new password must have:

- at least 8 characters
- at most 72 bytes. That is 72 English letters, digits or symbols; a letter of another alphabet, such as Arabic, takes 2 bytes
- at least one uppercase letter (`A-Z`)
- at least one lowercase letter (`a-z`)
- at least one digit
- at least one special character (anything that is not a letter, a digit or a space)

The maximum is in bytes because the hashing function (bcrypt) reads only the first 72 bytes of a password. A longer password would also be accepted with a different ending, so the server refuses one at login, at reset and when an account is stored.

The rules are in `PASSWORD_REQUIREMENTS` in [auth.rules.js](server/src/modules/auth/auth.rules.js). The frontend can show the same list, but the server always checks.

#### How it works

1. **Request.** The server looks up an active account with that email. If there is one, it creates a random 6-digit code, stores a hash of it with a 10-minute expiry, and emails the code. A new request replaces the previous code.
2. **Verify.** Every submitted code counts as an attempt, right or wrong. A correct code is deleted, so it works once, and the server returns a reset token that is valid for 10 minutes. A code that has used up its attempts is refused from then on and expires by itself.
3. **Confirm.** The reset token is deleted as it is used, so it also works once. The server saves the new password and ends every session of the account. Anyone who was logged in with the old password is logged out on every device. A login with the old password that is still in progress at that moment is refused: login checks the password a second time after it has stored the new session.

| Limit | Value | Where to change it |
|---|---|---|
| Code lifetime | 10 minutes | `OTP_TTL_MINUTES` in `.env` |
| Attempts per code | 5 | `OTP_MAX_ATTEMPTS` in `.env` |
| Wait before asking for another code | 60 seconds | `OTP_RESEND_COOLDOWN_SECONDS` in [config/auth.js](server/src/config/auth.js) |
| Reset token lifetime | 10 minutes | `RESET_TOKEN_TTL_SECONDS` in `config/auth.js` |
| Requests and verifications per 15 minutes | 3 per email, 20 and 50 per IP | The `RESET_*` constants in `config/auth.js` |

The per-IP limits are loose on purpose, because everyone on the campus network shares a few IP addresses. The limits that protect an account are the ones per email and per code.

#### Sending email from another feature

The email service is shared. Any module can send an email with it:

```js
import { sendEmail } from '../../shared/services/email.service.js';

await sendEmail({
  to: 'ahmed.hassan@student.guc.edu.eg',
  subject: 'Your schedule is ready',
  html: '<p>Your schedule for Winter 2026 is ready.</p>',
  text: 'Your schedule for Winter 2026 is ready.',
});
```

- It returns Resend's id for the email. If the email cannot be sent it throws a 503 error, which the central error handler turns into a response. Catch it if your feature should continue without the email.
- Escape any text a user typed before you put it in `html`.
- The free Resend plan allows **100 emails per day** for the whole team, and every email sent while testing counts. When the limit is reached, sending fails with 503 until the next day.
- To add a template, put a function that returns `{ subject, html, text }` in [server/src/shared/emails/](server/src/shared/emails/), like [otpEmail.js](server/src/shared/emails/otpEmail.js).

#### What is stored

The code and the reset token are never stored, only their hashes. MongoDB deletes both kinds of row by itself after they expire.

`otps` collection, one row per email:

| Field | Meaning |
|---|---|
| `email` | The email the code was sent to |
| `purpose` | What the code is for. Always `reset_password` for now |
| `codeHash` | A bcrypt hash of the 6-digit code |
| `attempts` | How many times a code was submitted for this row |
| `expiresAt` | When the code stops working |

`passwordresettokens` collection, one row per user:

| Field | Meaning |
|---|---|
| `user` | The user who may set a new password |
| `tokenHash` | A SHA-256 hash of the reset token |
| `expiresAt` | When the token stops working |

#### Setup

Run `npm install` in `server/` after pulling: this feature adds the `resend` and `express-rate-limit` packages.

Add these to `server/.env`:

```
RESEND_API_KEY=<the key from the Resend dashboard>
EMAIL_FROM="Advisely <no-reply@auth.advisely.site>"
OTP_TTL_MINUTES=10
OTP_MAX_ATTEMPTS=5
```

- To create the key: Resend dashboard, **API Keys**, **Create API key**, permission **Sending access**, domain **auth.advisely.site**. The key is shown only once.
- Never commit the key and never use it in the frontend.
- The server starts without `RESEND_API_KEY`. Everything else works, but a reset request for a real account answers 503.
- When the API runs behind a proxy such as Cloudflare or Render, also set `TRUST_PROXY=1`. Without it every user appears to come from the proxy's address, and the per-IP limits would block everyone together.

#### Trying it in Postman

1. Send `POST http://localhost:5000/api/auth/password-reset/request` with the email of an account that exists in the `users` collection.
2. Read the code from the email. The email goes to the account's GUC address, so you need access to that inbox.
3. Send `POST /api/auth/password-reset/verify` with the email and the code, and copy `resetToken` from the response.
4. Send `POST /api/auth/password-reset/confirm` with the `resetToken` and a `newPassword`.
5. Log in with the new password.

#### Where the code is

| File | What it does |
|---|---|
| [auth.routes.js](server/src/modules/auth/auth.routes.js) | The three endpoints and their rate limits |
| [auth.validation.js](server/src/modules/auth/auth.validation.js) | Checks the email, the code format and the password rules |
| [auth.controller.js](server/src/modules/auth/auth.controller.js) | Calls the service and sends the response |
| [auth.service.js](server/src/modules/auth/auth.service.js) | `requestPasswordReset`, `verifyPasswordResetCode`, `resetPassword` |
| [auth.rules.js](server/src/modules/auth/auth.rules.js) | The code format and the password rules |
| [otp.model.js](server/src/modules/auth/otp.model.js) | The `otps` collection |
| [passwordResetToken.model.js](server/src/modules/auth/passwordResetToken.model.js) | The `passwordresettokens` collection |
| [users.service.js](server/src/modules/users/users.service.js) | `findActiveUserByEmail` and `setPassword` |
| [shared/services/email.service.js](server/src/shared/services/email.service.js) | Sends email through Resend |
| [shared/emails/otpEmail.js](server/src/shared/emails/otpEmail.js) | The text and HTML of the code email |
| [core/middleware/rateLimit.js](server/src/core/middleware/rateLimit.js) | The `rateLimit` middleware, usable on any route |
| [config/auth.js](server/src/config/auth.js), [config/email.js](server/src/config/email.js) | The limits and the email settings |

#### Tests

`npm test` in `server/` runs them with the rest. They never send a real email: the network call to Resend is replaced by a fake. The test files are [passwordReset.api.test.js](server/tests/passwordReset.api.test.js) and [email.service.test.js](server/tests/email.service.test.js).

#### Known limitations

- The rate limits are counted in the server's memory. They start again from zero when the server restarts, and they would not be shared between several copies of the server.
- Step 1 hides whether an email has an account in its answer, but not perfectly: a request for a real account takes longer because an email is sent, and only a real account can produce the 503 or the `Too many incorrect attempts` answer.
- The new password is not compared with the old one, so a user can "reset" to the same password.
- No email is sent to confirm that the password was changed.
- A code is only sent to the account's GUC email. There is no other way to recover an account whose inbox cannot be opened.

### 2.3 My profile

**Owner:** Team 1 · **Code:** [server/src/modules/users/](server/src/modules/users/) · **Base URL:** `/api/users`

#### What it does

A logged-in user views their own profile. Every role sees their full name, GUC email and role. A student also sees their student ID, student type, major, current semester, academic standing, assigned advisor and schedule status.

A user can only ever see their own profile. The endpoint takes no id: it always answers for the owner of the access token.

#### Endpoint

**`GET /api/users/me/profile`**

Send `Authorization: Bearer <accessToken>`. Any role is allowed. There is no body and no query parameter.

Success, 200, for an advisor, a coordinator or an administrator:

```json
{
  "profile": {
    "fullName": "Mona Adel",
    "gucEmail": "mona.adel@guc.edu.eg",
    "role": "advisor"
  }
}
```

Success, 200, for a student:

```json
{
  "profile": {
    "fullName": "Omar Khaled",
    "gucEmail": "omar.khaled@student.guc.edu.eg",
    "role": "student",
    "studentId": "61-1234",
    "studentType": "advising",
    "major": "CSEN",
    "currentSemester": 5,
    "academicStanding": "good_standing",
    "assignedAdvisor": { "fullName": "Mona Adel", "gucEmail": "mona.adel@guc.edu.eg" },
    "scheduleStatus": "Ready for Student Review"
  }
}
```

| Field | Values |
|---|---|
| `role` | One of the four roles in [1.1](#11-user-roles-are-lowercase) |
| `studentType` | `normal` or `advising` |
| `academicStanding` | `good_standing` or `probation` |
| `assignedAdvisor` | The advisor's name and email, or `null`. Only an advising student has an advisor, so it is `null` for every normal student and for an advising student who has not been assigned one yet. The key is always there for a student |
| `scheduleStatus` | The same value the student list shows as `workflowStatus`. A normal student with no schedule gets `Schedule Not Assigned`; an advising student with no schedule gets `Not Started` |

The stored values are returned as they are. Format them for display in the frontend (for example `good_standing` as "Good standing").

| Status | Message | When |
|---|---|---|
| 401 | `Not authenticated`, `Invalid token` or `Token expired` | There is no valid access token. See [2.1](#21-authentication-login) |
| 404 | `User not found` | The account was removed between the token check and the lookup. Accounts are never deleted, so this should not happen |

#### Using it from another feature

```js
import { getProfile } from '../users/users.service.js';

const profile = await getProfile(req.user.id); // the object shown above, without the "profile" wrapper
```

Call it only with the id of the logged-in user. It is the profile a user sees of themselves, not a way to look other users up.

#### How it works

1. The `auth` middleware checks the access token and sets `req.user`.
2. The service loads that account from the `users` collection. `assignedAdvisor` is a reference to another account in the same collection, and its name and email are loaded with it.
3. For a student, the service asks the student list module for the schedule status. That module derives it from the student's schedule and requests each time; it is never stored on the user.
4. `buildProfile` in the rules file picks the fields for the role. Anything not listed above, such as the password hash, the account status or the advisor history, is left out.

#### What is stored

Nothing new. The profile is read from the existing `users` collection.

#### Where the code is

| File | What it does |
|---|---|
| [users.routes.js](server/src/modules/users/users.routes.js) | The endpoint, protected by `auth` |
| [users.controller.js](server/src/modules/users/users.controller.js) | `getMyProfile`: passes `req.user.id` to the service |
| [users.service.js](server/src/modules/users/users.service.js) | `getProfile`: loads the account and the schedule status |
| [users.rules.js](server/src/modules/users/users.rules.js) | `buildProfile`: which fields each role sees |
| [student_list/services/](server/src/modules/student_list/services/) | `loadWorkflowContext` and `calculateWorkflowStatus`, which derive the schedule status |

#### Tests

`npm test` in `server/` runs them with the rest. [users.rules.test.js](server/tests/users.rules.test.js) covers the fields each role sees, without a database. [profile.api.test.js](server/tests/profile.api.test.js) calls the endpoint for every role and checks the schedule status against the one the student list reports.

#### Known limitations

- The schedule status is only as complete as the data behind it. Until the schedule, swap and extra-hours collections exist, every student shows the starting status for their type.
- The profile is read-only. There is no endpoint to edit it.

### 2.4 Financial records

**Owner:** Team 1 · **Code:** [server/src/modules/payments/](server/src/modules/payments/) and [client/src/pages/financial/](client/src/pages/financial/) · **Base URL:** `/api/financial-records`

#### What it does

Coordinators and Administrators view, search, filter, inspect details, and export extra-hours financial records. It tracks students' extra-hours charges, itemized course subtotals, settlement decisions (Pay now or Next university installment), payment attempts or deferred charges, and status audit histories.

#### Endpoints

Accessible only by `coordinator` and `administrator` (`auth, requireRole('coordinator', 'administrator')`).

| Method and path | Purpose | Query / Params |
|---|---|---|
| `GET /api/financial-records` | List financial records with search & filtering (Reqs 98, 99, 100) | `page`, `limit`, `search`, `status`, `settlementOption`, `startDate`, `endDate` |
| `GET /api/financial-records/:id` | View full financial record details (Req 101) | `:id` (record ObjectId or unique reference) |
| `GET /api/financial-records/export` | Export filtered financial records as PDF (Req 127) | `search`, `status`, `settlementOption`, `startDate`, `endDate` |

#### How it works

1. **Filtering (Req 100):** Supports filtering by status (`awaiting_payment_choice`, `paid`, `deferred`, `refunded`, `deferred_cancelled`), settlement option (`pay_now`, `next_installment`), and date ranges (`startDate` / `endDate`).
2. **Search (Req 99):** Supports search by student ID, student full name/email, request ID, record reference (`FIN-...`), transaction reference (`PAY-...` or gateway ref), or deferred-charge reference (`DEF-...`).
3. **Record Details (Req 101):** Displays the student overview, itemized breakdown of approved courses (credit hours, price per hour, subtotal), total amount, settlement option, related payment attempt(s) or deferred charge info, and full chronological status audit log. In the UI, in-app back navigation preserves the active search and filter criteria.
4. **PDF Export (Req 127):** Uses the shared PDF utility (`renderTablesPdf` from `server/src/shared/services/pdf.service.js`) to generate and stream an A4 landscape/portrait PDF report containing the filtered records table and financial summary.

---

### 2.5 Card gateway (Stripe sandbox): wallet top-ups and extra-hours bills

**Owner:** Team 1 · **Code:** [server/src/modules/gateway/](server/src/modules/gateway/), [server/src/config/stripe.js](server/src/config/stripe.js), [client/src/components/gateway/](client/src/components/gateway/) and [client/src/lib/stripe.js](client/src/lib/stripe.js) · **Base URL:** `/api/gateway`

#### What it does

Card payments through **Stripe in test mode** (the "Advisely sandbox"; no real money moves). An advising student tops up their wallet (wallet page → **Top up** → amount), or pays an approved extra-hours bill by card (req 91). The card page slides in over the page with the interactive card form (`components/PaymentCard/`): the virtual card shows the brand, the holder's name and stars as the student types, and flips for the CVV. The card number, expiry and CVV boxes are **Stripe's own hosted fields** (`StripeCardForm`), so card data never reaches our code or server. Above the fields the student's **saved cards** are listed (saved on Stripe, see below): picking one shows it on the virtual card, and only the CVV is typed. Every attempt is a `Payment` with a `PAY-` reference (pending, paid, failed or cancelled) and a Stripe PaymentIntent behind it.

**Only Stripe's signed webhook pays a checkout.** The browser never says "paid": after Stripe takes the card, the page asks the API until the webhook has arrived, and only then shows the receipt.

#### Setup

| Where | Variable | Value |
|---|---|---|
| `server/.env` | `STRIPE_SECRET_KEY` | `sk_test_...` (Dashboard → Advisely sandbox → Developers → API keys). Live keys are refused. Without it, opening a checkout answers `503`. |
| `server/.env` | `STRIPE_WEBHOOK_SECRET` | `whsec_...`: printed by `stripe listen` locally, or the signing secret of the Dashboard webhook endpoint in a deployment |
| `client/.env` | `VITE_STRIPE_PUBLISHABLE_KEY` | `pk_test_...`. Without it the card page says card payments are not configured. |

Locally, forward Stripe's events to the API (install the [Stripe CLI](https://docs.stripe.com/stripe-cli) first), then restart the API with the printed secret:

```
stripe login
stripe listen --forward-to localhost:5000/api/gateway/webhook
```

In a deployment, add a webhook endpoint `https://<api>/api/gateway/webhook` in the Dashboard for `payment_intent.succeeded` and `payment_intent.payment_failed`.

**Test cards** (any future expiry, any CVC): `4242 4242 4242 4242` succeeds; `4000 0000 0000 0002` is declined; `4000 0025 0000 3155` asks for 3D Secure, then succeeds.

**Saved cards.** The first time a student opens the card page they get a Stripe customer with five Stripe test cards saved to it, in their name (any CVV works):

| Card | What happens |
|---|---|
| Visa •••• 4242 | Approved |
| Mastercard •••• 4444 | Approved |
| American Express •••• 8431 | Approved |
| Visa •••• 3184 | Asks for 3D Secure, then approved |
| Visa •••• 0341 | Declined |

Stripe only saves cards that pass its check, so unlike the earlier sandbox bank there is no expired or empty saved card (use the typed test cards for those cases).

#### Using it from another screen

```jsx
import { PaymentGateway } from '../../components/gateway/PaymentGateway.jsx';

<PaymentGateway
  open={open}
  purpose="wallet_top_up"   // or "extra_hours" with financialRecordId={bill.id}
  amount={25000}            // whole piasters (for a bill it is only shown: the server charges its total)
  onClose={() => setOpen(false)}
  onPaid={({ checkout, wallet }) => reload()}
/>
```

To pay something else by card: add the purpose to `CHECKOUT_PURPOSES` (and `AMOUNT_LIMITS` if the browser chooses the amount) in `gateway.rules.js`, handle it in `createCheckout` and `applySucceeded` in `gateway.service.js`, and add it to `PURPOSES` in `PaymentGateway.jsx`.

#### Endpoints

The checkout endpoints need `auth` and the `student` role. Top-ups only let advising students through (`403 Only advising students have a wallet`), and a student only ever reaches their own checkouts (`404 Checkout not found`).

| Method and path | Purpose | Body | Success |
|---|---|---|---|
| `GET /api/gateway/cards` | The cards saved to the student's Stripe customer. The first call creates the customer and saves the starter cards. | none | `200 { cards: [{ id, brand, last4, holderName, expMonth, expYear, expired }] }`. `id` is the Stripe payment method; never the number. |
| `POST /api/gateway/checkouts` | Open a checkout: a pending payment and its PaymentIntent | `{ purpose: "wallet_top_up", amount }` (piasters, 5000 to 2000000) or `{ purpose: "extra_hours", financialRecordId }` | `201 { checkout, clientSecret }` |
| `GET /api/gateway/checkouts/:reference` | Where it stands (the card page polls this) | none | `200 { checkout, wallet }`. `wallet` is `{ balance, currency, status, ledgerReference }` for a paid top-up, else `null`. |
| `POST /api/gateway/checkouts/:reference/cancel` | The student left without paying; the intent is cancelled on Stripe too | none | `200 { checkout }` |
| `POST /api/gateway/webhook` | **Stripe only.** No login; the `Stripe-Signature` header is checked against the raw body | Stripe event | `200 { received: true }`, or `400 Invalid Stripe signature` |

`checkout` is `{ reference, purpose, amount, currency, status, attemptNo, provider, sessionId, transactionRef, failureReason, paidAt, createdAt }`; `sessionId` and `transactionRef` are the PaymentIntent id.

Errors: `400` for an amount outside the limits or a malformed body, `400 This amount is too small for a card payment`, `409 A frozen wallet cannot be topped up`, `502` when Stripe refuses or cannot be reached (Stripe's own message stays in the server log), `503` when Stripe is not configured.

#### How it works

1. **Open.** `createCheckout` checks the amount (top-up) or loads the bill's total from the database (bill), saves a pending `Payment` (`method: gateway`, `gateway.provider: stripe`), creates a PaymentIntent in `egp` for the same piasters (Stripe idempotency key `checkout:<paymentId>`; metadata `paymentId`, `paymentReference`, `studentId`, `purpose`, `financialRecordId`) and stores its id in `gateway.sessionId`. A checkout the student left open is closed as cancelled, here and on Stripe.
2. **Pay.** The card form sits inside `<Elements>`; on Pay the page calls `stripe.confirmCardPayment(clientSecret, { payment_method: { card, billing_details: { name } } })` for a typed card, or `stripe.confirmCardPayment(clientSecret, { payment_method: <saved card id>, payment_method_options: { card: { cvc } } })` for a saved one (Stripe checks the CVV typed in its field). Every PaymentIntent is created for the student's Stripe customer, so only their own saved cards can pay it. 3D Secure opens in Stripe's own window over the page, so the student never leaves it. A decline shows Stripe's message, and the student can try another card on the same intent.
3. **Webhook `payment_intent.succeeded`.** The payment is found by the intent id (metadata is never trusted), and the intent's amount and currency must match it. In one transaction the payment becomes `paid` (`transactionRef` = intent id) and either the wallet is credited (`creditTopUp`: balance and a `wallet_top_up` ledger entry, idempotency key `pay:<paymentId>`) or the bill is settled (`settleBillByGateway`). If it can no longer be applied (the bill was paid from the wallet or deferred meanwhile, or the wallet is frozen), the money is **refunded on Stripe** and the attempt is closed as failed with "Refunded: …".
4. **Webhook `payment_intent.payment_failed`.** A pending payment becomes `failed` with Stripe's reason (for a bill, also in the request's history, req 95). The wallet is untouched. A later success on the same intent still pays it.
5. **Exactly once.** Stripe may send an event twice or out of order. A payment is only marked paid from a non-paid status, so a second delivery finds it paid and stops; the ledger's unique `idempotencyKey` and the unique `gateway.transactionRef` back that up.

Transactions need a replica set (Atlas is one); on a standalone local `mongod` the webhook's credit step fails.

#### What is stored

A Stripe checkout is a `Payment` with `gateway: { provider: 'stripe', sessionId: <PaymentIntent id>, transactionRef: <PaymentIntent id once paid> }`.

**gatewaycustomers** (`gatewayCustomer.model.js`): `student` (unique), `stripeCustomerId` (unique), `starterCardsIssued`. It links a student to the Stripe customer that holds their saved cards; the cards themselves live only on Stripe. The customer is created with an idempotency key (`customer:<studentId>`) and each starter card with `starter:<customerId>:<slot>`, so two requests racing never create a second customer or duplicate cards.

The earlier sandbox's `gatewaycards` collection is no longer used and can be dropped.

#### Where the code is

| File | Job |
|---|---|
| `server/src/config/stripe.js` | The one Stripe client (sandbox keys only) and the webhook signature check |
| `server/src/modules/gateway/gateway.rules.js` | Purposes, amount limits, the starter cards, `intentMatches`, failure and refund reasons, what a checkout and a saved card show |
| `server/src/modules/gateway/gatewayCustomer.model.js` | Student → Stripe customer (holds the saved cards) |
| `server/src/modules/gateway/gateway.service.js` | Open, read and cancel a checkout; verify and apply webhook events |
| `server/src/modules/gateway/gateway.routes.js` | Checkout routes, and `webhookRouter` (mounted in `app.js` with `express.raw` before `express.json`) |
| `server/src/modules/payments/payments.service.js` | `createGatewayPayment`, `attachGatewaySession`, `findGatewayPayment(BySession)`, `markGatewayPaymentPaid`, `closeGatewayPayment`, `prepareBillCheckout`, `settleBillByGateway` |
| `server/src/modules/wallet/wallet.service.js` | `assertCanTopUp`, `creditTopUp` |
| `client/src/lib/stripe.js` | `loadStripe` once, and the text style of Stripe's fields from our design tokens |
| `client/src/components/gateway/PaymentGateway.jsx` | The sliding card page: checkout, card form, `confirmCardPayment`, polling, receipt |
| `client/src/components/PaymentCard/StripeCardForm.jsx` | The card form with Stripe's hosted number, expiry and CVV fields driving the virtual card |
| `client/src/pages/wallet/TopUpDialog.jsx` | The amount step before the card page |

Tests: `server/tests/gateway.api.test.js` and `gateway.rules.test.js` use a fake Stripe client (`tests/helpers/stripeFake.js`), with webhooks signed by the real SDK. The card-payment cases in `payment-requests.api.test.js` and `payment-reversals.api.test.js` use it too.

#### Known limitations

- Stripe refuses charges worth less than about USD 0.50, so the smallest top-up is EGP 50.
- A Stripe-hosted payment link also exists in the sandbox. It is not used.

---

## 3. Adding your feature to this file

Add a section under [Features](#2-features) and a line for it in [Contents](#contents). Write it for a teammate who has never opened your code. Cover:

- **What it does**, in two or three sentences.
- **Using it from another feature:** which service functions other modules may call, with a short example.
- **Endpoints:** method, path, who is allowed (which roles), the request body, the success response, and each error status with its message.
- **How it works:** the rules and the order of steps, in plain words.
- **What is stored:** collections and what each field means.
- **Where the code is:** the files and the job of each one.
- **Setup:** any new variable in `.env` or new seed script.
- **Known limitations.**

If your feature introduces a rule that every team must follow, add it under [Conventions](#1-conventions).

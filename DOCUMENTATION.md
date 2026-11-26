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
   - [Card gateway (Stripe sandbox) and wallet top-up](#25-card-gateway-stripe-sandbox-and-wallet-top-up)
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

### 2.5 Card gateway (Stripe sandbox) and wallet top-up

**Owner:** Team 1 · **Code:** [server/src/modules/gateway/](server/src/modules/gateway/), [server/src/config/stripe.js](server/src/config/stripe.js), [client/src/components/gateway/](client/src/components/gateway/), [client/src/lib/stripe.js](client/src/lib/stripe.js) and [client/src/components/PaymentCard/](client/src/components/PaymentCard/) · **Base URL:** `/api/gateway`

#### What it does

Card payments run on **Stripe in test mode** (account "Advisely sandbox"). An advising student presses **Top up** on the wallet page (or pays an extra-hours bill by card), and pays on a card page that slides in over the page. Every attempt is a `Payment` (pending, paid, failed or cancelled, with a `PAY-` reference) backed by a real Stripe **PaymentIntent**, and Stripe charges the card. No real money moves: only Stripe test cards work.

**Only Stripe's signed webhook marks a payment paid.** The browser never tells the server "it worked". Stripe sends `payment_intent.succeeded` to `POST /api/gateway/webhook`; the server checks the signature, then marks the payment paid and credits the wallet (top-up) or settles the bill (extra hours), exactly once.

**The card page looks the same as before.** The student types the card into our own `PaymentCardForm` (with the animated card). On Pay, the **browser** sends the card straight to Stripe with the **publishable** key (`POST https://api.stripe.com/v1/payment_methods` → `pm_...`), then confirms the PaymentIntent with `stripe.confirmCardPayment`. 3D Secure opens in Stripe's own window. The card never reaches our server, and nothing about it is stored on the payment.

> **Sandbox only: card tokenization with the publishable key.** Stripe normally only accepts cards typed into its own iframe fields (Stripe Elements). To keep our card form and its animation, "publishable-key card tokenization" is enabled on the sandbox account (Dashboard > Settings > Integration). The digits therefore pass through our page's JavaScript (never our server). That differs from `STRIPE_INTEGRATION.md` ("raw card data must never pass through our code") and is acceptable **only for the sandbox**. Live keys are refused by both the server (`sk_test_` only) and the client (`pk_test_` only). A live integration must use Stripe's own fields (see `client/src/components/PaymentCard/README.md`).

#### Setup

`server/.env`:

```
STRIPE_SECRET_KEY=sk_test_...       # Dashboard > Advisely sandbox > Developers > API keys
STRIPE_WEBHOOK_SECRET=whsec_...     # printed by `stripe listen` (below)
```

`client/.env` (only publishable values: Vite sends every `VITE_*` value to the browser, so never put an `sk_` key here):

```
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

Without `STRIPE_SECRET_KEY` the server still starts, and the card endpoints answer `503 Card payments are not configured on this server`. Without the publishable key the card page shows "Card payments are not configured (VITE_STRIPE_PUBLISHABLE_KEY is missing)".

**Receiving webhooks locally (Stripe CLI).** Stripe cannot reach `localhost`, so the Stripe CLI forwards events. Install it (`scoop bucket add stripe https://github.com/stripe/scoop-stripe-cli.git`, then `scoop install stripe`; or the Windows zip from github.com/stripe/stripe-cli/releases). No `stripe login` is needed:

```bash
# Git Bash, from server/ (reads the key from .env without printing it)
export STRIPE_API_KEY=$(grep "^STRIPE_SECRET_KEY=" .env | cut -d= -f2- | tr -d '\r')
stripe listen --forward-to localhost:5000/api/gateway/webhook \
  --events payment_intent.succeeded,payment_intent.payment_failed
```

Its `whsec_...` is stable per computer and account (`stripe listen --print-secret` shows it): put it in `STRIPE_WEBHOOK_SECRET`. **Keep it running while testing payments.** Without it, Stripe charges the card but the payment is never applied (the page then shows "Payment received"; the payment is applied once the webhook gets through, and Stripe keeps retrying for days).

#### Using it from another screen

The card page is one component that takes a fixed amount:

```jsx
import { PaymentGateway } from '../../components/gateway/PaymentGateway.jsx';

<PaymentGateway
  open={open}
  purpose="wallet_top_up"   // or "extra_hours" with financialRecordId={bill.id}
  amount={25000}            // whole piasters (for a bill it is only shown: the server charges the bill's total)
  onClose={() => setOpen(false)}
  onPaid={({ checkout, wallet }) => reload()}
/>
```

To pay something else by card: add the purpose to `CHECKOUT_PURPOSES` (and to `AMOUNT_LIMITS` if the browser chooses the amount) in `gateway.rules.js`, handle it in `gateway.service.js` (`createCheckout` checks who may pay; `applySucceeded` does what a paid payment means, inside the transaction), and add its label to `PURPOSES` in `PaymentGateway.jsx`.

#### Endpoints

All but the webhook need `auth` and the `student` role. Top-ups only let advising students through (`403 Only advising students have a wallet` otherwise), and a student only ever reaches their own checkouts (`404 Checkout not found` for anyone else's).

| Method and path | Purpose | Body | Success |
|---|---|---|---|
| `GET /api/gateway/cards` | The Stripe test cards saved to the student's account. The first call issues them (below). | none | `200 { cards: [{ id, brand, number, last4, holderName, expMonth, expYear, expired }] }` |
| `POST /api/gateway/checkouts` | Open a checkout: a pending payment and its PaymentIntent | `{ purpose: "wallet_top_up", amount, retryOf? }` (`amount` in piasters, **5000 to 2000000**) or `{ purpose: "extra_hours", financialRecordId, retryOf? }`. `retryOf` is the `PAY-` reference of a failed or cancelled attempt. | `201 { checkout, clientSecret }`. The browser confirms the payment with `clientSecret`. |
| `GET /api/gateway/checkouts/:reference` | The checkout as it is now (the page polls it after Stripe accepts the card) | none | `200 { checkout, wallet }`. `wallet` is `{ balance, currency, status, ledgerReference }` for a paid top-up, else `null`. |
| `POST /api/gateway/checkouts/:reference/cancel` | The student left without paying; also cancels the PaymentIntent on Stripe | none | `200 { checkout }` |
| `POST /api/gateway/webhook` | **Stripe only.** No auth: the `Stripe-Signature` header is checked against the raw body. | Stripe's event | `200 { received: true }`; `400 Invalid Stripe signature` |

`checkout` is `{ reference, purpose, amount, currency, status, attemptNo, provider: "stripe", sessionId (the pi_... id), transactionRef (the same pi_... id once paid), failureReason, paidAt, createdAt }`.

Errors: `400` for an amount outside the limits or a malformed body, `400 This amount is too small for a card payment` (Stripe's minimum), `409 A frozen wallet cannot be topped up`, `409 This checkout is already paid|failed|cancelled`, `409 Only a failed or cancelled checkout can be retried`, `502` when Stripe cannot be reached (Stripe's own message only goes to the server log), `503` when Stripe is not configured.

#### How it works

1. **Open.** `POST /checkouts` checks the amount (top-up: EGP 50 to 20,000, because Stripe refuses charges worth less than about USD 0.50; bill: its own total from the database) and saves a pending `Payment` (`method: gateway`, `gateway.provider: stripe`). A checkout the student left open is closed as `cancelled` ("Checkout abandoned") and its intent is cancelled on Stripe. It then creates the PaymentIntent (`currency: egp`, since amounts are piasters; metadata with the payment's id and reference; idempotency key `checkout:<paymentId>`) and stores its id in `gateway.sessionId`.
2. **Pay (browser).** The card goes to Stripe (`pm_...`), then `confirmCardPayment(clientSecret)`. A card Stripe cannot read (e.g. a number that is not a Stripe test card) is shown as an error, and no attempt is made.
3. **Declined.** Stripe answers the page at once. The page shows "*Stripe's message*. Nothing was charged. Check with your bank or try another card." and opens a new checkout with `retryOf` (attempt 2). The decline's webhook (`payment_intent.payment_failed`) closes the attempt as `failed` with Stripe's message. If the retry is asked for before that webhook arrives, the server asks Stripe about the previous intent and closes it itself. For a bill, the failure is recorded on the request (req 95).
4. **Succeeded (webhook).** `payment_intent.succeeded` finds the payment **by the intent id** (never by metadata). Unknown intent or already paid: ignored. Amount or currency different from the payment: ignored and logged. Otherwise, in one MongoDB transaction, the payment becomes `paid` (from `pending`, `failed` or `cancelled`: a success after a decline or a closed page is real money) with `paidAt` and `gateway.transactionRef = pi_...`, and either the wallet is credited (`LedgerEntry` `source: wallet_top_up`, idempotency key `pay:<paymentId>`) or the bill is paid and its extra hours activated.
5. **Refused success.** If the money cannot be applied (the bill was paid from the wallet or deferred meanwhile, the wallet was frozen, or the student is gone), the server refunds the intent on Stripe (idempotency key `refund:<pi id>`) and closes the payment as `failed` with `Refunded: <reason>`. A refunded payment is never applied later.
6. **The page.** After Stripe accepts the card, the page polls `GET /checkouts/:reference` (every second, for up to 15 s). `paid` shows the receipt ("Gateway transaction" is the `pi_...` id); `failed` shows the refund reason; still pending shows "Payment received: Stripe accepted your card; your balance will update shortly."

**Exactly once.** Three things make the same event, delivered twice or in parallel, credit only once: the status-guarded update (only one delivery can move the payment to paid), the unique ledger key `pay:<paymentId>`, and the unique `gateway.transactionRef`. Any other failure (e.g. the database is down) answers `500`, so Stripe sends the event again.

**Saved (starter) cards.** The first time a student opens the card page, they get five of Stripe's public test cards in their own name (upper case). **Every student has the same numbers.** Any CVC works. Stripe decides each card's answer:

| Slot | Card | Number | Expiry when issued | What Stripe answers |
|---|---|---|---|---|
| 1 | Visa | `4242 4242 4242 4242` | 3 years ahead | Approved |
| 2 | Mastercard | `5555 5555 5555 4444` | the end of the current month | Approved until the month ends, then *Your card has expired.* |
| 3 | Visa | `4000 0000 0000 9995` | 2 years ahead | *Your card has insufficient funds.* |
| 4 | Mastercard | `2223 0031 2200 3222` | 8 months ago | *Your card has expired.* |
| 5 | Visa | `4000 0000 0000 0002` | 30 months ahead | *Your card was declined.* |

Other test cards that can be typed in: `4000 0025 0000 3155` (3D Secure: approve it in Stripe's window) and `4000 0000 0000 0069` (expired). Any card with an expiry in the past is declined as expired. A number that is not a Stripe test card is refused by Stripe.

#### What is stored

- **gatewaycards** (`gatewayCard.model.js`): `holder`, `slot`, `brand`, `number`, `holderName`, `expMonth`, `expYear`, with a unique index on `{ holder, slot }`. There is no CVV, balance or status (Stripe decides), and `number` is **not** unique (every student has the same test numbers).
- **payments:** `gateway.provider: "stripe"`, `gateway.sessionId` (the PaymentIntent id), `gateway.transactionRef` (the same id once paid). No other schema change.
- **ledgerentries:** a paid top-up's credit, `source: wallet_top_up`.

> **One-off migration (gateway cards).** A database used with the earlier home-made sandbox bank has random-number cards and a unique index `number_1`, which refuses the second student's Stripe cards. Run `npm run migrate:gateway-cards` in `server/` once per database. It drops `number_1` and deletes the old cards (each student gets the Stripe cards on their next visit to the card page), and touches no payments, wallets or ledger entries. Even without it, a student whose saved cards are not Stripe numbers has them replaced on their next visit.
>
> **Earlier migration (payment indexes).** A database created before top-ups existed still has `one_paid_per_financialRecord` and `one_pending_per_financialRecord`: run `npm run migrate:payment-indexes` once.

Transactions need a replica set (Atlas is one). On a standalone local `mongod` the webhook step fails; start it with `--replSet` for local work.

#### Where the code is

| File | Job |
|---|---|
| `server/src/config/stripe.js` | The Stripe client (`sk_test_` only, pinned API version), the webhook signature check, a hook for tests |
| `server/src/modules/gateway/gateway.rules.js` | Purposes, amount limits, the starter cards, card expiry, what Stripe is told about a checkout, the success checks, what a checkout and a saved card show |
| `server/src/modules/gateway/gatewayCard.model.js` | The saved Stripe test cards |
| `server/src/modules/gateway/gateway.service.js` | Saved cards; open, read and cancel a checkout; verify and apply Stripe's webhook events (pay, decline, refund). Calls the payments and wallet services for everything else. |
| `server/src/app.js` | Mounts the webhook with the raw body, before `express.json()` |
| `server/src/modules/payments/payments.service.js` | `createGatewayPayment`, `attachGatewaySession`, `findGatewayPayment`, `findGatewayPaymentBySession`, `markGatewayPaymentPaid`, `closeGatewayPayment`, `settleBillByGateway`, `recordBillPaymentFailure` |
| `server/src/modules/wallet/wallet.service.js` | `assertCanTopUp`, `creditTopUp` (balance and ledger entry together), `findPaymentLedgerReference` |
| `server/seed/migrateGatewayCards.js` | The gateway-cards migration |
| `client/src/lib/stripe.js` | Loads Stripe.js once; sends the typed card to Stripe with the publishable key |
| `client/src/components/gateway/PaymentGateway.jsx` | The sliding card page and the checkout flow (open, tokenize, confirm, poll) |
| `client/src/components/PaymentCard/` | The interactive card, its form and the saved-cards list (unchanged; see its `README.md`) |
| `client/src/pages/wallet/TopUpDialog.jsx` | The amount step before the card page |

Tests: `server/tests/gateway.api.test.js` and `server/tests/gateway.rules.test.js` (Stripe's API is a fake from `tests/helpers/stripeFake.js`; webhook bodies are signed with Stripe's real `generateTestHeaderString` and checked by the real verification), the card payments in `payment-requests.api.test.js` and `payment-reversals.api.test.js`, and `npm test` in `client/` (card rules and the card form).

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

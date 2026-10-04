# Project Documentation

This file explains what each feature of the GUC scheduling and advising system does, how it is implemented, and how to use it from your own feature. It also lists the conventions every feature must follow.

It is a shared file: when you finish a feature, add a section for it (see [Adding your feature](#3-adding-your-feature-to-this-file)).

The rules for folder structure and layers (routes, controller, service, rules, model) are in [CLAUDE.MD](CLAUDE.MD) and are not repeated here.

## Contents

1. [Conventions](#1-conventions)
   - [User roles are lowercase](#11-user-roles-are-lowercase)
2. [Features](#2-features)
   - [Authentication (login)](#21-authentication-login)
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

**`POST /api/auth/refresh`**

No body. The browser sends the refresh cookie automatically. Success returns the same shape as login (a new `accessToken` and the `user`) and replaces the cookie with a new refresh token.

| Status | When |
|---|---|
| 401 | The cookie is missing, invalid, expired, already used, or its session was ended |
| 403 | The account was deactivated |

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
- A request body larger than 100 kB returns 500 instead of 413. The cause is in the shared error handler, not in the auth module.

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

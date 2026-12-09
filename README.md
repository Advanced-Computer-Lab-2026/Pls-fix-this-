# Advisely

Advisely is a scheduling and academic advising system for the German University in Cairo (GUC). It is a MERN web app built by team **Pls-fix-this-** for the Advanced Computer Lab course .

Students see their weekly schedules, swap groups and pay for extra credit hours. Advisors build schedules for advising students and plan their graduation. Coordinators and administrators manage terms, courses, offerings, requests and reports.

## Table of contents

1. [Motivation](#motivation)
2. [Build status](#build-status)
3. [Code style](#code-style)
4. [Screenshots](#screenshots)
5. [Tech and frameworks used](#tech-and-frameworks-used)
6. [Features](#features)
7. [Code examples](#code-examples)
8. [Installation](#installation)
9. [API reference](#api-reference)
10. [Tests](#tests)
11. [How to use](#how-to-use)
12. [Contribute](#contribute)
13. [Credits](#credits)
14. [License](#license)

## Motivation

Every term, scheduling at the GUC involves a lot of manual work:

- Normal students follow a standard schedule for their major and semester, and often want to swap into another group.
- Advising students (students on probation, with failed courses, transfers and so on) need a schedule built just for them by an advisor.
- Requests such as extra credit hours, slot changes, mandatory course removals and exit exams usually go back and forth by email.

We built Advisely to put all of this in one place. Each person sees only what they need, every request has a clear status and history, and the university rules (allowed credit hours, prerequisites, bachelor eligibility and so on) are checked by the system instead of by hand.

## Build status

The project is working and covers the Sprint 1 and Sprint 2 requirements. These are the known issues and limits:

- **Financial records search (req 99):** searching with special characters such as `(` or `*` returns a server error, because the search text is used directly in a regular expression.
- **Financial reversal notification (req 120):** Coordinators are not notified when a financial reversal request is made. The notification function exists but nothing calls it yet.
- **Workflow status is not per term:** a student's workflow status (shown in the student list and the dashboard) is worked out from their latest data, not for a chosen term.
- **Card payments need Stripe:** card payments use Stripe in test mode. Payments are only confirmed through Stripe's webhook, so locally the Stripe CLI must be running (`npm run dev` in `server/` starts it).
- **Email limits:** emails (password reset codes, probation warnings, advisor added or removed) are sent with Resend. The free plan allows 100 emails a day, and emails only reach real inboxes.
- **Google Calendar sync:** while the Google app is in testing mode, only Gmail accounts added as testers can connect.
- **Deadlines block staff too:** after a term's advising deadline, advisors can no longer change drafts, process schedules or answer slot changes for that term.
- **Large client bundle:** the client build shows a warning that the main JavaScript file is larger than 500 kB.
- **Not deployed:** the app runs locally only.

## Code style

We follow one structure and a few naming rules across the whole project (see `CLAUDE.MD` and `docs/DEVELOPER_GUIDE.md`):

- **Feature modules:** every feature has its own folder in `server/src/modules/<feature>/`, and every file has one job:

  | File | Its one job |
  |---|---|
  | `<feature>.routes.js` | Maps a URL to a controller and adds `auth`, `requireRole` and `validate` |
  | `<feature>.validation.js` | Joi schemas for the input |
  | `<feature>.controller.js` | Reads the request, calls the service, sends the response |
  | `<feature>.service.js` | Loads data, applies the rules, saves, calls other modules' services |
  | `<feature>.rules.js` | Pure university rules (no database), easy to unit test |
  | `<feature>.model.js` | The Mongoose schema |

- **File names:** `<feature>.<layer>.js`, for example `extra-hours.service.js`.
- **Thin controllers:** no `if` statements, no database calls and no `try/catch`. Every controller is wrapped in `asyncHandler`.
- **Errors:** services throw (`NotFoundError`, `ForbiddenError`, `AppError(400, ...)`) and one central error handler builds every error response.
- **Modules talk through services:** a module never imports another module's model.
- **Derived values are computed, never stored:** workflow status, allowance, remaining capacity and eligibility.
- **Naming:** camelCase for variables, functions and JSON keys; PascalCase for React components and Mongoose models; UPPER_CASE for constants; lowercase roles (`student`, `advisor`, `coordinator`, `administrator`).
- **Modules:** ES modules (`import` / `export`) on both the server and the client.
- **Client:** one folder per area in `client/src/pages/`, shared UI pieces in `client/src/components/ui/`, and colours and spacing as CSS variables in `client/src/styles/tokens.css`.

## Screenshots

**Login**

![Login page](docs/screenshots/01-login.png)

**A normal student's weekly schedule (with Google Calendar sync and PDF download)**

![Student weekly schedule](docs/screenshots/02-student-schedule.png)

**The advisor's list of advising students**

![Advising students list](docs/screenshots/03-advising-students.png)

**Building an advising student's draft schedule (the student's preferences are shown first)**

![Draft schedule](docs/screenshots/04-draft-schedule.png)

**The coordinator's pending-work dashboard**

![Pending work dashboard](docs/screenshots/05-pending-work.png)

**Extra-hours requests (coordinator)**

![Extra-hours requests](docs/screenshots/06-extra-hours-requests.png)

**Submitted graduation plans**

![Graduation plans](docs/screenshots/07-graduation-plans.png)

**Financial records (administrator)**

![Financial records](docs/screenshots/08-financial-records.png)

**Course offerings (administrator)**

![Course offerings](docs/screenshots/09-course-offerings.png)

**An advising student's transcript**

![Transcript](docs/screenshots/10-transcript.png)

## Tech and frameworks used

We used the **MERN** stack:

- **MongoDB Atlas** with **Mongoose 9**: the database and the schemas.
- **Express 5**: the REST API.
- **React 19** with **React Router 7**: the user interface.
- **Node.js** (ES modules): the server runtime.

Other libraries and services:

| Tool | What we use it for |
|---|---|
| Vite 8 | Runs and builds the React client |
| Joi | Validates every request body, query and URL parameter |
| JSON Web Tokens (`jsonwebtoken`) and `bcryptjs` | Login with access and refresh tokens; hashed passwords |
| Stripe (test mode) | Card payments for extra hours and wallet top-ups |
| Resend | Emails: password reset codes, probation warnings, advisor added or removed |
| Google Calendar API (OAuth) | Syncs a student's processed schedule to their Google Calendar |
| PDFKit | Schedule, transcript, receipt and report PDFs |
| csv-parse | Imports courses from a CSV file |
| express-rate-limit, cookie-parser, cors, morgan | Rate limits, cookies, cross-origin access and request logs |
| Node test runner (`node:test`) and Supertest | Server unit and API tests |
| Vitest and Testing Library | Client tests |
| Postman | Manual API testing (collections in `server/tests/postman/`) |
| LangChain.js (`langchain`, `@langchain/openrouter`) and OpenRouter | The students' help assistant: the agent that calls the read-only tools, and the chat model |
| Chroma (`chromadb`) and transformers.js (`@huggingface/transformers`) | The assistant's knowledge base: vector search, with a local multilingual embedding model |

## Features

The app has four roles: **student** (normal or advising), **advisor**, **coordinator** and **administrator**. Each role only sees its own menu.

### Accounts and notifications (everyone)

- Log in with the GUC email and password, and log out.
- Reset a forgotten password with a one-time code sent by email.
- View your profile. Advising students also see their assigned advisor's name and email there.
- In-app notifications with read and unread state, for example when a swap is completed, a schedule is ready for review or processed, or a request is decided.

### Normal students

- View the weekly schedule with course code, name, type, time and room, and download or print it as a PDF.
- View registered courses with their credit hours and the total, and open a course to see its lecture, tutorial and lab.
- Whole-schedule group swaps: view the groups with the same courses, ask to swap into one or more groups, complete another student's open request, and view or withdraw your own requests.
- Sync the processed schedule to Google Calendar.

### Advising students

- View academic history (completed courses with grades, current courses, remaining courses) and the transcript for each academic year, including makeup attempts, and download it as a PDF.
- Submit or update scheduling preferences (preferred days and times, days off, notes) before the advising deadline.
- Review the schedule the advisor prepared, and ask to change one lecture, tutorial or lab slot with a note. Requests can be viewed and withdrawn.
- Finances: view the wallet balance and history, top up the wallet by card, view approved extra-hours requests with the cost, pay now (wallet or card) or add the amount to the next installment, retry a failed card payment, and download receipts and deferred-payment confirmations.
- View the status and history of extra-hours and exit-exam requests made for you, and view your accepted graduation plan.

### The help assistant (every student)

- A chat button on every student page. Ask how to do something on Advisely ("How do I pay?") or about your own schedule, courses, deadlines, swaps, grades, requests and payments, in English, Arabic or Franco-Arabic. Answers come with buttons to the pages they mention.
- It only reads: it never pays, swaps or submits anything, and it only sees the signed-in student's own data. How it is built: `docs/CHATBOT_IMPLEMENTATION.md`.
- Receive a warning email after two semesters in a row on probation.

### Advisors

- A list of advising students with search and filters (advisor, major, advising reason, schedule status, pending request type).
- A summary per student: advising reasons, allowed credit hours (reduced on probation), schedule status and bachelor-project eligibility.
- Mandatory courses (failed and unattended), the courses the student is eligible for in a term, and removal requests for mandatory courses.
- Build a draft schedule: create it, add the mandatory courses, add or remove other courses, see selected, allowed, extra and remaining credit hours, pick lecture, tutorial and lab slots with remaining seats, and save and continue later.
- See every validation issue (missing slots, time clashes, full slots, missing mandatory courses, prerequisites), then mark the schedule ready for the student, process it, or reopen it with a reason.
- Add the bachelor project in Winter or Spring for an eligible student. With it the student may take at most 2 core courses and 2 humanities, as extra hours (checked across all of the term's requests).
- Request extra credit hours (and withdraw the request), and request an exit exam for a student with exactly one remaining failed course.
- Create, update, delete and submit graduation plans that place every remaining course in the next terms.
- Answer slot-change requests after comparing the current slot with the alternatives (seats and clashes).
- Reminders before the advising deadline for schedules that are still open.

### Coordinators

- A list of all students with search and filters (type, workflow status, blocking step, major, semester, standing, advisor, account status).
- Add or remove advisors (the advisor gets an email) and assign or reassign advisors to advising students.
- Standard schedule templates for normal students (lecture groups and tutorial groups), and assigning students to them.
- Approve or reject slot-change, mandatory-removal, extra-hours and exit-exam requests and graduation plans, with a note. Each list has search and filters.
- A pending-work dashboard with every student's workflow status, blocking step and waiting requests, grouped by student type, request type and advisor.
- Schedule activity history (processing and reopening) with filters, search and export.
- Financial records: search, filter, export, refund a paid charge to the wallet, or cancel a deferred charge.

### Administrators

- Activate or deactivate any account.
- Academic terms with registration, advising and swap deadlines.
- The course catalogue: create, view, update and delete courses, and import many courses from a CSV file.
- Course offerings for a term with their lecture, tutorial and lab slots: create, update, delete, publish and unpublish, and copy the offerings of a previous term into a new one.
- When creating an offering, the app blocks a course that is already offered to the same groups in that term, only allows the majors the course is given to, and warns when a group is outside the course's recommended semester.
- Manage groups: add a tutorial group (or a new lecture group) to every core course of a semester at once, or remove one from all of them, so a group is always the same students in every course.
- Activity history and financial records, like the coordinator.

## Code examples

**1. Validating input in one shared middleware** (`server/src/core/middleware/validate.js`)

```js
export const validate = (schema, source = 'body') => (req, res, next) => {
  const input = req[source] ?? {};
  const { value, error } = schema.validate(input, { abortEarly: false, stripUnknown: true });
  if (error) return next(new AppError(400, error.details.map((d) => d.message).join(', ')));
  if (source === 'query') Object.assign(req.query, value);
  else req[source] = value;
  next();
};
```

**2. Sending every controller error to one error handler** (`server/src/core/utils/asyncHandler.js`)

```js
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
```

**3. A route with its protection and validation** (`server/src/modules/advisingSchedules/advisingSchedules.routes.js`)

```js
router.post(
  '/students/:studentId/draft-schedule',
  advisingStaff,
  validate(studentIdParamSchema, 'params'),
  validate(openDraftScheduleSchema),
  openDraftSchedule
);
```

**4. A pure university rule: the allowed credit hours** (`server/src/modules/advising/advising.rules.js`)

```js
// Hours the student may take this term: the standard hours, reduced on probation
export function calcAllowance(semester, academicStanding) {
  const standard = calcStandardAllowance(semester);
  if (standard == null) return null;
  return academicStanding === PROBATION ? Math.ceil(standard * PROBATION_FACTOR) : standard;
}
```

**5. When an advising-deadline reminder is due** (`server/src/modules/deadline-reminders/deadline-reminders.rules.js`)

```js
export function reminderDue(deadline, now, sentDays = []) {
  const left = daysLeft(deadline, now);
  if (left <= 0) return null;
  const windows = REMINDER_DAYS.filter((days) => left <= days); // 3 days, then 1 day
  if (!windows.length) return null;
  const due = Math.min(...windows);
  return sentDays.includes(due) ? null : due;
}
```

**6. Why an exit exam cannot be requested** (`server/src/modules/exit-exams/exit-exams.rules.js`, shortened)

```js
export function exitExamBlockers({ remainingFailed, hasPending, approvedCodes = [] }) {
  const blockers = [];
  if (hasPending) blockers.push({ rule: 'pendingRequest', title: 'A request is already waiting for the Coordinator' });
  if (remainingFailed.length === 0) {
    blockers.push({ rule: 'noFailedCourse', title: 'The student has no remaining failed course' });
  } else if (remainingFailed.length > 1) {
    blockers.push({ rule: 'oneFailedCourse', title: `The student has ${remainingFailed.length} remaining failed courses` });
  }
  return blockers;
}
```

## Installation

### What you need

- [Node.js](https://nodejs.org) 20 or newer, and npm
- A MongoDB database (we used a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster)
- Optional, for the related features: a [Stripe](https://stripe.com) test account and the Stripe CLI, a [Resend](https://resend.com) API key, and Google Cloud OAuth credentials for the Calendar API

### Steps

1. Clone the repository:

   ```bash
   git clone https://github.com/Advanced-Computer-Lab-2026/Pls-fix-this-.git
   cd Pls-fix-this-
   ```

2. Install the packages of the server and the client:

   ```bash
   cd server
   npm install
   cd ../client
   npm install
   ```

3. Create the environment files from the examples and fill them in:

   - `server/.env` from `server/.env.example`. You need at least `MONGO_URI`, `PORT`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. The Resend, Stripe and Google values are needed only for emails, card payments and calendar sync, and the OpenRouter ones only for the help assistant.
   - `client/.env` from `client/.env.example` (the Stripe publishable test key).

4. Fill the database with the evaluation data (this deletes everything in the database first, and takes about 25 to 30 minutes):

   ```bash
   cd server
   node seed/wipe.js --yes
   npm run seed:all
   ```

   Every seeded account uses the password `Password1234!`. Check that the output ends with `All seeds finished.` The last step adds fresh accounts (student IDs `64-70xx`) in every state of the pending-work dashboard.

   The data lives in the database, not in the repository: pulling new code does not change it, and you only seed again to reset it or to fill a new, empty database.

5. Start the server (in `server/`). `npm run dev` also starts the Stripe CLI for card payments, and Chroma for the help assistant's knowledge base:

   ```bash
   npm run dev
   ```

6. Start the client (in `client/`), then open http://localhost:5173:

   ```bash
   npm run dev
   ```

7. Optional, for the help assistant's knowledge base: while `npm run dev` runs, build the index once in another terminal in `server/` (and again after editing `server/src/modules/chatbot/knowledge/kb/`). Without it the assistant still answers, only without the knowledge base. Details: `docs/CHATBOT_IMPLEMENTATION.md`.

   ```bash
   npm run chatbot:index
   ```

## API reference

Every route starts with `/api`. Except for logging in and resetting a password, every route needs the access token in the header `Authorization: Bearer <token>`. Errors always come back as `{ "message": "..." }` with the right status code (400, 401, 403, 404 or 409).

| Method | Route | Who | What it does |
|---|---|---|---|
| POST | `/api/auth/login` | Everyone | Logs in with `{ email, password }`; returns an access token and sets the refresh cookie |
| POST | `/api/auth/logout` | Everyone | Logs out and clears the refresh cookie |
| GET | `/api/auth/me` | Everyone | The logged-in user |
| GET | `/api/students` | Coordinator, administrator | Students with search, filters and pages |
| POST | `/api/students/:studentId/draft-schedule` | Advisor, coordinator | Creates an advising student's draft schedule for a term |
| GET | `/api/eligible-courses/:studentId?termId=` | Advisor, coordinator | The courses an advising student may take in a term |
| PATCH | `/api/schedules/:id/process` | Advisor, coordinator | Processes a schedule that is ready |
| PATCH | `/api/schedules/:id/reopen` | Advisor, coordinator | Reopens a processed schedule with `{ reason }` |
| POST | `/api/swap-requests` | Normal student | Asks to swap into one or more groups |
| POST | `/api/swap-requests/:id/complete` | Normal student | Completes another student's open swap request |
| POST | `/api/extra-hours-requests` | Advisor | Requests extra credit hours for a student |
| PATCH | `/api/extra-hours-requests/:id/decision` | Coordinator | Approves or rejects with `{ decision, note }` |
| POST | `/api/financial-records/:id/pay-with-wallet` | Advising student | Pays an approved bill from the wallet |
| POST | `/api/gateway/checkouts` | Advising student | Opens a Stripe card checkout (bill or wallet top-up) |
| GET | `/api/financial-records` | Coordinator, administrator | Financial records with search and filters |
| GET | `/api/dashboard` | Coordinator | The pending-work dashboard |
| GET | `/api/activity-history` | Coordinator, administrator | Schedule processing and reopening history |

**Example: logging in**

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "advisor@guc.edu.eg", "password": "Password1234!" }
```

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "...", "fullName": "Test Advisor", "role": "advisor" }
}
```

More routes, request bodies and errors are documented in `DOCUMENTATION.md` and `docs/API_COURSES_OFFERINGS_PUBLISHING_SCHEDULES.md`.

## Tests

### Automated tests (server)

The server has more than 70 test files in `server/tests/`, written with the Node test runner and Supertest. Rule tests check the pure university rules without a database. API tests call the real routes against a test database. To run them all:

```bash
cd server
npm test
```

Some of the test files:

| Test file | What it checks |
|---|---|
| `login.api.test.js` | Login with right and wrong passwords, deactivated accounts |
| `extra-hours.rules.test.js` | Extra-hours limits (34 hours, 3 hours when not graduating, none on probation) |
| `exit-exams.rules.test.js` | An exit exam only for exactly one remaining failed course |
| `deadline-reminders.rules.test.js` | Reminders 3 days and 1 day before the advising deadline, each sent once |
| `probation-warnings.rules.test.js` | The warning after two semesters in a row on probation |
| `swaps.complete.rules.test.js` | Who may complete a swap request |
| `graduation_plans.rules.test.js` | Placing courses in plan terms, hour limits and the bachelor project |
| `financial-records.api.test.js` | Listing, searching and filtering financial records |

An example test (`server/tests/exit-exams.rules.test.js`):

```js
describe('exitExamRefusal (req 108)', () => {
  it('allows exactly one remaining failed course, and only that course', () => {
    assert.equal(exitExamRefusal(failed('CSEN 401'), 'CSEN 401'), null);
  });

  it('refuses no failed course, several, or a different course', () => {
    assert.equal(exitExamRefusal([], 'CSEN 401'), 'The student has no remaining failed course');
  });
});
```

### Client tests

```bash
cd client
npm test
```

### Postman

Postman collections for the course, offering, slot and schedule routes are in `server/tests/postman/`. Import them into Postman, log in with a seeded account, and run them.

## How to use

1. Seed the database and start the server and client (see [Installation](#installation)).
2. Log in with one of the seeded accounts (password `Password1234!`):

   | Account | Role |
   |---|---|
   | `admin@guc.edu.eg` | Administrator |
   | `coordinator@guc.edu.eg` | Coordinator |
   | `advisor@guc.edu.eg` | Advisor (Test Advisor) |
   | `david.hanna@student.guc.edu.eg` | Normal student |
   | `lilian.eskaros@student.guc.edu.eg` | Advising student |

3. Use the menu at the top. Each role only sees its own pages.
4. A full step-by-step test list for every requirement is printed at the end of `npm run seed:all`, and kept in `server/seed/evaluation-checklist.js`.

## Contribute

We welcome help. To contribute:

1. Fork the repository and create a branch from `main` (for example `feature/short-name` or `fix/short-name`).
2. Follow the [code style](#code-style): one folder per feature, one job per file, thin controllers, and rules kept pure.
3. Add or update tests for your change, and run `npm test` in `server/` and `client/`.
4. Open a pull request that says what you changed and why, and link the requirement number if there is one.

Things that still need work (see [Build status](#build-status)):

- Escape the search text in the financial records search.
- Send the coordinator notification for financial reversal requests.
- Work out the workflow status per term.
- Split the client bundle into smaller files.
- Deploy the app.

## Credits

- [MongoDB](https://www.mongodb.com/docs/), [Mongoose](https://mongoosejs.com/docs/), [Express](https://expressjs.com/), [React](https://react.dev/) and [Vite](https://vite.dev/) documentation
- [Joi](https://joi.dev/api/) documentation for validation
- [Stripe](https://docs.stripe.com/) documentation for test-mode payments and webhooks
- [Resend](https://resend.com/docs) documentation for sending emails
- [Google Calendar API](https://developers.google.com/calendar/api) documentation for OAuth and calendar sync
- [PDFKit](https://pdfkit.org/) documentation for the PDFs
- The [Node.js test runner](https://nodejs.org/api/test.html) and [Supertest](https://github.com/ladjs/supertest) documentation
- The README guide by [Great Learning](https://www.mygreatlearning.com/blog/readme-file/)
- The Advanced Computer Lab course staff, for the requirements and the evaluation data

## License

This project is licensed under the **Apache License 2.0**, as required because the project uses Stripe. You may use, change and share the code as long as you keep the license and copyright notices. The full text is in [LICENSE](LICENSE).

The libraries we use keep their own licenses (most of them are MIT).

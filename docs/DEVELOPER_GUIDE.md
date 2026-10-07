# Developer Guide

Shared reference for everyone on the team. It explains the conventions we follow and how each feature is implemented.

**Keep it up to date:** when you finish a feature, add a section under [Features](#4-features) using the [template](#5-template-for-a-new-feature). When the team agrees on a new convention, add it to [Conventions](#3-conventions).

Read this together with the **ACL Backend Structure Guide** (PDF). This document doesn't repeat it; it records how we applied it and the decisions we made on top of it.

---

## Contents

1. [Getting started](#1-getting-started)
2. [How a request flows](#2-how-a-request-flows)
3. [Conventions](#3-conventions)
4. [Features](#4-features)
   - [Courses: create a course](#41-courses-create-a-course)
5. [Template for a new feature](#5-template-for-a-new-feature)
6. [Open decisions](#6-open-decisions)

---

## 1. Getting started

```bash
cd server
npm install
npm run dev
```

You should see `MongoDB connected` and `API listening on http://localhost:5000`.

**`server/.env`** (never commit it):

```
PORT=5000
MONGO_URI=<your Atlas connection string>
```

**Common startup problems**

| Message | Fix |
|---|---|
| `IP ... isn't whitelisted` / `app crashed` | Atlas → Security → **Network Access** → **Add Current IP Address**. Your IP changes between networks. |
| `bad auth` / `Authentication failed` | Wrong user or password in `MONGO_URI`. |
| `MONGO_URI is not set` | Run `npm run dev` from inside `server/`. |
| `Cannot find package 'joi'` | `npm install` in `server/`. |
| `EADDRINUSE :5000` | Another server is already running; close it. |

---

## 2. How a request flows

```
index.js (the guide's server.js)  connect to MongoDB, start listening
  → src/app.js                    express.json(), mounts routes under /api, error handler
  → src/routes.js                 one line per module: router.use('/courses', courseRoutes)
  → <feature>.routes.js           maps URL + method to a controller, attaches middleware
  → middleware                    auth → requireRole → validate(schema)
  → <feature>.controller.js       reads req, calls the service, sends res
  → <feature>.service.js          loads data, applies rules, saves, throws errors
       → <feature>.rules.js       pure university rules
       → <feature>.model.js       Mongoose schema
  (any thrown error → error handler in app.js → { message })
```

### Folder layout

```
server/
├── index.js                     entry point
├── .env                         PORT, MONGO_URI (not committed)
├── seed/                        evaluation data script (to do)
└── src/
    ├── app.js
    ├── routes.js
    ├── config/db.js
    ├── core/
    │   ├── errors/AppError.js       error class with an HTTP status
    │   └── middleware/validate.js   runs a Joi schema on req.body
    └── modules/
        └── courses/
            ├── courses.routes.js
            ├── courses.validation.js
            ├── courses.controller.js
            ├── courses.service.js
            ├── courses.rules.js
            └── courses.model.js
```

---

## 3. Conventions

### 3.1 Files and naming

- **One folder per feature** in `src/modules/`, named in the plural: `courses`, `offerings`, `terms`.
- **File names:** `<feature>.<layer>.js`, for example `courses.service.js`.
- **Create only the layers you need.** A feature with no university rules doesn't need a `rules.js`.
- **Start every file with a comment** saying its one job, e.g. `// Service: all business logic; the only file that uses the model`.
- **Register the module** in `src/routes.js` with one line: `router.use('/courses', courseRoutes)`.

### 3.2 What each file may and may not do

Taken from the structure guide (page 2) and checked for every file we write.

| File | Does | Never |
|---|---|---|
| routes | URL + method → controller, attaches middleware | Contains logic |
| validation | Joi schema: types, required fields, formats, allowed values. May **tidy input** (trim, uppercase, fix spacing in codes) | Touches the database |
| controller | Reads `req`, calls **one** service function, sends `res` | Has business rules, DB calls, or `try/catch` |
| service | Loads data, calls rules, checks references, saves, throws errors | Reads `req` or writes `res` |
| rules | Pure functions: same input → same output | Imports anything, uses `await`, touches the DB |
| model | Fields, types, enums, indexes | Calculates anything (no virtuals, no hooks for logic) |

**Rule of thumb:** if it needs `await`, it goes in the service. If it's a pure university rule or calculation, it goes in rules.

### 3.3 Errors

- **Services throw, they don't respond:** `throw new AppError(409, 'Course CSEN 102 already exists')`.
- `AppError(status, message)` lives in `core/errors/AppError.js`. The error handler in `app.js` turns it into `res.status(status).json({ message })`.
- **Status codes we use:**

  | Code | When |
  |---|---|
  | `201` | Created |
  | `400` | Invalid input, or a university rule was broken |
  | `404` | Item or route not found |
  | `409` | Duplicate (e.g. a course code already exists) |

- **Rules don't throw.** Rules can't import `AppError`, so a check function **returns a list of problems** (an empty list means valid). The service throws if the list isn't empty. This also lets us reuse the same function for row-level errors in CSV import.
- **No `try/catch` or `asyncHandler` in controllers.** We're on Express 5, which forwards errors from `async` handlers to the error handler automatically.

### 3.4 Validation

- Attach `validate(schema)` in the routes file, **only on routes that have a body**.
- `validate` uses `abortEarly: false` (report every error at once) and `stripUnknown: true` (drop fields not in the schema). The controller receives the cleaned `req.body`.
- **Fields the server calculates are never accepted as input.** They aren't in the Joi schema, so `stripUnknown` drops them (e.g. `creditHours`).
- Tidy formats in validation with `.custom(...)` so the service always gets clean data (e.g. `DMET603` → `DMET 603`).

### 3.5 Shared constants

- Lists of allowed values are **defined once** in the module's `rules.js` and imported by `model.js` and `validation.js`. Importing a constant isn't logic, so this respects the page 2 table.
- **Values must match across all collections:**

  | Constant | Values | Used by |
  |---|---|---|
  | `SEASONS` | `Winter`, `Spring`, `Summer` | Course `offeringSeasons`, AcademicTerm `season`, graduation plans |
  | `MAJORS` | `CSEN`, `DMET` | Course `recommendedFor.major`, User `major` |
  | `COURSE_TYPES` | `core`, `elective`, `huma` | Course `courseType` |

- **Semesters and seasons:** odd semesters (1, 3, 5, 7, 9) run in **Winter**, even ones in **Spring**.

### 3.6 Data

- **Store references as ObjectIds** (`ref: 'Course'`), never as free text. When returning, `populate` only the fields the client needs: `.populate('prerequisites', 'code name')`.
- **Calculated values:** the formula lives in `rules.js`. If the value is also stored as a field, the **service** always sets it on every write (create, update, import); clients never send it. Don't use a Mongoose `pre('save')` hook for this: hooks are logic in the model, and `updateOne` / `findByIdAndUpdate` skip them.
- **Snapshots are fine:** collections that record history (transcripts, financial records) copy values like `creditHours` at that moment.
- **Modules talk only through services:** another module calls `courses.service`, never imports `Course` from `courses.model.js`.
- **Course codes** are stored as `DEPT NUMBER` with one space: `CSEN 102`, `HUMA 1001`, `CHEMp 102` (a lowercase `p`/`t` marks practical/theory variants).

### 3.7 Responses

- **camelCase** keys everywhere.
- **Wrap in a noun:** `{ course }` for one item, `{ courses }` for a list.
- **Errors** always look like `{ "message": "..." }`.

### 3.8 Order of checks in a service

Run the cheapest checks first and stop at the first failure:

1. **Rules** (pure, no DB) → `400`
2. **Duplicates** (e.g. code already exists) → `409`
3. **References exist** (e.g. prerequisites) → `400`
4. **Save** → `201`

Validation (shape of input) has already run before the controller.

---

## 4. Features

### 4.1 Courses: create a course

| | |
|---|---|
| **Requirement** | Administrator creates a course in the catalogue: code, name, credit hours, course type (core / elective / huma), faculty/major, recommended semester, offering season and prerequisites. Electives use the same catalogue. Source: MET and DMET Curriculum sheet. |
| **Endpoint** | `POST /api/courses` |
| **Access** | Administrator *(auth not wired yet, see [Open decisions](#6-open-decisions))* |
| **Module** | `server/src/modules/courses/` |
| **Status** | Implemented. `creditHours` is calculated and stored by the service. |

#### 4.1.1 Request body

| Field | Type | Required | Notes |
|---|---|---|---|
| `code` | string | ✔ | Any case and spacing is accepted and stored as `DEPT NUMBER`: `csen103` → `CSEN 103`. A 5th letter is the variant and stays lowercase: `chemp 102` → `CHEMp 102`. |
| `name` | string | ✔ | 2–100 characters |
| `lectureHours` | integer 0–12 | | Default `0` |
| `tutorialHours` | integer 0–12 | | Default `0` |
| `labHours` | integer 0–12 | | Default `0` |
| `courseType` | `core` / `elective` / `huma` | ✔ | |
| `faculty` | string | ✔ | Stored uppercase, e.g. `MET` |
| `recommendedFor` | array of `{ major, semester }` | ✔ | At least one entry; each major only once. `semester` (1–10) is optional for electives and language courses, required for core. |
| `offeringSeasons` | array of `Winter` / `Spring` / `Summer` | ✔ | At least one, no repeats |
| `prerequisites` | array of course codes | | Default `[]`. Each must already exist. |

`creditHours` is **not** an input. If sent, it's dropped.

**Example** (DMET 502, from the curriculum sheet):

```json
{
  "code": "DMET 502",
  "name": "Computer Graphics",
  "lectureHours": 2, "tutorialHours": 2, "labHours": 2,
  "courseType": "core",
  "faculty": "MET",
  "recommendedFor": [{ "major": "DMET", "semester": 5 }, { "major": "CSEN", "semester": 7 }],
  "offeringSeasons": ["Winter"],
  "prerequisites": ["CSEN 202", "CSEN 301"]
}
```

#### 4.1.2 Response: `201 Created`

```json
{
  "course": {
    "_id": "...",
    "code": "DMET 502",
    "name": "Computer Graphics",
    "lectureHours": 2, "tutorialHours": 2, "labHours": 2,
    "creditHours": 6,
    "courseType": "core",
    "faculty": "MET",
    "recommendedFor": [{ "major": "DMET", "semester": 5 }, { "major": "CSEN", "semester": 7 }],
    "offeringSeasons": ["Winter"],
    "prerequisites": [
      { "_id": "...", "code": "CSEN 202", "name": "Introduction to Computer Programming" },
      { "_id": "...", "code": "CSEN 301", "name": "Data Structures and Algorithms" }
    ],
    "createdAt": "...", "updatedAt": "...", "__v": 0
  }
}
```

#### 4.1.3 Errors

| Status | Message | Cause |
|---|---|---|
| `400` | `"code" must look like "CSEN 102"` (and other Joi messages) | Validation: wrong shape, type or value |
| `400` | `A course needs at least one lecture, tutorial or lab hour` | Rule: all hours are 0 |
| `400` | `A course cannot be its own prerequisite` | Rule |
| `400` | `Prerequisites contain duplicates` | Rule (`CSEN 102` and `CSEN102` count as the same) |
| `400` | `Core course needs a recommended semester for CSEN` | Rule |
| `400` | `Semester 2 for CSEN runs in Spring, but the course is not offered in Spring` | Rule: season doesn't match semester |
| `409` | `Course CSEN 102 already exists` | Duplicate code |
| `400` | `Unknown prerequisite(s): CSEN 999` | A prerequisite isn't in the catalogue |

#### 4.1.4 How it's implemented

| File | What it does for this feature |
|---|---|
| `courses.routes.js` | `router.post('/', validate(createCourseSchema), controller.createCourse)`. `auth, requireRole('Admin')` are commented out until `core/middleware/auth.js` exists. |
| `courses.validation.js` | `createCourseSchema`: required fields, ranges, enums, unique majors and seasons. Puts course codes in the standard form (`csen103` → `CSEN 103`, `chemp 102` → `CHEMp 102`) for both `code` and `prerequisites`. |
| `courses.controller.js` | `createCourse`: calls `service.createCourse(req.body)` and sends `201 { course }`. |
| `courses.service.js` | `createCourse`: (1) `checkNewCourse` → 400; (2) code already exists → 409; (3) finds prerequisites by code, `findMissingCodes` → 400; (4) saves with `creditHours: calcCreditHours(data)` and prerequisites as ObjectIds; (5) populates prerequisites with `code name`. |
| `courses.rules.js` | `COURSE_TYPES`, `MAJORS`, `SEASONS`; `calcCreditHours`; `seasonForSemester`; `findMissingCodes`; `checkNewCourse` (returns a list of problems). |
| `courses.model.js` | `Course` schema. `code` has a unique index. `recommendedFor` is a sub-schema `{ major, semester }` with no `_id`. `prerequisites` are refs to `Course`. Timestamps on. |

#### 4.1.5 Design decisions

- **Credit hours are calculated, then stored.** `creditHours = lectureHours + tutorialHours + labHours` (the sheet's "Total Hours"), via `calcCreditHours` in rules. It's stored on the course so other modules can read and query it, but clients never send it; the service always sets it. This also fixes sheet errors such as DMET 502 showing a total of 0.
- **`recommendedFor: [{ major, semester }]` instead of a single major and semester.** The sheet has courses taken by both majors (CSEN 102), and courses in a different semester per major (DMET 502: DMET semester 5, CSEN semester 7). A single `major` / `recommendedSemester` pair can't represent either.
- **Electives and language courses have no fixed semester.** `semester` is optional, but required when `courseType` is `core`.
- **Season must match semester.** A core course recommended in an even semester must be offered in Spring, an odd one in Winter.
- **Prerequisites must already exist.** Create courses (and seed data) in semester order. A new course can't create a prerequisite loop, because nothing can reference it yet.
- **`xxxx` electives on the sheet are placeholders, not courses.** Real electives are created with their real code and `courseType: 'elective'`.
- **The Bachelor Project is not a course,** so there's no exception for courses with 0 contact hours.

#### 4.1.6 Testing (Postman)

`POST http://localhost:5000/api/courses`, Body → raw → **JSON**. Create in order, since later courses need earlier ones as prerequisites:

| Test | Course | Checks |
|---|---|---|
| T1 | CSEN 102 | Basic create; `creditHours: 6`; `prerequisites: []` |
| T2 | CSEN 202 (prereq CSEN 102) | Prerequisites populated with `code` and `name` |
| T3 | CSEN 301 (prereq `CSEN202`, faculty `met`) | Code tidied; faculty uppercased |
| T4 | DMET 502 | Different semester per major |
| T5 | `CHEMp102`, lab hours only | Variant letter kept; missing hours default to 0 |
| T6 | CSEN 909 elective, extra field `hacker` | No semester allowed for electives; unknown fields dropped |

Error tests: use an unused code such as `CSEN 103` so you don't hit the duplicate check by accident. Cover every row of the [errors table](#413-errors), plus an empty body `{}` (lists every missing field), broken JSON (`400`) and `GET /api/courses` (`404` until view-catalogue is built).

**In the database:** prerequisites are ObjectIds, `creditHours` is present, and no document exists for any failed request.

#### 4.1.7 Follow-ups for related requirements

- **Update course:** needs an update schema and a **prerequisite loop check** in rules (A → B → A becomes possible once courses can be edited). Must recalculate `creditHours` when any hours change.
- **Delete course:** block it if another course lists it as a prerequisite, or if it has offerings (ask `offerings.service`). Consider `isActive: false` instead of deleting (see Open decisions).
- **View catalogue / course details:** `GET /` and `GET /:id`, with `404` when the course isn't found.
- **CSV import:** the file has Lecture / Tutorial / Lab columns, and the total is calculated. Reuse `createCourseSchema` and `checkNewCourse` per row for row-level errors. Prerequisites may be rows in the same file, so check against the database **plus** the file (`findMissingCodes` accepts any list). Validate every row before saving anything (all or nothing). Existing codes are updated, not duplicated.

---

## 5. Template for a new feature

Copy this under section 4 and fill it in.

```markdown
### 4.X <Module>: <feature name>

| | |
|---|---|
| **Requirement** | <who, what, from the requirements sheet> |
| **Endpoint** | `<METHOD> /api/<path>` |
| **Access** | <role(s)> |
| **Module** | `server/src/modules/<module>/` |
| **Status** | <implemented / in progress / pending items> |

#### Request
<table of fields: name, type, required, notes>

#### Response
<status code + example JSON>

#### Errors
<table: status, message, cause>

#### How it's implemented
<table: file → what it does for this feature>

#### Design decisions
<bullets: why, not just what>

#### Testing
<Postman tests and what each one checks>

#### Follow-ups
<related requirements and what they'll need>
```

---

## 6. Open decisions

Items the team still needs to agree on. Move each one into Conventions or a feature section once decided.

| Topic | Question | Current state |
|---|---|---|
| Course schema: major / semester | The team schema lists separate `major` and `recommendedSemester` fields. The code uses `recommendedFor: [{ major, semester }]` because the sheet needs it (see 4.1.5). | Code uses `recommendedFor`; team schema needs updating |
| Course schema: `faculty` | The team schema has no `faculty`; the requirement says "faculty/major". Keep or remove? | Required in the code |
| Course schema: `isActive` | In the team schema, likely for soft-deleting courses. | Not in the code yet |
| Auth | `core/middleware/auth.js` (`auth`, `requireRole`) doesn't exist yet. | Course routes are unprotected |
| CSV format | How the CSV writes several majors and semesters in one column, e.g. `CSEN:7;DMET:5`. | Not decided |

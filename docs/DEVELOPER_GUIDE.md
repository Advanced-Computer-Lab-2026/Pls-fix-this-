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
   - [Course offerings: create an offering and its slots](#42-course-offerings-create-an-offering-and-its-slots)
   - [Course offerings: view a term's offerings and one offering's details](#43-course-offerings-view-a-terms-offerings-and-one-offerings-details)
   - [Course offerings: delete an offering or one of its slots](#44-course-offerings-delete-an-offering-or-one-of-its-slots)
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
server.js                         connect to MongoDB, start listening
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
├── server.js                    entry point
├── .env                         see .env.example (not committed)
├── seed/                        scripts that fill the database (e.g. createInstructors.js)
└── src/
    ├── app.js
    ├── routes.js
    ├── config/
    ├── core/
    │   ├── errors/AppError.js       AppError, NotFoundError, ForbiddenError, ConflictError
    │   ├── middleware/              auth, requireRole, validate, rateLimit, errorHandler
    │   └── utils/                   asyncHandler, schemaHelpers, tokens, time (slot time maths)
    └── modules/
        ├── courses/
        │   ├── courses.routes.js
        │   ├── courses.validation.js
        │   ├── courses.controller.js
        │   ├── courses.service.js
        │   ├── courses.rules.js
        │   └── courses.model.js
        └── courseOfferings/
            ├── courseOfferings.routes.js
            ├── courseOfferings.validation.js
            ├── courseOfferings.controller.js
            ├── courseOfferings.service.js
            ├── courseOfferings.rules.js
            ├── courseOfferings.model.js     CourseOffering
            ├── slots.model.js               Slot (lecture / tutorial / lab)
            ├── offeringInstructors.model.js link table offering ↔ instructor
            └── instructors.model.js         Instructor (seeded)
```

---

## 3. Conventions

### 3.1 Files and naming

- **One folder per feature** in `src/modules/`, named in the plural: `courses`, `offerings`, `terms`.
- **File names:** `<feature>.<layer>.js`, for example `courses.service.js`.
- **A module with several collections** gets one model file per collection, named after it: `slots.model.js`, `offeringInstructors.model.js`. Only that module's service uses them.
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
| rules | Pure functions: same input → same output. May import **pure** helpers only (`core/utils`, other modules' rules) | Imports a model or service, uses `await`, touches the DB |
| model | Fields, types, enums, indexes | Calculates anything (no virtuals, no hooks for logic) |

**Rule of thumb:** if it needs `await`, it goes in the service. If it's a pure university rule or calculation, it goes in rules.

### 3.3 Errors

- **Services throw, they don't respond:** `throw new AppError(409, 'Course CSEN 102 already exists')`.
- `AppError(status, message)` and the shortcuts `NotFoundError`, `ForbiddenError`, `ConflictError` live in `core/errors/AppError.js`. The error handler in `app.js` turns them into `res.status(status).json({ message })`.
- **Status codes we use:**

  | Code | When |
  |---|---|
  | `201` | Created |
  | `400` | Invalid input, or a university rule was broken |
  | `401` | Not logged in, or the token is invalid/expired (`auth`) |
  | `403` | Logged in, but the wrong role (`requireRole`) |
  | `404` | Item or route not found |
  | `409` | Duplicate or clash (e.g. a course code already exists, a room is double-booked) |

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
  | `SEASONS` (courses) | `Winter`, `Spring`, `Summer` | Course `offeringSeasons`, graduation plans |
  | `SEASONS` (academicTerms) | `Winter`, `Spring`, `Summer Round 1`, `Summer Round 2` | AcademicTerm `season`. Both summer rounds count as `Summer` when compared with a course (`toCourseSeason` in `courseOfferings.rules.js`). |
  | `MAJORS` | `CSEN`, `DMET` | Course `recommendedFor.major`, offering `eligibleGroups.major`, User `major` |
  | `SLOT_TYPES` | `Lecture`, `Tutorial`, `Lab` | Slot `type` |
  | `DAYS` | `Sat`, `Sun`, `Mon`, `Tue`, `Wed`, `Thu` | Slot `day` |
  | Time | `"HH:MM"` 24-hour, e.g. `"08:30"` (`TIME_PATTERN` in `core/utils/time.js`) | Slot `startTime`, `endTime` |
  | `COURSE_TYPES` | `core`, `elective`, `huma` | Course `courseType` |

- **Semesters and seasons:** odd semesters (1, 3, 5, 7, 9) run in **Winter**, even ones in **Spring**.

### 3.6 Data

- **Store references as ObjectIds** (`ref: 'Course'`), never as free text. When returning, `populate` only the fields the client needs: `.populate('prerequisites', 'code name')`.
- **Calculated values:** the formula lives in `rules.js`. If the value is also stored as a field, the **service** always sets it on every write (create, update, import); clients never send it. Don't use a Mongoose `pre('save')` hook for this: hooks are logic in the model, and `updateOne` / `findByIdAndUpdate` skip them.
- **Snapshots are fine:** collections that record history (transcripts, financial records) copy values like `creditHours` at that moment.
- **Modules talk only through services:** another module calls `courses.service`, never imports `Course` from `courses.model.js`. Functions meant for other modules go at the bottom of the service under `// --- Used by other modules ---` (e.g. `getCourseByCode`, `getTermById`).
- **Writes to several collections happen in one transaction** (`mongoose.connection.transaction`), so either all of them are saved or none (e.g. an offering, its instructor links and its slots).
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
| **Access** | Administrator (`auth, requireRole('administrator')`) |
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
| `offeringSeasons` | array of `Winter` / `Spring` / `Summer` | ✔ | At least one, no repeats. **Winter or Spring, not both** (only `huma` courses may have both); Summer (retakes) can be added to either, e.g. `["Winter", "Summer"]` |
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
| `courses.routes.js` | `router.post('/', auth, requireRole('administrator'), validate(createCourseSchema), controller.createCourse)` |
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
- **Odd or even, never both (confirmed by the TA).** A course is offered in Winter (odd semesters) **or** Spring (even semesters); `["Winter", "Spring"]` → `400`. Summer is for retakes and can be added to either (`["Winter", "Summer"]` is fine). So a course's recommended semesters must all be odd or all even: DMET 502 (DMET 5, CSEN 7) is fine, a course at CSEN 4 + DMET 5 is `400`. The one exception is humanities (`courseType: "huma"`): those are given every term, so `["Winter", "Spring"]` is allowed for them and their semesters may mix odd and even. This is in `checkNewCourse`, so create, update and CSV import all apply it.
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

### 4.2 Course offerings: create an offering and its slots

| | |
|---|---|
| **Requirement** | Req 22 (depends on reqs 16 and 18). Administrator creates a course offering and its lecture, tutorial and lab slots. An offering is a catalogue course delivered in one academic term, with its instructor(s), eligible major/semester groups, publication status and all its groups. Every group records its type, group number, day, start and end times, room, maximum capacity, assigned-student count and system-calculated remaining capacity. |
| **Endpoint** | `POST /api/course-offerings` |
| **Access** | Administrator (`auth, requireRole('administrator')`) |
| **Module** | `server/src/modules/courseOfferings/` |
| **Status** | Implemented. Instructors come from `seed/createInstructors.js`. |

#### 4.2.1 Tables

| Collection | Fields | Unique |
|---|---|---|
| **CourseOffering** | `course` → Course, `term` → AcademicTerm, `eligibleGroups: [{ major, semester }]` (embedded), `status` (`draft` / `published`, always created as `draft`), `publishedAt`, `publishedBy` (set by Team 4, req 27), `groupKeys` (`["CSEN-4", "DMET-4"]`, set by the service from `eligibleGroups`, never an input), `createdBy`, timestamps | `(course, term, groupKeys)`: one offering per course, per term, **per study group** |
| **Slot** (one weekly meeting) | `offering`, `term`, `course` (both copied from the offering for fast term-wide clash checks), `type` (`Lecture` / `Tutorial` / `Lab`), `groupNumber`, `lectureGroup` (tutorials and labs only: the lecture group they belong to), `day`, `startTime`, `endTime`, `room`, `instructor` (optional), `maxCapacity`, `assignedCount` (default 0, system only) | `(offering, type, groupNumber, day, startTime)` |
| **OfferingInstructor** (link table) | `offering` → CourseOffering, `instructor` → Instructor | `(offering, instructor)` |
| **Instructor** | `name`, `email` (`@guc.edu.eg`) | `email` |

**Not stored:** `remainingCapacity = maxCapacity − assignedCount`, computed in the response.

#### 4.2.2 Request body

| Field | Type | Required | Notes |
|---|---|---|---|
| `courseCode` | string | ✔ | Same format as create course (`csen401` → `CSEN 401`). Must exist. |
| `termId` | id | ✔ | Must exist (`GET /api/academic-terms` lists them) |
| `instructorIds` | array of ids | ✔ | At least one, no repeats. Ids from the seeded Instructor table. |
| `eligibleGroups` | array of `{ major, semester }` | ✔ | At least one; each major+semester pair once |
| `slots` | array | ✔ | At least one; fields below |
| `slots[].type` | `Lecture` / `Tutorial` / `Lab` | ✔ | |
| `slots` (each item) | | | **One weekly meeting.** A group that meets twice a week (4 hours) is sent as two items with the same `type` + `groupNumber` |
| `slots[].groupNumber` | integer ≥ 1 | ✔ | `Lecture 1`, `Tutorial 7`, … |
| `slots[].lectureGroup` | integer ≥ 1 | Every tutorial and lab | The lecture group it belongs to. If the offering has lectures, it must be one of their `groupNumber`s (Team 4's templates match it against the course's lecture). If the course has no lectures (lab-only, tutorial-only), it's just the student lecture group number. Not allowed on lectures |
| `slots[].day` | `Sat` … `Thu` | ✔ | |
| `slots[].startTime`, `endTime` | `"HH:MM"` | ✔ | Must be exactly one of the 5 GUC slots: `08:15-09:45`, `10:00-11:30`, `11:45-13:15`, `13:45-15:15`, `15:45-17:15` (`GUC_SLOTS` in `courseOfferings.rules.js`) |
| `slots[].room` | string | ✔ | Stored uppercase (`c7.203` → `C7.203`) |
| `slots[].instructorId` | id | | Must be one of `instructorIds` |
| `slots[].maxCapacity` | integer ≥ 0 | ✔ | |

`status` and `assignedCount` are **not** inputs; if sent, they are dropped.

```json
{
  "courseCode": "CSEN 401",
  "termId": "<academic term id>",
  "instructorIds": ["<lecturer id>", "<ta id>"],
  "eligibleGroups": [{ "major": "CSEN", "semester": 4 }, { "major": "DMET", "semester": 4 }],
  "slots": [
    { "type": "Lecture", "groupNumber": 1, "day": "Sat", "startTime": "08:30", "endTime": "10:00", "room": "H14", "instructorId": "<lecturer id>", "maxCapacity": 300 },
    { "type": "Lab", "groupNumber": 1, "lectureGroup": 1, "day": "Sun", "startTime": "10:15", "endTime": "11:45", "room": "C7.203", "instructorId": "<ta id>", "maxCapacity": 25 }
  ]
}
```

#### 4.2.3 Response: `201 Created`

```json
{
  "offering": {
    "_id": "...",
    "course": { "_id": "...", "code": "CSEN 401", "name": "Computer Programming Lab", "creditHours": 4 },
    "term": { "_id": "...", "academicYear": "2026/2027", "season": "Spring" },
    "eligibleGroups": [{ "major": "CSEN", "semester": 4 }, { "major": "DMET", "semester": 4 }],
    "status": "draft",
    "createdBy": "...",
    "instructors": [{ "_id": "...", "name": "Test Lecturer 1", "email": "test.lecturer1@guc.edu.eg" }],
    "slots": [
      { "_id": "...", "type": "Lab", "groupNumber": 1, "day": "Sun", "startTime": "10:15", "endTime": "11:45", "room": "C7.203", "instructor": { "...": "..." }, "maxCapacity": 25, "assignedCount": 0, "remainingCapacity": 25 }
    ]
  },
  "warnings": []
}
```

`warnings` lists things that are allowed but unusual:
- the course is not normally offered in the term's season
- a group's meetings per week don't match the course's hours (2 hours = 1 meeting, odd hours round up), e.g. `TST 406 Lecture 1 meets 1 time a week, but 4 lecture hours usually means 2 meetings a week.`
- **electives** (only warnings, each explaining why): a different group structure from the study group (`Elective TST 409: ... Electives can have fewer or different groups because not every student takes them, so this is only a warning`), or a clash with a core course's students (`Elective clash, not blocked: ... it is allowed because not every student takes electives`)
- a lecture-only course with several lecture groups: its students can't be told apart, so its lectures weren't checked against other courses

#### 4.2.4 Errors

| Status | Message (example) | Cause |
|---|---|---|
| `401` / `403` | `Not authenticated` / `Forbidden` | No token / not an administrator |
| `400` | Joi messages, e.g. `"slots[0].startTime" must be a time like "08:30"` | Validation |
| `404` | `Course CSEN 999 not found` / `Academic term not found` | Course or term doesn't exist |
| `400` | `Lecture 1 (...): times must be one of the GUC slots (08:15-09:45, ...)` | Rule: GUC slots only |
| `400` | `All eligible groups of one offering must be in the same semester (got semesters 5, 7). Create a separate offering for each semester` | Rule: one semester per offering |
| `400` | `Group 3 is in lecture group 1 and 2: all its tutorials and labs must belong to the same lecture group` | Rule |
| `400` | `TST 408 must have the same tutorial/lab groups as CSEN + DMET semester 4 (set by TST 401): 1-2. Missing: 2.` | Study-group structure (core courses) |
| `400` | `In CSEN + DMET semester 4 (set by TST 401) the groups share lectures as {1-2}; TST 408 groups them as {1} {2}` | Study-group structure: split into lectures |
| `400` | `Group(s) 4 belong to CSEN semester 1 (set by CSEN 103), so they can't be used in an offering for DMET semester 1` | Group numbers are unique per term + semester across majors |
| `400` | `CSEN 102 is open to CSEN + DMET semester 1, so it needs every group of DMET semester 1 (set by DMET 101): missing 12` | A shared offering contains every major's groups |
| `409` | `TST 408 Tutorial 1 (...) clashes with TST 401 Lab 1 (...): both have the students of group(s) 1 (CSEN + DMET semester 4)` | Same students in two places at once, across courses (core courses) |
| `400` | `Tutorial 1 has overlapping meetings: ...` | Rule: two meetings of the same group overlap (also catches the same meeting sent twice) |
| `400` | `"slots[1].lectureGroup" is required` | Validation: a tutorial/lab doesn't say which lecture group it belongs to |
| `400` | `Tutorial 1 (...): lecture group 5 doesn't exist in this offering` | Rule |
| `400` | `Tutorial 1 (...) overlaps its own lecture Lecture 1 (...)` | Rule: its students can't attend both |
| `400` | `CSEN 401 has lab hours, so it needs at least one Lab slot` / `... has no tutorial hours, so it cannot have Tutorial slots` | Rule: slot types must match the course's hours |
| `400` | `Lab 1 (...): its instructor is not one of the offering's instructors` | Rule |
| `400` | `Lecture 1 (...) clashes with Tutorial 1 (...): same room H14` | Rule: the new slots clash with each other |
| `409` | `TST 401 already has an offering for CSEN semester 4 in Spring 2026/2027` | One offering per course, per term, per study group |
| `400` | `Unknown instructor(s): <id>` | Instructor id not in the Instructor table |
| `409` | `Lab 1 (...) clashes with MATH 103 Lecture 1 (...): same instructor` | Clash with a slot already in this term |

#### 4.2.5 How it's implemented

| File | What it does for this feature |
|---|---|
| `courseOfferings.routes.js` | `router.post('/', auth, requireRole('administrator'), validate(createOfferingSchema), controller.createOffering)`. Mounted at `/api/course-offerings`. |
| `courseOfferings.validation.js` | `createOfferingSchema`. Reuses the exported course `code` rule and `MAJORS`; times use `TIME_PATTERN`. |
| `courseOfferings.controller.js` | Calls `service.createOffering(req.body, req.user.id)` and sends `201 { offering, warnings }`. |
| `courseOfferings.service.js` | `createOffering`: (1) course via `courses.service.getCourseByCode` and term via `academicTerms.service.getTermById` → 404; (2) `checkNewOffering` → 400; (3) existing offering for course + term → 409; (4) instructors exist → 400; (5) clashes with the term's existing slots → 409; (6) saves offering + instructor links + slots in **one transaction**; (7) season warning. `getOfferingDetails(id)` builds the response with `remainingCapacity`. |
| `courseOfferings.rules.js` | `SLOT_TYPES`, `DAYS`, `OFFERING_STATUSES`; `checkNewOffering` (per-slot `checkSlot`, slot types vs hours, overlapping meetings of a group, lecture groups, clashes between the new slots); `checkMeetingCounts` (warnings); `hasClash(a, b)` (same room or instructor, overlapping times); `findSlotClashes`; `describeSlot` / `describeClash`; `isOfferedInSeason` / `toCourseSeason`; `calcRemainingCapacity`; `findMissingIds`. |
| `courseOfferings.model.js`, `slots.model.js`, `offeringInstructors.model.js`, `instructors.model.js` | The four collections in 4.2.1. |
| `core/utils/time.js` | `toMinutes`, `timesOverlap`, `TIME_PATTERN`. Shared with Team 4. |
| `courses.service.js` | Added `getCourseByCode` for other modules. |
| `courses.validation.js` | The `code` rule is now exported. |
| `seed/createInstructors.js` | Creates the test instructors and prints their ids. Safe to run again. |

#### 4.2.6 Design decisions

- **One `Slot` collection for lectures, tutorials and labs** (`type` field). Clash checks compare every type at once, and Team 4's `ScheduleSlot` / `TemplateSlot` point to a single `slotId`.
- **Eligible groups are embedded** in the offering; they're only ever read with it.
- **Instructors have their own table, linked through `OfferingInstructor`.** Instructors are not system users, so they come from a seed. Using ids (not names) makes "same instructor in two rooms at once" reliable.
- **Two kinds of clash, two owners.** Team 3 (here) checks **resource** clashes: same room or same instructor at overlapping times, across the whole term. Team 4 checks **student** clashes inside one template, whatever the room. Both use `timesOverlap` from `core/utils/time.js`, so the overlap maths exists once. `hasClash` is exported for req 25 (update a slot) and req 47.
- **GUC slots only** (confirmed by the TA): every session is one of the 5 standard slots. Admins still send `startTime` / `endTime`, so Team 4's code (which reads them) is unchanged. Team 4 should import `GUC_SLOTS` instead of keeping their own `PERIODS`.
- **A slot is one weekly meeting; a group can have several.** "2 hours = 1 lecture", so MATH 103 (4 lecture hours) has Lecture 1 on two days: two slots with the same `type` + `groupNumber`. A "group" (e.g. Lecture 1) means **all** its meetings; Team 4 templates take all of them.
- **Tutorials and labs belong to a lecture group** (`lectureGroup`, a number, not a slot id, because a lecture group can have several meetings). A tutorial can't overlap **its own** lecture group's meetings, but may run at the same time as **another** lecture group (Tutorial 1 of Lecture 1 during Lecture 2 is fine). Labs work exactly like tutorials and don't need tutorial slots (lab group = tutorial group). `lectureGroup` is required on every tutorial and lab; for courses with no lectures it's just the student lecture group number.
- **Study groups (confirmed by the TA: "your example is one of the cases that should be handled by the system").** Within one term and one semester, a tutorial/lab group number is **unique across majors** (CSEN T1-T10, DMET T11-T12) and always means the same students; a new semester starts over. Lecture numbers are **not** unique (DMET's lectures also start at 1), so a lecture "has" the students of the tutorial/lab groups that belong to it. From that:
  - **Structure (core courses):** the first core offering of a study group sets its groups and how they're split into lectures; every later core offering of that study group must match (lecture numbers may differ, the split may not). A shared offering (e.g. CSEN 102 for CSEN + DMET semester 1) contains every major's groups; a one-major offering uses only its major's groups.
  - **Cross-course clashes (core courses):** nothing two offerings share students in may overlap: same tutorial/lab group, a tutorial/lab and a lecture that has its students, or two lectures that share students. Tutorial 1 and Tutorial 2 of the same course at the same time are still fine (different students), as is a tutorial during another lecture group's lecture.
  - **Electives** are exempt (not every student takes them, so they may have fewer groups and may overlap): they get **warnings that explain why**, never errors. They also never set a study group's structure.
  - **Lecture-only courses** have no groups to compare; with one lecture group, the lecture has all the study group's students; with several, it can't be told (warning).
  - **Advising students** aren't limited by this: advisors can still give them any combination of groups; Team 4's per-student checks catch clashes in those hand-built schedules.
- **One offering per course, per term, per study group.** A course taken in different semesters by different majors (DMET 502: DMET semester 5, CSEN semester 7) gets a separate offering per semester; an offering's eligible groups must all be in one semester.
- **Slot types follow the course's hours:** a course with `labHours: 0` can't have lab slots; a course with `labHours > 0` needs at least one.
- **Season mismatch is a warning, not an error** (the Team 3 draft says "optionally warn"). `Summer Round 1/2` terms count as `Summer`.
- **All or nothing:** the offering, its links and its slots are saved in one transaction.

#### 4.2.7 Testing (Postman)

**Automated:** import `server/tests/postman/courseOfferings.postman_collection.json` into Postman, fill in `lecturerId` and `taId` (from the seed) in the collection's Variables tab, and **Run collection** in order. It logs in, creates its own test term and courses, and checks 78 requests: create (GUC slots, lecture groups, study-group structure, cross-course clashes, electives, one offering per study group), view and delete, plus 404s, validation and auth. Each run uses a new far-future test term, so it can be run again and again.

**Manual setup (once):**
1. `node seed/createInstructors.js` (from `server/`) and copy the printed ids.
2. Log in as an administrator (`POST /api/auth/login`) and use the token as **Bearer Token**.
3. Get a term id: `GET /api/academic-terms`, or create one with `POST /api/academic-terms`.
4. Make sure the course exists (`POST /api/courses`).

| Test | Change | Expected |
|---|---|---|
The collection's folders (78 requests; every time is a GUC slot):

| Folder | Covers |
|---|---|
| 1 Successful creates (O1–O5) | the first core offering sets the study group (CSEN + DMET semester 4: groups 1–2 under one lecture); a second course with the same structure; season and meeting-count warnings; a different study group with two lecture groups meeting twice a week |
| 2 Duplicates and room/instructor clashes (E1–E3) | same course + term + study group → `409`; same room / same instructor in the same slot → `409` |
| 3 University rules (R1–R11) | slot types vs hours, room clash inside the offering, non-GUC times, overlapping meetings, instructors, lecture groups, eligible groups in two semesters |
| 4 Not found, 5 Validation, 6 View, 7 Auth | as before |
| 8 Study groups (G1–G10) | lab-only course with the study group's groups → `201`; missing group / different split → `400`; the TA's example (Tutorial 1 vs another course's Lab 1) and a lecture vs another course's tutorial of the same students → `409`; electives with fewer groups or a clash → `201` + explained warnings; the same course for another study group → `201`; for a study group it already covers → `409` |
| 9 Delete (D0–D13) | see 4.4 |

**In the database:** one `courseofferings` document, its `offeringinstructors` links and its `slots`; no `remainingCapacity` field stored; nothing saved for any failed request.

#### 4.2.8 Functions for other modules

Other modules never import the Course, CourseOffering or Slot models; they call these service functions instead.

**`courseOfferings.service.js`**

| Function | Returns / does | Errors | For |
|---|---|---|---|
| `getOfferingById(id)` | The offering document | `404` | Any module that needs an offering |
| `setOfferingStatus(id, status, userId)` | Sets `draft` / `published`; on publish also sets `publishedAt`, `publishedBy` (kept on unpublish). Returns the saved offering. Team 4 checks its own rules (e.g. no unpublish while slots are in active schedules) **before** calling it. | `400` bad status, `404` | Req 27 publish / unpublish |
| `getSlotIdsByOffering(id)` | The ids of all the offering's slots (empty list if none) | none | Req 27 unpublish check |
| `findOfferings(filter)` | Offerings with `course { code, name, creditHours, lectureHours, tutorialHours, labHours }` and `term`. `filter`: `{ termId, courseId, status, major, semester }`, all optional; `major` + `semester` keeps only offerings whose `eligibleGroups` include that group. | none | Building templates ("what can CSEN sem 4 take?"), publish screens |
| `findSlotsByIds(ids)` | Slots (incl. `lectureGroup`) with `course { code, name, creditHours, lectureHours, tutorialHours, labHours }`, `instructor { name, email }`, `offering { status, term, eligibleGroups }` and `remainingCapacity`. Missing ids are left out (compare lengths). | none | Templates, schedules |
| `findSlots(filter, { publishedOnly, withSeats })` | Same shape. `filter`: `{ termId, offeringId, courseId, type, day }`, all optional. `publishedOnly`: only published offerings. `withSeats`: only `assignedCount < maxCapacity`. | none | `/slots/available`, req 75 |
| `reserveSeats(ids, { session })` | +1 `assignedCount` per slot, **only if a seat is free** (atomic, so two users can't take the last seat) | `409` slot full, `404` | Req 30, 76 |
| `releaseSeats(ids, { session })` | −1 `assignedCount` per slot, never below 0 | `409` nothing to release, `404` | Req 30, 77, 78 |
| `getOfferingDetails(id)` | Full offering with course, term, instructors and slots | `404` | Req 23 view |

**Seats must be changed inside a transaction.** Pass the transaction's `session`; if any slot is full, the thrown error rolls back the seats already taken:

```js
await mongoose.connection.transaction(async (session) => {
  await releaseSeats(oldSlotIds, { session });
  await reserveSeats(newSlotIds, { session }); // 409 here undoes the release too
  // ... save the schedule with the same session
});
```

**Pure helpers other modules may import directly** (no database, so not a service):

| From | Function | Use |
|---|---|---|
| `core/utils/time.js` | `timesOverlap(a, b)`, `toMinutes(time)` | Student-timetable clashes (Team 4, reqs 28, 79) |
| `courseOfferings.rules.js` | `hasClash(a, b)`, `findSlotClashes(slots, others)` | Room / instructor clashes (req 47) |
| `courseOfferings.rules.js` | `calcRemainingCapacity(slot)` | `maxCapacity − assignedCount` |
| `courseOfferings.rules.js` | `SLOT_TYPES`, `DAYS`, `OFFERING_STATUSES` | Allowed values (`'draft'`, `'published'` are lowercase) |

**Example: checking a template's slots (req 28) with these helpers**

```js
const slots = await findSlotsByIds(slotIds);
if (slots.length !== slotIds.length) throw new AppError(400, 'Unknown slot(s)');
for (const slot of slots) {
  // published offering in the template's term
  if (slot.offering.status !== 'published' || String(slot.offering.term) !== String(template.term)) { /* 400 */ }
  // the offering lists the template's major + semester
  const eligible = slot.offering.eligibleGroups.some((g) => g.major === template.major && g.semester === template.semester);
  if (!eligible) { /* 400 */ }
}
// components: the course's lectureHours / tutorialHours / labHours say which types it needs;
// a tutorial/lab's lectureGroup should match the lecture group picked for that course
```

**`courses.service.js`**

| Function | Returns | Errors |
|---|---|---|
| `getCourseByCode(code)` | One course document | `404` |
| `getCoursesByIds(ids)` | Courses sorted by code; missing ids are left out | none |

#### 4.2.9 Follow-ups for related requirements

- **View offerings / one offering (req 23):** `getOfferingDetails` already builds the full response.
- **Update an offering or slot (req 25):** reuse `hasClash` / `findSlotClashes` (skip the slot being edited); `maxCapacity` can't drop below `assignedCount`.
- **Delete an offering or slot (req 26):** done, see 4.4.
- **Update course (req 20):** if a course's lecture, tutorial or lab hours become 0 while offerings still have slots of that type, block it or tell the admin which offerings. `findSlots({ courseId, type })` lists them. (Delete's "last slot" message tells the admin to change the hours first.)
- **Check before saving (dry run):** `POST /api/course-offerings?dryRun=true` could run every check and return problems and warnings without saving, so the admin can fix times first.
- **Suggested free times** in the group-number warning, reusing Team 4's pure `freePeriods` / `commonPeriods` helpers.
- **Group-number warning → error:** if Team 4's templates start requiring that study group T5 only takes Tutorial 5 / Lab 5 slots, move the warning into the rules' problems.
- **Publish / unpublish (req 27, Team 4):** sets `status`, `publishedAt`, `publishedBy`.
- **Delete course (req 21):** should ask this module whether the course has offerings.
- **Duplicate offerings from a previous term (Sprint 2, req 24):** the unique `(course, term, groupKeys)` index lets existing ones (same course + term + study group) be skipped.

### 4.3 Course offerings: view a term's offerings and one offering's details

| | |
|---|---|
| **Requirement** | Req 23. Administrator views the course offerings for an academic term and selects an offering to view all its details and slots. Publishing (req 27) is Team 4's; this only **shows** each offering's `status`. |
| **Endpoints** | `GET /api/course-offerings?termId=<id>[&status=draft\|published]` (list) · `GET /api/course-offerings/:id` (details) |
| **Access** | Administrator only (`auth, requireRole('administrator')`), as the requirement says |
| **Module** | `server/src/modules/courseOfferings/` (no model changes) |

#### 4.3.1 List: `GET /api/course-offerings?termId=...`

`termId` is required (offerings are always viewed per term); `status` is optional. Response `200`:

```json
{
  "term": { "_id": "...", "name": "Spring 2026/2027", "academicYear": "2026/2027", "season": "Spring" },
  "offerings": [
    {
      "_id": "...",
      "course": { "_id": "...", "code": "CSEN 401", "name": "Computer Programming Lab", "creditHours": 4 },
      "status": "draft",
      "eligibleGroups": [{ "major": "CSEN", "semester": 4 }],
      "instructors": [{ "_id": "...", "name": "Test Lecturer 1", "email": "test.lecturer1@guc.edu.eg" }],
      "groupCounts": { "Lecture": 1, "Tutorial": 0, "Lab": 2 }
    }
  ]
}
```

- Sorted by course code.
- `groupCounts` counts **groups**, not meetings: Lecture 1 meeting on Sat and Mon is 1 lecture group.
- Built with a fixed number of queries (offerings, instructor links, slots), not one per offering.

#### 4.3.2 Details: `GET /api/course-offerings/:id`

Returns `{ offering }` from `getOfferingDetails`: course, term, status, eligible groups, instructors and **every slot** (type, group, lecture group, day, times, room, instructor, max capacity, assigned count, computed `remainingCapacity`). The same shape as the create response.

#### 4.3.3 Errors

| Status | Message | Cause |
|---|---|---|
| `401` / `403` | `Not authenticated` / `Forbidden` | No token / not an administrator |
| `400` | `"termId" is required` / `"termId" must be a valid id` / `"status" must be one of [draft, published]` | List query |
| `400` | `"id" must be a valid id` | Details id |
| `404` | `Academic term not found` | List: the term doesn't exist |
| `404` | `Course offering not found` | Details: the offering doesn't exist |

#### 4.3.4 How it's implemented

| File | Added |
|---|---|
| `courseOfferings.routes.js` | `GET /` (list) and `GET /:id` (details), both `auth, requireRole('administrator')`, validating `query` / `params` |
| `courseOfferings.validation.js` | `listOfferingsQuerySchema`, `offeringIdSchema` |
| `courseOfferings.controller.js` | `listOfferings`, `getOffering` |
| `courseOfferings.service.js` | `listOfferingsForTerm(termId, { status })` (checks the term via `academicTerms.service.getTermById`); details reuse `getOfferingDetails` |
| `courseOfferings.rules.js` | `countGroupsByType(slots)` |

Nothing used by create offering (req 22) was changed.

#### 4.3.5 Testing (Postman)

Folder **"6 View offerings (req 23)"** in the same collection, plus A4–A6 in the Auth folder. They run after the creates, against the run's own test term:

| Test | Expected |
|---|---|
| W1 list for the run's term | `200`, the 5 offerings created in the run, sorted by code; TST 401 `groupCounts` `{ Lecture: 1, Tutorial: 0, Lab: 2 }`; TST 405 counts 2 lecture groups (not 4 meetings) |
| W2 `status=published` | `200`, empty |
| W3 / W4 / W5 no / bad / unknown `termId` | `400` / `400` / `404` |
| W6 details of TST 401 | `200`, 3 slots with `remainingCapacity`, instructors, eligible groups |
| W7 / W8 unknown / bad id | `404` / `400` |
| A4 list without a token | `401` |
| A5 / A6 student token on list / details | `403` |

### 4.4 Course offerings: delete an offering or one of its slots

| | |
|---|---|
| **Requirement** | Req 26. Administrator deletes a course offering or one of its lecture, tutorial or lab slots. An offering or slot with assigned students cannot be deleted until those assignments are moved or removed (by the Coordinator, req 30, Team 4). |
| **Endpoints** | `DELETE /api/course-offerings/:id` (whole offering) · `DELETE /api/course-offerings/:id/slots/:slotId` (one slot = one weekly meeting) |
| **Access** | Administrator only (`auth, requireRole('administrator')`) |
| **Status** | Implemented, including Team 4's checks, the extra-meeting exception and the cleanup of schedules / timetables (`removeSlotsFromSchedules`, added to Team 4's schedules service). |

#### 4.4.1 What blocks a delete (`409`)

| # | Check | Whole offering | One slot | Source |
|---|---|---|---|---|
| 1 | A slot has `assignedCount > 0` | any of its slots | that slot | ours (the requirement) |
| 2 | An **active** student schedule contains the slot: `Ready for Student Review`, `Processed` or `Reopened`. **`Draft` schedules don't block** (the TA: an advisor can still pick another group) | any of its slots | that slot | Team 4: `findSchedulesUsingSlots(slotIds)` filtered with their `blocksUnpublish` rule, so delete and unpublish agree |
| 3 | A group timetable (template) uses the slot, even before students are assigned | any of its slots | that slot | Team 4: `checkSlotMove(slotId).usedBy` (e.g. `L1`, `L1/T3`) |
| 4 | It's the **last slot of a type the course still has hours for** (e.g. last lab when the course has lab hours) | – | ✔ | ours. Message: `… needs at least one Lab slot. Update the course's lab hours to 0 first, or delete the whole offering` |
| 5 | It's the **last meeting of a lecture group** that tutorials/labs still belong to | – | ✔ | ours. Message: `… it is the last meeting of lecture group 2, and Tutorial 2 (...) belongs to it. Delete or move those first` |
| 6 | It's the **last tutorial/lab session of a group** (the group would disappear from the course) while the course still has hours for that type and **another core offering of the study group has that group** | – | ✔ | ours. Message: `… group 2 would have no tutorial or lab left in TST 401, but group 2 is part of CSEN + DMET semester 4 (it is in TST 402) … delete the whole offering instead`. **Electives:** only a warning. Allowed when the offering is alone in its study group |

**Allowed (`200`):** deleting an **extra weekly meeting** of a group that keeps another meeting (e.g. after a course's lab hours go from 4 to 2: delete each lab group's second meeting); the meeting-count warning lists any group that still has too many or too few meetings. Tutorials and labs are independent: Lab 2 can go while Tutorial 2 stays.

**Extra-meeting exception:** when a group meets more often than the course's hours call for (e.g. after lab hours went from 4 to 2), deleting one of its meetings is allowed **even when students or group timetables use it**: checks 1–3 are skipped, because everyone keeps the group's other meeting(s) (`isExtraMeeting` in the rules). The response says `"... deleted: an extra weekly meeting ..."`.

**Cleanup:** every delete (slot or whole offering) also removes the slots from Team 4's `ScheduleSlot`, `LectureGroupSlot` and `TutorialGroupSlot` in the **same transaction**, through `removeSlotsFromSchedules(slotIds, { session })` in `schedules.service.js`. That covers `Draft` schedules (which don't block) and the users of an extra meeting. A slot delete returns `removedFrom: { scheduleSlots, lectureGroupSlots, tutorialGroupSlots }`.

**Note for Team 4:** drafts should not reserve seats (or check 1 would block their slots anyway).

#### 4.4.2 Responses

| Request | `200` body |
|---|---|
| Delete offering | `{ "message": "TST 403 offering deleted", "deletedSlots": 1 }` |
| Delete slot | `{ "message": "Lab 2 (...) deleted", "warnings": [] }`. `warnings` uses the same meeting-count check as create, e.g. after deleting one of Lecture 2's two weekly meetings |

| Status | Message | Cause |
|---|---|---|
| `400` | `"id" must be a valid id` / `"slotId" must be a valid id` | Bad ids |
| `404` | `Course offering not found` | The offering doesn't exist |
| `404` | `Slot not found in this offering` | The slot doesn't exist, or belongs to another offering |
| `409` | See 4.4.1 | In use, or would leave the offering missing a required part |
| `401` / `403` | `Not authenticated` / `Forbidden` | No token / not an administrator |

#### 4.4.3 How it's implemented

| File | Added |
|---|---|
| `courseOfferings.routes.js` | `DELETE /:id`, `DELETE /:id/slots/:slotId` (auth, administrator, validate params) |
| `courseOfferings.validation.js` | `slotParamsSchema` (`offeringIdSchema` reused) |
| `courseOfferings.controller.js` | `deleteOffering`, `deleteSlot` |
| `courseOfferings.service.js` | `deleteOffering` (checks, then deletes slots + instructor links + offering in **one transaction**); `deleteSlot` (checks, then deletes); private `assertSlotsNotInUse` (checks 1–3, calling Team 4's `findSchedulesUsingSlots`, `checkSlotMove` and `blocksUnpublish`); private `findOtherOfferingWithGroup` (for check 6) |
| `courseOfferings.rules.js` | `checkSlotRemoval(course, slot, remainingSlots)` (checks 4–5); `checkGroupRemoval(...)` (check 6); `isExtraMeeting(...)` (extra-meeting exception) |
| `schedules.service.js` (Team 4) | `removeSlotsFromSchedules(slotIds, { session })`: added for delete's cleanup |

**Two-way import:** `schedules.service.js` (Team 4) imports this service and this service imports theirs. That works because both only call each other inside functions, never at the top of the file. Keep it that way.

**Race safety:** the final delete only removes slots that still have `assignedCount: 0`. If a student was assigned between the check and the delete, it fails with `409` (and the whole-offering transaction is undone).

#### 4.4.4 Testing (Postman)

Folder **"9 Delete (req 26)"**, run after everything else on the run's own test term:

| Test | Expected |
|---|---|
| D0a–D0f | load the run's offering and slot ids; create TST 411 (labs twice a week) for CSEN semester 10 |
| D1 delete TST 401 Lab 2 (group 2's only session; the study group has group 2) | `409` "group 2 would have no tutorial or lab left in TST 401" |
| D2 delete the CSEN sem 8 TST 401's only Lab | `409` "Update the course's lab hours to 0 first, or delete the whole offering" |
| D3 delete its only Lecture | `409` (lecture hours) |
| D3b delete one of TST 411 Lab 1's two weekly meetings | `200` + warning "Lab 1 meets 1 time a week" |
| D3c delete Lab 1's last meeting (TST 411 is alone in CSEN semester 10) | `200` |
| D4 delete one of TST 405 Lecture 2's two meetings | `200` + warning "Lecture 2 meets 1 time a week" |
| D5 delete Lecture 2's last meeting while Tutorial 2 belongs to it | `409` "last meeting of lecture group 2" |
| D6 / D7 slot through the wrong offering / unknown slot | `404` |
| D8 bad ids | `400` |
| D9 / D10 student token / no token | `403` / `401` |
| D11 delete the whole TST 403 offering | `200`, `deletedSlots: 1` |
| D12 / D13 get it / delete it again | `404` |

Folder **"10 Delete vs Team 4's group timetables"** (needs Team 4's test coordinator from `seed/testusers.js`; skipped otherwise):

| Test | Expected |
|---|---|
| T0 log in as the coordinator | `200` (or skipped) |
| T1 publish the CSEN sem 8 TST 401 (Team 4, req 27) | `200` |
| T2 coordinator puts its lecture into lecture group L1 (Team 4, req 28) | `201` |
| T3 / T4 delete that slot / that whole offering | `409` "it is in the timetable of L1" |
| T5–T9 TST 412 (2 lab hours) for CSEN sem 9 with Lab 1 meeting **twice** (`201` + warning), published, put into L1 and L1/T1 | setup |
| T10 delete Lab 1's extra meeting although L1/T1 uses it | `200` "an extra weekly meeting", `removedFrom.tutorialGroupSlots: 1`, no more warnings |
| T11 delete Lab 1's remaining meeting | `409` "it is in the timetable of L1/T1" |

**Not covered by Postman:** "slot with assigned students → 409". Team 4's req 30 assigns students, but only ones whose major and semester match the study group, and none of the test students match the run's test term.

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
| Major values | Courses and offerings use `CSEN` / `DMET`, but the User model accepts any text and Team 2's seed uses `"Computer Engineering"`. Filters such as "eligible for CSEN semester 4" only work if every team uses the same values. | Not agreed |
| Team 3 table draft vs code | The draft names the course type `type` (code: `courseType`), adds `isBachelorProject`, and writes codes as `CSEN401` (code: `CSEN 401`). | Code as described in 4.1 |
| CSV format | How the CSV writes several majors and semesters in one column, e.g. `CSEN:7;DMET:5`. | Not decided |

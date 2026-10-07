# CLAUDE.md

Guidance for Claude Code when working in this repository (ACL Project, Fall 2026 — GUC scheduling & advising system backend).

## Stack

- Node.js + Express, ES modules (`import`/`export`, top-level `await` in `server.js`)
- MongoDB via Mongoose
- Joi for request validation
- `dotenv` for config (`MONGO_URI`, `PORT`)

## Architecture: feature modules

Every feature (e.g. `advising`, `courses`, `schedules`) has its own folder under `src/modules/`, and **every file inside it has exactly one job**. Follow this structure strictly; do not fall back to "lab style" controllers that mix validation, logic, DB calls and responses.

```
server/
├── seed/                  # fills MongoDB with evaluation data
├── server.js              # entry point: connectDB(), then app.listen()
└── src/
    ├── app.js             # builds the Express app (json, routes under /api, errorHandler)
    ├── routes.js          # one line per module: router.use('/advising', advisingRoutes)
    ├── config/
    │   └── db.js          # exports connectDB() only — never starts the server
    ├── core/              # technical plumbing, NO GUC logic
    │   ├── errors/        # AppError, NotFoundError, ForbiddenError
    │   ├── middleware/    # auth, requireRole, validate, errorHandler
    │   └── utils/         # asyncHandler, query builder, date helpers
    ├── shared/
    │   └── services/      # email, notify, pdf, scheduler (used by many modules)
    └── modules/
        └── <feature>/
            ├── <feature>.routes.js
            ├── <feature>.validation.js
            ├── <feature>.controller.js
            ├── <feature>.service.js
            ├── <feature>.rules.js
            └── <feature>.model.js
```

### Request flow

```
server.js → app.js → routes.js → <feature>.routes.js → middleware → controller → service → rules + model
```

## Layer responsibilities

| File | Its one job | Must NEVER |
|---|---|---|
| `routes` | Map URL + method to a controller fn; attach middleware (`auth`, `requireRole`, `validate`) | Contain logic |
| `validation` | Joi schemas describing valid input (types, required, formats) | Touch the database |
| `controller` | Read `req`, call the service, send `res` | Contain business rules or DB calls |
| `service` | The feature's work: fetch data, apply rules, save, call other modules' services, throw errors | Know about `req` or `res` |
| `rules` | Pure business rules: plain input in, answer out | Call the DB, HTTP, or other files |
| `model` | Mongoose schema: fields, types, indexes | Contain logic beyond field rules |

### Service vs rules

- **Service = manager.** Knows where data lives and the order of operations (load student → load transcript → ask rules → save → notify).
- **Rules = expert.** Pure functions; same input always gives the same output. Reused across modules and unit-testable without a DB.
- **Rule of thumb:** if a function needs `await`, it goes in the service. If it's a pure university-rule calculation or check, it goes in rules.

```js
// advising.rules.js
export function calcAllowance(semester, standing) {
  const base = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  return standing === 'Probation' ? base - Math.ceil(base * 0.25) : base;
}

// advising.service.js
export async function getAllowance(studentId) {
  const student = await Student.findById(studentId);
  if (!student) throw new NotFoundError('Student not found');
  return { allowance: calcAllowance(student.currentSemester, student.standing) };
}
```

## Where does code go?

Ask: *is this GUC logic?*

- GUC logic that needs data or saves something → module **service**
- GUC logic that is a pure calculation/check → module **rules**
- Generic plumbing (auth, errors, helpers) → **`core/`**
- Needed by several features (email, PDF, notifications, scheduler) → **`shared/services/`**
- Checks the shape of input → module **validation**
- Reads `req` or writes `res` → **controller**, and nothing else

## Team conventions (must follow)

1. **Thin controllers.** Read the request, call the service, send the response. No `if` statements, no DB calls, no `try/catch` — wrap with `asyncHandler`.
2. **Modules talk only through services.** e.g. `schedules.service` calls `offerings.service`. **Never import another module's model.**
3. **Services throw, they don't respond.** `throw new NotFoundError(...)` / `throw new AppError(400, ...)`; the central `errorHandler` builds every error response.
4. **File naming:** `<feature>.<layer>.js` (e.g. `preference.service.js`).
5. **Derived values are computed, never stored:** workflow status, allowance, remaining capacity, eligibility.
6. **One response shape, camelCase**, agreed across the whole team. Don't invent new keys or casing (`Listings`, `Listing`, `user` for a listing, etc.).

## Patterns to reuse

**Validation schemas** — define shared `fields` once, derive create/update schemas (no copy-paste):

```js
const fields = { title: Joi.string().min(2).max(60), price: Joi.number().min(0) };
export const createSchema = Joi.object({ ...fields, title: fields.title.required(), price: fields.price.required() });
export const updateSchema = Joi.object(fields).min(1);
```

**Validate middleware** (`core/middleware/validate.js`) — use the shared one; never validate inside controllers:

```js
export const validate = (schema) => (req, res, next) => {
  const { value, error } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return next(new AppError(400, error.details.map(d => d.message).join(', ')));
  req.body = value;
  next();
};
```

**Routes** — protection and validation are attached here, so no route is left unprotected:

```js
router.get('/:id/allowance', auth, requireRole('Advisor'), controller.getAllowance);
router.post('/', auth, validate(createSchema), controller.create);
router.patch('/:id/sold', auth, controller.markSold); // no body → no validate
```

**Controller:**

```js
export const markSold = asyncHandler(async (req, res) => {
  const listing = await service.markSold(req.params.id);
  res.json({ listing: publicListing(listing) });
});
```

## Common mistakes to avoid

- **`populate()` after `res.json()`** — chain it on the query (`Model.find().populate('x')`). Code after the response causes "headers already sent".
- **Missing 404 checks** — `findById` returns `null` for unknown ids; services must check and throw `NotFoundError`.
- **Validating bodiless requests** (e.g. `DELETE`, action endpoints) — only attach `validate` where there is input.
- **Inconsistent response keys** — stick to the agreed camelCase shape.
- **Putting `mongoose.connect` or `app.listen` in the wrong file** — `db.js` only defines `connectDB()`, `app.js` only builds the app, `server.js` connects then listens. This lets `seed/` call `connectDB()` without starting the server and lets tests import `app` without a real DB.

## When adding a new feature

1. Create `src/modules/<feature>/` with the six files above (omit `rules` only if there are truly no business rules).
2. Mount it in `src/routes.js`: `router.use('/<feature>', <feature>Routes)`.
3. Put auth/role/validation in `<feature>.routes.js`.
4. Keep pure university rules in `<feature>.rules.js` and add quick unit tests for them.
5. If you need another module's data, call its **service**, not its model.
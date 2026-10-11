# Advisely client

React (Vite) frontend for the GUC scheduling and advising system. The build plan is in `docs/UI_PLAN_TEAMS_1_2.md`.

## Run

```bash
# terminal 1: the API (server/.env sets PORT=5000)
cd server && npm run dev

# terminal 2: the client on http://localhost:5173
cd client && npm install && npm run dev
```

Vite proxies `/api` to `http://localhost:5000`, so the client and API share one origin. The refresh cookie (`sameSite: strict`, path `/api/auth`) needs that. If you change `PORT`, change `vite.config.js` too.

`npm run build` writes `dist/`. In development, `/dev/ui` shows every shared component with sample data.

## Layout

```
src/
├── main.jsx               # providers: router, toasts, session
├── App.jsx                # route table and role guards
├── lib/api.js             # the only place that calls fetch
├── session/               # SessionContext, ProtectedRoute/GuestRoute, menu.js (role → menu)
├── hooks/useQueryState.js # list state (search, filters, page) in the URL
├── components/
│   ├── layout/AppShell    # sidebar + top bar (bell, logout)
│   └── ui/                # Button, Field, DataTable, SearchBar, FilterPanel, StatusBadge,
│                          # ConfirmDialog, Toast, Spinner, Icon. Import from 'components/ui'
├── pages/                 # one file per screen
└── styles/                # tokens.css (design tokens), base.css (reset, page scaffolding)
```

## Conventions

- **API calls** go through `api.get/post/put/patch/del` from `lib/api.js`. The helper adds the token, refreshes it once on a 401 and retries, unwraps `{ success, data, pagination }` into `{ data, pagination, message }` (plain bodies come back as-is), and throws `ApiError { status, message, retryAfter }`. Show `err.message` to the user, since it's the server's own text.
- **Session**: `useSession()` gives `{ status, user, profile, studentType, isAdvisingStudent, login, logout }`. The access token lives in memory only, never localStorage.
- **Guards**: wrap routes in `<ProtectedRoute roles={[...]} advisingOnly />`. A wrong role is sent to its own home page.
- **Menus**: change `session/menu.js`, not the shell.
- **Styles**: use the tokens in `styles/tokens.css` (`var(--color-accent)`, `var(--space-4)`, …), never raw colors or sizes. Put plain CSS next to the component. Use the `.page`, `.page-header`, `.panel`, `.stack` and `.row` classes from `base.css` for page layout.
- **Test ids**: every element a test touches has `data-testid="<screen>-<element>"`, for example `login-email` or `students-row`. Shared components take a `testId` prefix and derive the rest (`<testId>-row`, `<testId>-empty`, `<testId>-next`, …).

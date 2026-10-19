# Kumo Auth Page Spec for Claude Code

Oct 19, 2026 · @Youssef

## Purpose

Upgrade the UI of the project's existing auth page to Cloudflare's open-source Kumo design system. Add a full-screen background of course names that turn orange near the cursor. The backend and the auth logic already work: this is a frontend-only change. You are Claude Code: follow this spec top to bottom, run the commands yourself, and stop only where it says to ask.

The three goals:

1. **Restyle the existing auth page** with Kumo components and tokens (`@cloudflare/kumo`), in dark mode, with an orange accent.
2. **Add the word-background hover effect.** Draw a canvas of words behind the form. Letters near the cursor glow orange and leave a short fading trail.
3. **Install only what is missing.** Add Kumo, Phosphor icons and Tailwind CSS v4 if the project lacks them. The project must still build with zero errors.

**Hard rule: do not touch the backend or the auth logic.** Keep every API call, endpoint, request body, auth context or store, token or cookie handling, redirect, route path and validation rule exactly as it is. Change only markup, components and styling. If a UI change seems to need a logic change, stop and ask the user.

**Start with a survey, before editing anything:**

1. Create a branch: `git checkout -b ui/kumo-auth`.
2. Find the frontend app and its auth page or pages: login, signup, and any OTP verification, forgot-password or reset-password screens.
3. Read them and note the fields, submit handlers, validation, error and loading handling, routes, and how they call the backend.
4. Note the setup: bundler (Vite, CRA, Next.js), React version, TypeScript or JavaScript, and whether Tailwind is installed and at which version.
5. Send the user a short summary of what you found and which files you will change. Then continue unless the user objects.

**Check Kumo's real API before writing.** Do not guess component props. Before using any Kumo component, run `npx @cloudflare/kumo doc <Component>`, for example `npx @cloudflare/kumo doc Input`. Use the props it documents. `npx @cloudflare/kumo ls` lists all components.

## Stack and installation

Use Node.js 20.19 or newer. Run `node -v` first. If it is older, stop and tell the user.

| Package | Role | Action |
| --- | --- | --- |
| `react`, `react-dom` | UI (Kumo peer dependency) | Already present. Kumo needs React 18 or newer; if older, stop and ask |
| `@cloudflare/kumo` | Design system components and tokens | Install, ^2 (2.15 as of this date) |
| `@phosphor-icons/react` | Icons (Kumo peer dependency) | Install if missing |
| `tailwindcss` 4.x + its bundler plugin | Styling engine Kumo is built on | See "Tailwind" below |

Do not add routing, form or validation libraries. Keep whatever the project already uses.

Do not add any animation library (GSAP, Framer Motion, Three.js). The background effect is plain Canvas 2D.

### Commands

Run these inside the frontend app's folder, using the package manager it already uses (check for `package-lock.json`, `pnpm-lock.yaml` or `yarn.lock`):

```bash
npm install @cloudflare/kumo @phosphor-icons/react
```

### Tailwind

Kumo is built for Tailwind v4. Check `package.json` for `tailwindcss`:

- **Tailwind 4.x already installed:** nothing to install.
- **No Tailwind, Vite project:** run `npm install -D tailwindcss @tailwindcss/vite` and add the plugin as shown below.
- **No Tailwind, other bundler:** install `tailwindcss` and `@tailwindcss/postcss` and follow Tailwind's official v4 setup for that bundler.
- **Tailwind 3.x installed:** stop and ask the user before upgrading, because it can affect other pages. If the user declines, skip Tailwind setup and import Kumo's precompiled CSS instead: `import "@cloudflare/kumo/styles/standalone";` in the app entry file. The Kumo color classes in this spec then come from that file.

If the project already has some of these packages, skip them. Do not change versions of existing packages.

### Vite config (only if adding Tailwind to a Vite project)

Add the Tailwind plugin to the existing `plugins` array. Keep everything else in the file.

```ts
// vite.config.ts (or .js)
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // ...existing config unchanged
});
```

### Global CSS (order matters)

Add the block below to the top of the app's global CSS file (often `src/index.css`), keeping its existing rules after it. If the file already has `@import "tailwindcss"`, the Kumo lines must come before it. The `@source` line is required because Tailwind v4 does not scan `node_modules`; without it, Kumo components render with missing styles. The path is relative to the CSS file, so adjust it if needed.

```css
@source "../node_modules/@cloudflare/kumo/dist/**/*.{js,jsx,ts,tsx}";
@import "@cloudflare/kumo/styles/tailwind";
@import "tailwindcss";

:root {
  --accent: #f6821f;                 /* orange used by the word background */
  --color-kumo-brand: #f6821f;       /* primary buttons */
  --color-kumo-brand-hover: #e0731a;
}

html, body, #root { height: 100%; }

@keyframes word-drift {
  0%, 100% { transform: translate3d(0, 0, 0); }
  50%      { transform: translate3d(-2%, -1.5%, 0); }
}
```

The `--color-kumo-brand` override has not been tested. After the first `npm run dev`, check that the primary button is orange. If it is still blue, remove those two lines and report it to the user rather than forcing colors with `!important`.

### index.html

Add `data-mode="dark"` to `<html>` and the `isolate` class to the app's root element, keeping their existing attributes. `isolate` makes Kumo popups always render above the page. If the rest of the site is not ready for dark mode, set `data-mode="dark"` on the auth layout's root element instead.

```html
<html lang="en" data-mode="dark">
  <body>
    <div id="root" class="isolate"></div>
```

Kumo handles dark mode through `data-mode`. Never use Tailwind's `dark:` variant.

## Project structure

Edit the existing auth page files in place and add three new files. Follow the project's own folder names and file extensions (`.jsx` instead of `.tsx` if it uses JavaScript).

```
NEW
  data/words.ts               # export const WORDS (course names, see Word list)
  components/WordBackground.tsx  # canvas hover effect
  components/AuthLayout.tsx   # full-screen shell: background + centered card

EDIT (existing, names will differ)
  the login page / form       # swap markup for Kumo components, keep logic
  the signup page / form      # same
  OTP / forgot / reset pages  # if they exist: same treatment
  global CSS file             # Kumo imports + accent tokens
  index.html / root element   # data-mode="dark", isolate
  vite.config                 # only if Tailwind was added
```

If the auth forms already share a wrapper component, restyle that wrapper as `AuthLayout` instead of adding a new one. Do not rename or move existing files, and remove old auth-page CSS only once nothing else imports it.

## Signup and login page

Every existing auth screen gets the same layout: a centered Kumo card over the word background. Keep the existing routes and the existing links between screens.

### Layout (`AuthLayout.tsx`)

- Root: `relative min-h-screen overflow-hidden bg-kumo-canvas text-kumo-default`.
- Layer 1: `<WordBackground />`, absolutely positioned, filling the screen, `pointer-events-none`.
- Layer 2: a centered column (`relative z-10 grid min-h-screen place-items-center px-4`).
- Above the card: the product name or logo placeholder `[APP NAME]` in `text-kumo-strong`. Do not use Kumo's `CloudflareLogo` component.
- The card: Kumo `LayerCard`, `w-full max-w-[400px] p-6` (or `p-8` from `md` up), with a title, a one-line subtitle in `text-kumo-subtle`, then the form.
- Under the card: a small footer line in `text-kumo-subtle` with Terms and Privacy links (Kumo `Link`).

Use only Kumo semantic color classes (`bg-kumo-*`, `text-kumo-*`, `border-kumo-hairline`). Never use raw Tailwind colors like `bg-gray-900`.

### Kumo components to use

Check each one with `npx @cloudflare/kumo doc <Name>` before use.

| Need | Kumo component |
| --- | --- |
| Card around the form | `LayerCard` |
| Text fields | `Input`, with `Label` (or the label prop if `Input` has one) |
| Password field with eye toggle | `InputGroup` + `Input type="password"` + icon `Button`; check `SensitiveInput` first and use it if it fits passwords |
| Submit and secondary actions | `Button` (`variant="primary"` for submit) |
| Terms consent | `Checkbox` |
| Form-level error | `Banner` |
| Success message | `Toast` |
| Loading state | `Loader` inside the button, or the button's own loading prop |
| Headings and body text | `Text` |
| Links | `Link`, wired to the project's router with `LinkProvider` |

Icons come from `@phosphor-icons/react`: `EnvelopeSimple`, `LockSimple`, `Eye`, `EyeSlash`, `User`.

### Fields

Keep the existing forms' fields, validation rules, error messages and button labels. The two tables below are a reference for the target look and for gaps only, for example a missing `autocomplete` attribute or label. Never add, remove or rename a field, and never change a validation rule, without asking the user. Add a missing show/hide toggle on password fields; that is UI only.

### Login form (`/login`)

| Field | Type | `autocomplete` | Rule |
| --- | --- | --- | --- |
| Email | email | `email` | Required, valid email |
| Password | password | `current-password` | Required |

- Below the password: a "Forgot password?" link (route `/forgot-password`, page not in scope).
- Submit button: "Log in", full width.
- Footer of the card: "Don't have an account? Sign up" linking to `/signup`.

### Signup form (`/signup`)

| Field | Type | `autocomplete` | Rule |
| --- | --- | --- | --- |
| Full name | text | `name` | Required, 2 to 80 characters |
| Email | email | `email` | Required, valid email |
| Password | password | `new-password` | At least 8 characters, one letter, one number |
| Confirm password | password | `new-password` | Must match password |
| Terms | checkbox | none | Must be ticked |

- Submit button: "Create account", full width, disabled until Terms is ticked.
- Footer of the card: "Already have an account? Log in" linking to `/login`.

### Validation (`lib/validation.ts`)

- Keep the existing validation code and rules unchanged. Only change how errors are displayed.
- Show each error under its field in `text-kumo-danger`, linked with `aria-describedby`. Set `aria-invalid` on invalid fields.
- Move focus to the first invalid field after a failed submit, if the current code does not already handle focus.

### States

Map the page's existing states onto Kumo components. Keep the existing logic that sets them.

1. **Idle:** the form is editable.
2. **Submitting:** the button shows the loader, inputs and button are disabled, and double submits are blocked.
3. **Server error:** show the existing error message in a danger `Banner` above the form, instead of whatever the page uses today.
4. **Success:** keep the existing redirect. If the page already shows a success message, show it as a Kumo `Toast`.

### Backend and auth logic (do not change)

The backend already works. Wire the new Kumo form to the same handlers the current form uses: same functions, endpoints, request bodies and auth context or store.

- Do not create a new API layer, mock API or auth client.
- Do not change how tokens or cookies are stored or sent.
- If the existing form uses controlled inputs with `onChange`, or a form library such as React Hook Form, keep it. Pass its `value`, `onChange`, `name` and `ref` props through to the Kumo inputs. Check each component's docs for how it forwards these.

**OTP and other auth steps.** If the flow has an email OTP verification step, or forgot-password and reset-password screens, restyle them with the same layout and card. For the OTP code, keep the existing input behavior (single field or one box per digit) and its logic; only restyle it with Kumo `Input`.

## Word-background hover effect

The background is one `<canvas>` filled with rows of small monospace words. Individual letters near the cursor fade toward orange and leave a short trail. It is a Canvas 2D effect with a `requestAnimationFrame` loop and no libraries. It copies the technique used on cloudflare.com/domains, as read from that page's code.

### How it works

1. **Layout.** Words from `WORDS` fill the canvas in rows. Each row starts at a different word and a small random offset, so columns don't line up. Every letter's position is measured once with `measureText()`.
2. **Base layer.** All words are drawn once to an offscreen canvas in the Kumo subtle text color. Each word gets a fixed opacity between 0.18 and 0.45, so the field looks uneven. Each frame copies this layer back with one `drawImage`.
3. **Cursor trail.** Each `pointermove` adds a point with a timestamp. Gaps between moves are filled with a point every 12 px. At most 60 points are kept, and each point lives 1,333 ms.
4. **Glow per letter.** For every trail point within 110 px of a letter, compute the value below. The letter keeps the strongest value from any point. As a point ages, its glow both shrinks and fades, which makes the comet tail.
5. **Smoothing.** Each letter eases toward its target. It brightens with a 50 ms time constant and fades with 90 ms.
6. **Drawing.** Lit letters are drawn on top in `var(--accent)` with `globalAlpha` set to their level.
7. **Fast lookup.** Words are stored in a grid of 110 px cells. Each frame only checks words in the cells around trail points.
8. **Drift.** The canvas wrapper is 10 to 14% larger than the screen and slowly pans with a 48 s CSS animation.

```latex
q = \frac{\text{age}}{1333\,\text{ms}}, \qquad k = \left(1 - \frac{d}{110}\right)^{1 + 5q} \cdot \left(1 - q^2\right)
```

```latex
\text{level} \mathrel{+}= (k - \text{level}) \cdot \left(1 - e^{-\Delta t / \tau}\right), \qquad \tau = 50\,\text{ms rising},\ 90\,\text{ms falling}
```

### Constants

| Constant | Value | Effect |
| --- | --- | --- |
| Influence radius | 110 px | How far the glow reaches |
| Trail point lifetime | 1,333 ms | Length of the tail |
| Max trail points | 60 | Memory cap |
| Interpolation step | 12 px | Smoothness of fast moves |
| Rise time constant | 50 ms | How fast letters light up |
| Fall time constant | 90 ms | How fast letters dim |
| Font | 500, 12 px (11 px below 768 px), monospace | Word size |
| Gaps | 16 px horizontal, 4 px vertical (14 and 3 below 768 px) | Density |
| Base opacity | 0.18 to 0.45 per word | Unevenness of the field |
| Drift | 48 s, ease-in-out, infinite | Slow pan |

### Reference implementation (`components/WordBackground.tsx`)

Use this as the starting point. Keep the constants unless the user asks to tune them.

```tsx
import { useEffect, useRef } from "react";

const R = 110;          // influence radius, px
const R2 = R * R;
const LIFE = 1333;      // trail point lifetime, ms
const MAX_POINTS = 60;
const STEP = 12;        // trail interpolation step, px
const ATTACK = 50;      // ms
const RELEASE = 90;     // ms

type Glyph = { ch: string; x: number; cx: number; level: number };
type Word = { x: number; y: number; h: number; base: number; glyphs: Glyph[] };
type Pt = { x: number; y: number; birth: number };

const hash = (i: number) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };

function readColor(className: string, color?: string) {
  const el = document.createElement("span");
  el.className = className;
  if (color) el.style.color = color;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

export default function WordBackground({ words }: { words: string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || words.length === 0) return;
    const ctx = canvas.getContext("2d")!;
    const base = document.createElement("canvas");
    const bctx = base.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");

    let W = 0, H = 0, font = "", accent = "";
    let grid = new Map<string, Word[]>();
    const trail: Pt[] = [];
    const hot = new Set<Word>();
    let lastPt: Pt | null = null;
    let raf = 0, last = 0, visible = true;

    function layout() {
      W = canvas!.clientWidth; H = canvas!.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      for (const c of [canvas!, base]) { c.width = W * dpr; c.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const md = window.innerWidth >= 768;
      const size = md ? 12 : 11, gapX = md ? 16 : 14, gapY = md ? 4 : 3;
      font = `500 ${size}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.font = font; bctx.font = font;
      ctx.textBaseline = "top"; bctx.textBaseline = "top";
      const lineH = Math.round(size * 1.5) + gapY;
      accent = readColor("", "var(--accent)");
      const baseColor = readColor("text-kumo-subtle");

      const items: Word[] = [];
      grid = new Map(); hot.clear(); trail.length = 0; lastPt = null;
      for (let y = 0, row = 0; y < H; y += lineH, row++) {
        let x = -hash(row) * 60;
        let i = Math.floor(hash(row + 99) * words.length);
        while (x < W) {
          const text = words[i % words.length]; i++;
          const glyphs: Glyph[] = [];
          let gx = x;
          for (const ch of text) {
            const cw = ctx.measureText(ch).width;
            glyphs.push({ ch, x: gx, cx: gx + cw / 2, level: 0 });
            gx += cw;
          }
          const word: Word = { x, y, h: lineH, base: 0.18 + hash(i * 7 + row) * 0.27, glyphs };
          items.push(word);
          const r = Math.floor((y + lineH / 2) / R);
          for (let c = Math.floor(x / R); c <= Math.floor(gx / R); c++) {
            const key = `${r}:${c}`;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key)!.push(word);
          }
          x = gx + gapX;
        }
      }

      bctx.clearRect(0, 0, W, H);
      bctx.fillStyle = baseColor;
      for (const w of items) {
        bctx.globalAlpha = w.base;
        for (const g of w.glyphs) bctx.fillText(g.ch, g.x, w.y);
      }
      bctx.globalAlpha = 1;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(base, 0, 0, W, H);
    }

    function frame(now: number) {
      const dt = Math.min(64, last ? now - last : 16);
      last = now;
      while (trail.length && now - trail[0].birth >= LIFE) trail.shift();

      for (const p of trail) {
        const r0 = Math.floor(p.y / R), c0 = Math.floor(p.x / R);
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++)
            grid.get(`${r0 + dr}:${c0 + dc}`)?.forEach((w) => hot.add(w));
      }

      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(base, 0, 0, W, H);
      ctx.fillStyle = accent;
      for (const w of hot) {
        const cy = w.y + w.h / 2;
        let maxLevel = 0;
        for (const g of w.glyphs) {
          let k = 0;
          for (const p of trail) {
            const dx = g.cx - p.x, dy = cy - p.y, d2 = dx * dx + dy * dy;
            if (d2 >= R2) continue;
            const q = (now - p.birth) / LIFE;
            k = Math.max(k, (1 - Math.sqrt(d2) / R) ** (1 + q * 5) * (1 - q * q));
          }
          const tau = k > g.level ? ATTACK : RELEASE;
          g.level += (k - g.level) * (1 - Math.exp(-dt / tau));
          maxLevel = Math.max(maxLevel, g.level);
          if (g.level > 0.001) { ctx.globalAlpha = g.level; ctx.fillText(g.ch, g.x, w.y); }
        }
        if (maxLevel <= 0.001) { w.glyphs.forEach((g) => (g.level = 0)); hot.delete(w); }
      }
      ctx.globalAlpha = 1;

      if (trail.length || hot.size) raf = requestAnimationFrame(frame);
      else { raf = 0; last = 0; }       // idle: stop the loop
    }

    const start = () => { if (!raf) raf = requestAnimationFrame(frame); };

    function onMove(e: PointerEvent) {
      if (reduce.matches || !visible) return;
      const rect = canvas!.getBoundingClientRect();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top, birth: performance.now() };
      if (lastPt) {
        const n = Math.min(MAX_POINTS, Math.floor(Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) / STEP));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          trail.push({
            x: lastPt.x + (pt.x - lastPt.x) * t,
            y: lastPt.y + (pt.y - lastPt.y) * t,
            birth: lastPt.birth + (pt.birth - lastPt.birth) * t,
          });
        }
      }
      trail.push(pt);
      if (trail.length > MAX_POINTS) trail.splice(0, trail.length - MAX_POINTS);
      lastPt = pt;
      start();
    }
    const onLeave = () => { lastPt = null; };
    const onVisibility = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0; } };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    io.observe(canvas);
    const mo = new MutationObserver(layout);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "data-theme", "class"] });
    document.fonts?.ready.then(layout);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [words]);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -inset-x-[10%] -inset-y-[14%] animate-[word-drift_48s_ease-in-out_infinite] will-change-transform motion-reduce:animate-none">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </div>
  );
}
```

### Rules

- The canvas is decorative: keep `aria-hidden="true"` and `pointer-events-none`, so the form stays fully clickable and screen readers skip the words.
- Listen for `pointermove` on `window`, because the form sits above the canvas.
- Honor `prefers-reduced-motion`: no glow and no drift.
- Stop the animation loop when nothing is lit, when the tab is hidden, and when the canvas is off-screen. CPU should be near zero when the mouse is still.
- Redo the layout on resize, font load and theme change, so letters stay sharp and colors match.
- Touch devices get the static field only. Do not react to taps.
- Pass `WORDS` from `data/words.ts`. Memoize the array (define it at module level) so the effect does not re-run on every render.
- After building, test with the browser's performance panel. Moving the mouse continuously should hold 60 fps on a mid-range laptop.

## Word list

The background shows the names of 57 GUC courses, without their course codes. The supplied list had 66 entries; repeated names (for example several "Advanced Computer Lab" entries) appear once.

```ts
// src/data/words.ts
export const WORDS: string[] = [
  "Analysis and Design of Algorithms",
  "Computer and Network Security",
  "Advanced Computer Lab",
  "Compiler",
  "Fuzzy Logic Control & Hybrid Systems",
  "Neural Networks",
  "Pattern Recognition & Data Mining",
  "Introduction to Computer Science",
  "Introduction to Computer Programming",
  "Data Structures and Algorithms",
  "Computer Programming Lab",
  "Concepts of Programming languages",
  "Introduction to Networks",
  "Data Bases I",
  "Theory of Computation",
  "Introduction to Communication Networks",
  "Computer System Architecture",
  "Operating Systems",
  "Software Engineering",
  "Data Bases II",
  "Digital System Design",
  "Embedded Systems",
  "Introduction to Artificial Intelligence",
  "Introduction To Robotics",
  "Mobile and Pervasive Computing",
  "Constraint Programming",
  "Knowledge Representation and Reasoning",
  "Human Computer Interaction",
  "Sensor Networks",
  "Introduction to Computer Science I",
  "Introduction to Computer Science II",
  "Computer Organization and System Programming",
  "Introduction to Computer Science for Pharmacy & Biotechnology students",
  "Image Processing",
  "Advanced Media Lab",
  "Audio and Acoustics",
  "Introduction to Media Engineering",
  "Computer Graphics",
  "Web Technologies and Usability",
  "Media and Network lab",
  "Visualization and Animation",
  "Video and Audio Technology",
  "Multimedia & Networking",
  "Computer Vision",
  "Advanced Video Processing",
  "Data Mining",
  "Mathematics & Statistics I",
  "Maths",
  "Mathematics for Business Informatics I",
  "Mathematics & Statistics II",
  "Mathematics I",
  "Mathematics for Business Informatics II",
  "Mathematics and Numerical Computations for Civil Engineering",
  "Mathematics for Business Informatics III",
  "Mathematics for Business Informatics IV",
  "Physics",
  "Physics II",
];
```

Rules for the list:

- Show each course name exactly as written, including its capitalization and "&". Do not show course codes.
- Long names are fine, because the layout measures every entry. Spaces inside a name are drawn as normal gaps.
- Keep entries unique. To add a course later, append its name to the array.

**Source:** the GUC course catalog list supplied by the user.

## Branding and acceptance

Kumo is MIT-licensed, so its code can be used freely. Cloudflare's brand cannot.

- Do not use Kumo's `CloudflareLogo` component, the Cloudflare name or the Cloudflare cloud mark anywhere.
- Use the app's existing name and logo wherever this spec says `[APP NAME]`.
- Keep the accent in one place (`--accent` and `--color-kumo-brand` in the global CSS), so it can be changed later.

### Done when

- [ ] The work is on the `ui/kumo-auth` branch, and the user got the survey summary before edits began.
- [ ] `git diff` shows no changes to backend code, API calls, auth context or store, routes or validation rules.
- [ ] Install finishes with no peer-dependency errors, and no existing package versions changed.
- [ ] The project's build and type check (if any) pass with zero errors.
- [ ] Every auth screen renders in the new dark Kumo layout.
- [ ] Every Kumo component is used with props confirmed through `npx @cloudflare/kumo doc`.
- [ ] No raw Tailwind colors and no `dark:` variants appear in the changed files.
- [ ] Other pages of the site look the same as before (spot-check a few).
- [ ] The primary button uses the orange accent, or the user was told the token override did not work.
- [ ] Against the real backend: login with valid details succeeds and redirects as before; wrong details show the server's error in the Banner; signup (and OTP, if present) still completes.
- [ ] Validation errors show under the right fields.
- [ ] Letters near the cursor glow orange, leave a short trail and fade within about 1.5 s.
- [ ] The form is fully clickable and keyboard-usable over the background.
- [ ] With reduced motion turned on, there is no glow and no drift.
- [ ] The animation loop stops when the mouse is still (check the performance panel).
- [ ] The layout works at 375 px wide with no horizontal scroll.

When finished, report to the user: the commands run, the files created, whether the brand-color override worked, and anything you could not verify.

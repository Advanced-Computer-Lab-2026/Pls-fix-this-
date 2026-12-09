# Thinking Orbs: Research Report for a Claude Code Integration Guide and Library Docs

"Thinking Orbs" is a real library, but two separate, unrelated React projects use the name, so the guide has to pick one explicitly. The original and by far the most widely used is **`thinking-orbs`** by Jakub Antalik (npm `thinking-orbs`, v0.3.2, MIT, docs at libraries.dev/orbs).\[1\] The newer one is **`@yogesharc/thinking-orbs`** by Yogesh (v0.1.2, MIT, site thinkingorbs.com).\[2\]\[3\] Both are dotted-sphere "agent status" indicators for AI chat UIs. My recommendation: document and integrate Jakub Antalik's `thinking-orbs` as the default. Switch to Yogesh's package only if you need brand colours, arbitrary pixel sizes, a vanilla-JS/SVG build, or a shadcn copy-paste install.

## TL;DR

- **Two libraries share the name.** `thinking-orbs` (Jakub Antalik; repo Jakubantalik/thinking-orbs, now maintained in the Jakubantalik/Libraries.dev monorepo) draws nine monochrome dotted-orb states on a 2D canvas, with `<ThinkingOrb state size theme speed paused />`. `@yogesharc/thinking-orbs` (thinkingorbs.com) draws nine SVG states with 23 variants, 5 shapes and 8 render styles, using `<Orb state variant size … />`, and tints via `currentColor`.
- **Install:** `npm install thinking-orbs` (peer: React ≥18; zero runtime deps; SSR-safe but needs a `"use client"` boundary in the Next.js App Router), or `npm i @yogesharc/thinking-orbs` / `npx shadcn@latest add https://thinkingorbs.com/r/orb.json`. No CSS imports, Tailwind config or providers are required by either.
- **Main open question:** the official `thinking-orbs` README documents only sizes `20 | 64` and props `state/size/theme/speed/paused/aria-label`. Downstream projects that wrap v0.3.2 say otherwise. PhylaTech/dash-loading-components PR #38 says "Upstream has three designs (64, 32, 20; the 32 is interpolated and untuned) and throws on any other size", and reports a `color` prop taking "#rgb, #rrggbb or rgb()". juspay/svelte-ui-components PR #647 and sonny914/new PR #15 also list 64/32/20 plus `dots` and `dotSize`. Claude Code should treat the README API as the guaranteed baseline and check `node_modules/thinking-orbs/dist/*.d.ts` before using anything beyond it.

## Key Findings

### 1. Identity: which "Thinking Orbs" is which

| | **thinking-orbs** (recommended default) | **@yogesharc/thinking-orbs** |
|---|---|---|
| Author | Jakub Antalik (with Alexandr Brinza credited for Orbs) | Yogesh (yogesharc) |
| Docs / demo | libraries.dev/orbs (old demo orbs.jakubantalik.com now redirects: "Thinking orbs has moved to a new home") | thinkingorbs.com, playground at thinkingorbs.com/playground, llms.txt at thinkingorbs.com/llms.txt |
| Repo | github.com/Jakubantalik/thinking-orbs (original); npm now points to github.com/Jakubantalik/Libraries.dev (packages/thinking-orbs) | github.com/yogesharc/thinking-orbs (packages/thinkingorbs = npm package; apps/web = site + shadcn registry) |
| Registry | npm `thinking-orbs` (ESM + CJS, built-in TS types) | npm `@yogesharc/thinking-orbs`; SwiftUI via SPM; Android via JitPack `com.github.yogesharc:thinking-orbs:0.1.3` |
| Latest version | 0.3.2 (6 versions published; 0 dependencies) | 0.1.2 on npm/jsDelivr (first published 2026-09-30, last publish 2026-10-15 per a third-party audit) |
| License | MIT © Jakub Antalik | MIT |
| Rendering | Plain 2D `<canvas>` arcs, no WebGL, no filters | SVG + requestAnimationFrame, no dependencies, "3.8 KB gzipped" (vendor claim) |
| Popularity | Original repo: 4.2k GitHub stars, 333 forks and 5 tags per a recent GitHub search snippet (3.7k / 305 when I fetched it); 36 npm dependents | 14 stars at time of fetch (a later snippet showed 106); very new |
| Colour | Strictly monochrome (auto dark/light) per README | Draws in `currentColor`, so any colour works |

Timeline for `thinking-orbs`: initial commit Jul 20, 2026.\[4\] v0.2.0 added the `connecting`, `weaving` and `breathing` states (README commit Aug 3, 2026). v0.3.0 "Split geometry from painting; add thinking-orbs/engine" and v0.3.1 "Drop the spurious react-dom peer dependency" are both dated Aug 11, 2026.\[4\] PhylaTech/dash-loading-components issue #34 records "last publish 0.3.2 on 2026-09-22, repo pushed 2026-10-02". The original repo has 17 commits, 13 open issues and 11 open PRs.\[4\] Development has moved into the Libraries.dev monorepo, which bundles it with sibling packages (border-beam, liquid-gooey, voice-glow, bot-avatars, metal-fx, img-fx).\[5\]\[6\]

**Why `thinking-orbs` is the better default:** it owns the unscoped npm name, it is the project that "thinking orbs" usually refers to (dozens of ports and forks credit "thinking-orbs by Jakub Antalik"), it has an order of magnitude more adoption, and its maintainer ships an official agent skill.\[7\]\[8\]\[9\]\[10\]\[11\] Yogesh's package is more flexible but pre-1.0 and only weeks old.\[12\]

**Other similarly named projects (not the target library):**
- **Ports of Jakub's library:** `expo-thinking-orbs` (React Native/Expo, Skia + Reanimated, six states plus a `VoiceOrb`); `flutter_thinking_orbs` (iamEtornam) and other Flutter ports; `thinking-orbs-vue` (watermeko, Vue 3, any size 12–256px); `svelte-thinking-orbs` (Svelte 5, v0.1.0); `thinking-orbs-universal` (Vue 3/React/Web Components/vanilla, v1.1.0); SwiftUI ports `haplollc/ThinkingOrbs` and `persuara/ThinkingOrbKit`; `@beastjs/thinking-orbs`; `pi-thinking-orbs` (terminal); gpui/Rust ports.\[7\]\[8\]\[9\]\[10\]\[13\]\[14\]\[15\]\[16\]\[17\]\[18\]\[19\]\[20\]
- **`Yigitali97/ThinkingOrbs`:** an unrelated set of 14 React orb components (AssistantOrb, VoiceOrb, StatusOrb, TokenOrb…) driven by audio/token data.\[21\]
- **Voice "AI orbs"** (a different category): ElevenLabs UI `Orb` (Three.js/WebGL, `agentState: null | "thinking" | "listening" | "talking"`, `colors`, `seed`) and `orb-ui` (voice-agent orb with adapters for Vapi, ElevenLabs, LiveKit, Pipecat, OpenAI Realtime, Gemini Live; states idle/connecting/listening/thinking/speaking/error).\[22\]\[23\]

### 2. Supported frameworks and requirements

**thinking-orbs (Jakub Antalik)**
- **Official:** React (web). The README says React 18+. The v0.3.1 commit dropped the `react-dom` peer dependency, and a third-party audit reports `react >=18.0.0` as the only peer (admits React 19), with zero runtime dependencies.\[24\] The older MengTo skill still lists react and react-dom ≥18 as peers, which reflects pre-0.3.1 packaging.\[4\]\[25\]\[26\]\[27\]
- **Engine subpath:** `thinking-orbs/engine` (since 0.3.0) exposes the framework-free geometry/painter, which several projects vendor for non-React use.\[4\]\[8\]\[24\]\[25\]
- **React Native:** `thinking-orbs-native` lives in the monorepo at `packages/thinking-orbs/ports/react-native/thinking-orbs-native` and "is not on npm yet". It needs `@shopify/react-native-skia` and `react-native-reanimated`, and Expo requires `expo run:ios` / `run:android`.\[28\]
- **SwiftUI:** SPM `.package(url: "https://github.com/Jakubantalik/Libraries.dev", branch: "main")`, product `ThinkingOrbsKit`; usage `ThinkingOrb(state: .searching, size: .px64)`.\[28\]
- **SSR / Next.js:** "SSR-safe — the canvas paints only on the client, after the theme has resolved." In the App Router, import it from a `"use client"` component.\[4\]\[26\]
- **Not required:** Tailwind, Framer Motion, three.js, WebGL, CSS imports, providers.

**@yogesharc/thinking-orbs (Yogesh)**
- **React:** react ≥18, marked optional (per a third-party audit). Also `@yogesharc/thinking-orbs/vanilla` (`mountOrb`, needs nothing).\[12\]
- **Native:** SwiftUI (iOS 17 / macOS 14) and Jetpack Compose (Android 5 / API 21+). Shapes and renders are web-only.\[29\]
- **Tailwind:** optional; the docs tint via `text-*` classes.\[29\]

### 3. Installation

**thinking-orbs**
```bash
npm install thinking-orbs
# pnpm add thinking-orbs | yarn add thinking-orbs | bun add thinking-orbs
```
```tsx
import { ThinkingOrb } from 'thinking-orbs';
<ThinkingOrb state="searching" size={64} />
```
No CSS, config or provider steps. A CDN listing exists on jsDelivr (ESM/CJS), but there is no documented `<script>` tag or UMD build from the author.\[30\] The author also publishes an agent skill: `npx skills add Jakubantalik/Libraries.dev`, which works with Claude Code and others and provides `libraries reveal`, `libraries review` and `libraries apply thinking-orbs` commands.\[11\]

**@yogesharc/thinking-orbs**
```bash
npm i @yogesharc/thinking-orbs
# or: pnpm add / yarn add / bun add @yogesharc/thinking-orbs
# or copy source (lands in components/, import from "@/components/orb"):
npx shadcn@latest add https://thinkingorbs.com/r/orb.json
# optional extras via shadcn:
#   https://thinkingorbs.com/r/orb-shapes.json
#   https://thinkingorbs.com/r/orb-renders.json
```

### 4. API reference

#### thinking-orbs: `<ThinkingOrb />` (confirmed by the official README)

| Prop | Type | Default | Description |
|---|---|---|---|
| `state` | `OrbState` | not stated in README (ports use `"working"`) | One of the nine animations (see §5) |
| `size` | `OrbSize`: `20 \| 64` documented | not stated in README (ports use `64`) | Two tuned presets, "separate designs, not a scale factor": `64` = chat-avatar scale, `20` = inline-text scale |
| `theme` | `OrbTheme`: `"auto" \| "dark" \| "light"` | `"auto"` | `dark` = light dots for dark backgrounds; `light` = dark dots for light backgrounds |
| `speed` | `number` | `1` (multiplier) | "multiplier on the preset's baked speed" |
| `paused` | `boolean` | `false` | Freeze on the current frame |
| `aria-label` | `string` | per-state default (e.g. "Searching…") | Overrides the default label |
| …rest | canvas props | — | "All other `<canvas>` props (`className`, `style`, `data-*`, …) pass through" |

**Exported types (per the MengTo skill):** `ThinkingOrbProps`, `OrbState`, `OrbSize`, `OrbTheme`.\[26\]

**Low-level exports (per the MengTo skill, which describes an earlier version):** `MODE_DRAWS`, `resolvePreset(state, size)` → `{ mode, speed, opts }`, and `STATE_TO_MODE`.\[13\] Example: `drawFrame(ctx, 64, (performance.now()/1000)*speed, true /* light ink */, opts)`. The skill imports these from the package root.\[27\] Since 0.3.0 the geometry lives in `thinking-orbs/engine`, and one downstream project names `MODE_FRAMES` and `resolvePreset` as the engine's exports.\[31\] Confirm the exact names against the installed `.d.ts`.

**Unverified 0.3.2 additions:** downstream projects that wrap or port v0.3.2 describe a larger API. PhylaTech/dash-loading-components PR #38 says "Upstream has three designs (64, 32, 20; the 32 is interpolated and untuned) and throws on any other size", and reports a `color` prop that accepts "#rgb, #rrggbb or rgb()". juspay/svelte-ui-components PR #647 and sonny914/new PR #15 also list the 64/32/20 presets with `speed`, `dots` and `dotSize`, and sonny914/new adds `opts` and `label`. A separate audit says the package is tree-shakable (`sideEffects: false`). None of this is in the official README or npm description, which both still say "two sizes". It is plausible but should be treated as unconfirmed.

**Defaults that are not documented:** the README never states the default `state` or `size`. Always pass both explicitly.

#### @yogesharc/thinking-orbs: `<Orb />` (confirmed by thinkingorbs.com/llms.txt)

All props are optional.

| Prop | Type | Default | Description |
|---|---|---|---|
| `state` | `OrbState` | `"idle"` | What the agent is doing (`base` is the legacy alias of `idle`) |
| `variant` | `OrbVariant` | `"default"` | Which look of that state |
| `size` | `number` | `20` | Width and height in px (any size) |
| `speed` | `number` | `1` | Speed multiplier |
| `shape` | `OrbShape` | — | From `@yogesharc/thinking-orbs/shapes` |
| `render` | `OrbRender` | — | From `@yogesharc/thinking-orbs/renders` |
| `density` | `number` | `1` | Dot count multiplier |
| `dotSize` | `number` | `1` | Dot size multiplier |
| `tilt` | `number` | `20` | Viewing angle from above, in degrees |
| `direction` | `OrbDirection` | — | Where `using` clicks / which way `scroll` goes |
| `paused` | `boolean` | `false` | Freezes the animation (React only) |
| `label` | `string` | — | Name for screen readers |
| `className` | `string` | — | Tint with `text-*` classes (React only) |

- **Vanilla:** `mountOrb(svgElement, { state, label, … })` returns `{ pause(), play(), destroy() }` and takes its colour from the SVG's CSS `color`.\[29\]
- **Shapes:** `cube`, `octahedron`, `tetrahedron`, `torus`, plus the default sphere (5 total).\[29\]
- **Renders:** `dashes`, `squares`, `crosses`, `mesh`, `halftone`, `lines`, `verticalLines`, plus the default dots (8 total).\[29\]
- **Custom shapes and renders:** an `OrbShape` is `{ points(count, look) }` returning [x,y,z] points inside the unit sphere. An `OrbRender`'s `mount` creates SVG elements and returns `dot(i, x, y, r, a, dx, dy)`. Define both outside the component.\[29\]
- **SwiftUI and Compose:** same options as typed parameters. Compose adds `modifier` and `color` (default `LocalContentColor.current`).\[29\]

### 5. Variants and presets

**thinking-orbs: nine states**

| State | Animation (README) | Internal mode | Suggested use (MengTo skill) |
|---|---|---|---|
| `working` | particles on tilted orbits | `orbits` | generic tool execution / multi-step work |
| `searching` | a scan meridian sweeps a dotted globe | `globe` | retrieval, web/file search |
| `solving` | bands scramble, then click back solved | `rubik` | reasoning, analysis, planning |
| `listening` | a waveform rolls through the rings | `wave` | microphone / speech capture |
| `connecting` | a constellation wires itself | — | (added v0.2.0) |
| `weaving` | three strands plait around the sphere | — | (added v0.2.0) |
| `composing` | an undulating multi-band sash | `ribbon` | writing / generating text |
| `breathing` | a ring slowly morphing | — | (added v0.2.0); idle thinking, waiting on a model |
| `shaping` | dotted outline: circle → triangle → square | `morph` | creating images, layouts, artifacts |

**@yogesharc/thinking-orbs: nine states and 23 variants**
- **`working`** (busy, running a tool): `default`, `gyro`\[29\]
- **`reasoning`** (thinking): `default`, `twins`\[29\]
- **`searching`**: `default`, `lighthouse`\[29\]
- **`background`** (background tasks, e.g. a dev server): `default`, `spiral`\[29\]
- **`using`** (using a browser or computer): `default` (arrow clicks; honours `direction`), `tap`, `scroll`, `type`, `zoom`, `snap`, `record`\[12\]\[29\]
- **`retrying`**: `default`, `surge`\[29\]
- **`compacting`** (compacting the context window): `default`, `squeeze`, `fuse`\[29\]
- **`waiting`** (usage-limit reset): `default`\[29\]
- **`idle`** (alias `base`): `default`, `blink`\[29\]

Earlier marketing copy said "8 states, 15 variants". The current README says 9 states and 23 variants.\[32\]\[33\]

### 6. Theming, customisation and accessibility

**thinking-orbs**
- **Theme:** strictly monochrome. `theme="auto"` resolves, live, from (1) an ancestor `data-theme="dark|light"` or `dark`/`light` class, watched via `MutationObserver` (so it works with Tailwind/shadcn dark mode), then (2) `prefers-color-scheme`.\[4\]\[34\] The canvas is transparent, so check contrast against the actual surface.\[27\]
- **No colour, gradient or CSS-variable API is documented.** The MengTo skill says: "Brand color requested: the public API is monochrome; choose another loader or make an intentional library fork".\[27\] See §4 for the unverified `color` prop.
- **Size:** use only `20` or `64` (do not CSS-scale the canvas). The guidance is to size the wrapper instead.\[27\]
- **Speed:** keep `speed` around 0.75–1.25. Use `paused`, not `speed={0}`, to freeze.\[27\]
- **Reduced motion:** `prefers-reduced-motion: reduce` renders a static representative frame and still follows the live theme.\[4\]\[8\]
- **Accessibility:** `role="img"` with a per-state `aria-label` by default. If visible text already announces the status, wrap it in `role="status" aria-live="polite"` and put `aria-hidden="true"` on the orb, so the status is announced once.\[4\]\[27\]

**@yogesharc/thinking-orbs**
- **Colour:** draws in `currentColor` (`className="text-blue-500"`, or CSS `color` for vanilla). SwiftUI uses `.foregroundStyle`; Compose uses the `color` param.\[29\]
- **Reduced motion:** "With reduced motion it holds still." SwiftUI honours Reduce Motion and Compose honours system animation settings.\[29\]
- **Accessibility:** the `label` prop is the screen-reader name. In Compose, without a label the orb is hidden from TalkBack.\[35\]

### 7. Usage patterns for chat UIs

Official sources give basic usage and a phase-mapping pattern. I found **no official Vercel AI SDK example** for either library; the AI SDK snippet below is my synthesis. It uses the `useChat` statuses defined in the AI SDK chatbot docs (ai-sdk.dev/docs/ai-sdk-ui/chatbot):
- `submitted`: "The message has been sent to the API and we're awaiting the start of the response stream."
- `streaming`: "The response is actively streaming in from the API."
- `ready`: "The full response has been received and processed."
- `error`: "An error occurred during the API request."

**Inline status (Yogesh, official):**
```tsx
import { Orb } from "@yogesharc/thinking-orbs";
<span className="flex items-center gap-2 text-sm"><Orb state="reasoning" /> Thinking</span>
```

**Phase mapping (thinking-orbs, from the MengTo skill):**
```tsx
import { ThinkingOrb, type OrbState } from "thinking-orbs";
const ORB_BY_PHASE: Partial<Record<AgentPhase, OrbState>> = {
  retrieving: "searching", reasoning: "solving", writing: "composing", creating: "shaping",
};
// render nothing on done / error / idle
```

**Vercel AI SDK v5 `useChat` (synthesised; not from either library's docs):**
```tsx
"use client";
import { useChat } from "@ai-sdk/react";
import { ThinkingOrb } from "thinking-orbs";

export function Chat() {
  const { messages, sendMessage, status } = useChat();
  return (
    <>
      {/* …messages… */}
      {status === "submitted" && (
        <div role="status" aria-live="polite" className="flex items-center gap-2">
          <ThinkingOrb state="solving" size={20} aria-hidden="true" />
          <span>Thinking…</span>
        </div>
      )}
    </>
  );
}
```
Show the orb while `status === "submitted"` (sent, no tokens yet).\[36\]\[37\] Remove it, or switch to `composing`, once `status === "streaming"` begins. Remove it on `ready` / `error`. With Yogesh's package you can map tool-call parts to `searching` / `using` / `working`, and use `compacting` when context is summarised. The Libraries.dev skill's own rule is: under 2 s of waiting show nothing; at 2 s or more show a thinking orb beside a text label.\[38\]

### 8. Performance, browser support and known issues

- **thinking-orbs:** plain Canvas 2D arcs, no `ctx.filter`, SVG filters or WebGL, so it "works identically in Chrome, Safari and Firefox".\[13\] Device-pixel-ratio is capped at 2. There is one rAF loop per visible instance, with a shared `performance.now()` clock so orbs stay in phase. Each instance auto-pauses offscreen (`IntersectionObserver`) and in hidden tabs.\[4\]\[27\] The Libraries.dev skill classes it as "light" compared with its WebGL siblings.\[38\]
- **Bundle size:** reactlibraryhub.vercel.app lists "Bundle size: ~25 kB", and a vendored copy of the UMD build measured 34.8 KB / 11.2 KB gzip. A project that vendored only the 0.3.2 engine measured 2.9 kB added to its entry chunk. Yogesh claims 3.8 KB gzipped for his package.\[39\]
- **Download stats are suspect.** Reported weekly downloads for `thinking-orbs` keep climbing across sources:
  - reactlibraryhub.vercel.app: "Weekly downloads: 743k"
  - PhylaTech issue #34: "about 797k npm downloads in the week of 2026-09-28 to 2026-10-04"
  - npm page snippet: "Weekly Downloads 1,242,847"
  - trendoday.com: "Downloads (last 7 days) 1,513,676"

  These are hard to square with 36 dependents. Treat them as unverified and possibly inflated by automated or CI traffic.
- **Limitations (thinking-orbs):** monochrome only (officially); fixed preset sizes; indeterminate only (no progress %); React Native port not on npm; no official changelog or GitHub Releases page found, so version history comes from commit messages.\[27\]\[28\]
- **Limitations (Yogesh):** "Not every state suits every shape or render"; shapes and renders are web-only; pre-1.0, so pin the version.\[12\]\[29\]
- **Open issues:** 13 open issues and 11 PRs on the original repo.\[4\] I did not review individual issues.

### 9. Alternatives

- **ElevenLabs UI `Orb`:** Three.js/WebGL, gradient colours, audio-reactive; best for voice agents.\[22\]
- **`orb-ui`:** voice-agent orb with provider adapters.\[23\]
- **Vercel AI Elements `Loader` / Shimmer:** a plain spinner tied to `useChat` status.\[37\]\[40\]
- **`Yigitali97/ThinkingOrbs`:** data-driven React orbs with a colour language.\[21\]
- **Ports of thinking-orbs:** for Vue, Svelte, Flutter, React Native/Expo and Web Components (`thinking-orbs-universal`) if the project is not React.\[9\]\[13\]\[15\]\[18\]\[19\]

## Recommendations

1. **Default to `thinking-orbs` (Jakub Antalik) in both Markdown files**, and add a clearly separated "Alternative: @yogesharc/thinking-orbs" section. Tell Claude Code to check `package.json` first: if either package is already installed, use that one.
2. **Integration steps for Claude Code:**
   - detect the package manager;
   - install `thinking-orbs`;
   - confirm React ≥18;
   - in Next.js App Router, create a `"use client"` wrapper (e.g. `components/agent-status.tsx`);
   - map real app phases or `useChat` status to states;
   - use `size={20}` inline and `64` for avatar or empty states;
   - keep `theme="auto"`;
   - use a single `role="status"` announcement;
   - remove the orb on completion or error;
   - verify with typecheck/build, reduced motion, dark/light toggling and offscreen pause.
3. **Do not use unverified props** (`color`, `size={32}`, `dots`, `opts`, `label`) unless Claude Code first confirms them in `node_modules/thinking-orbs/dist/*.d.ts`. Write the docs to the README baseline and add a "may exist in 0.3.2+" note.
4. **If the user needs brand colours or arbitrary sizes**, recommend `@yogesharc/thinking-orbs` (via `currentColor`) rather than hacking the canvas library.
5. **Pin exact versions** (`thinking-orbs@0.3.2`, `@yogesharc/thinking-orbs@0.1.2`). Both are pre-1.0 and have changed state counts and peer deps between minors.

## Caveats

- **Version facts are partly secondary.** The npm page could not be fetched directly. The version number (0.3.2) is confirmed by npm search snippets and jsDelivr. The 0.3.2 publish date comes from a third-party record (PhylaTech issue #34: "last publish 0.3.2 on 2026-09-22, repo pushed 2026-10-02"), and so does the exact peer-dependency string.
- **The README may lag the code.** The official README describes two sizes and no colour prop. Projects that wrap 0.3.2 disagree: PhylaTech/dash-loading-components PR #38 reports "three designs (64, 32, 20; the 32 is interpolated and untuned)" and a `color` prop taking "#rgb, #rrggbb or rgb()". I could not read the package's `.d.ts` to settle this.
- **Some sources are out of date.** The MengTo skill describes six states and react-dom as a peer (pre-0.2.0 / pre-0.3.1), and its root-level `MODE_DRAWS` export may have moved to `thinking-orbs/engine`.\[27\]
- **Star and download counts vary by source and date.** `thinking-orbs` shows 2.7k–4.2k stars depending on source; the latest GitHub snippet shows "Star 4.2k" and "Fork 333". Yogesh's repo shows 14–106. Weekly download figures range from 743k to 1,513,676 and are unverified.
- **The AI SDK example is synthesised.** It applies documented `useChat` statuses to the libraries' documented props. Neither library publishes an official AI SDK integration.

## Sources

1. [thinking-orbs - npm](https://www.npmjs.com/package/thinking-orbs)
2. [Thinking Orbs - Animated AI Status Indicator Components](https://www.everydev.ai/tools/thinking-orbs)
3. [@yogesharc/thinking-orbs CDN by jsDelivr - A CDN for npm and GitHub](https://www.jsdelivr.com/package/npm/@yogesharc/thinking-orbs)
4. [GitHub - Jakubantalik/thinking-orbs: Dotted thought-orb loading indicators for AI & agent UIs, 9 tuned types, two sizes, auto dark/light · GitHub](https://github.com/Jakubantalik/thinking-orbs)
5. [GitHub - Jakubantalik/Libraries.dev: Libraries and models for next-gen UI · GitHub](https://github.com/Jakubantalik/Libraries.dev)
6. [Libraries.dev/README.md at main · Jakubantalik/Libraries.dev · GitHub](https://github.com/Jakubantalik/Libraries.dev/blob/main/README.md)
7. [GitHub - persuara/ThinkingOrbKit: Dotted, depth-shaded 3D "thinking" indicators for SwiftUI. Nine animated states drawn with Canvas. No assets or dependencies. · GitHub](https://github.com/persuara/ThinkingOrbKit)
8. [Thinking orbs — bezel, a component library for gpui](https://bezel.gallery/docs/agent-orbs/)
9. [GitHub - iamEtornam/thinking-orbs: Dotted thought-orb loading indicators for AI & agent UIs. Six hand-tuned animated states, monochrome and theme-aware, drawn with plain Canvas circles — no shaders, no filters, no image assets, so they render identically everywhere and stay cheap on low-end devices. · GitHub](https://github.com/iamEtornam/thinking-orbs)
10. [GitHub - haplollc/ThinkingOrbs: Dotted, honestly-3D loading indicators for AI and agent interfaces in SwiftUI. Nine hand-tuned designs, two tuned sizes. · GitHub](https://github.com/haplollc/ThinkingOrbs)
11. [Agent skill for Claude Code, Cursor and Codex](https://libraries.dev/skill)
12. [Wrap @yogesharc/thinking-orbs: tintable SVG agent-status orbs with 23 variants, 5 shapes and 8 render styles · Issue #47 · PhylaTech/dash-loading-components · GitHub](https://github.com/PhylaTech/dash-loading-components/issues/47)
13. [GitHub - liTao-leven/thinking-orbs-flutter: Dotted thought-orb loading indicators for AI & agent UIs — Flutter port of thinking-orbs · GitHub](https://github.com/liTao-leven/thinking-orbs-flutter)
14. [GitHub - ianSurii/thinking-orbs-flutter · GitHub](https://github.com/ianSurii/thinking-orbs-flutter)
15. [GitHub - mahdidavoodi7/expo-thinking-orbs: AI thinking indicators and a voice-agent orb for React Native and Expo. Six dotted loading animations plus an audio-reactive voice orb, on the UI thread with Skia + Reanimated. Port of Jakub Antalik's thinking-orbs. · GitHub](https://github.com/mahdidavoodi7/expo-thinking-orbs)
16. [GitHub - beastjs/thinking-orbs: Dotted thought-orb loading indicators for AI & agent UIs, 9 tuned types, two sizes, auto dark/light · GitHub](https://github.com/beastjs/thinking-orbs)
17. [GitHub - watermeko/thinking-orbs-vue: Vue 3 port of thinking-orbs — nine dotted thought-orb loading states for AI & agent UIs, rendered on a plain 2D canvas · GitHub](https://github.com/watermeko/thinking-orbs-vue)
18. [thinking-orbs-universal CDN by jsDelivr - A CDN for npm and GitHub](https://www.jsdelivr.com/package/npm/thinking-orbs-universal)
19. [svelte-thinking-orbs CDN by jsDelivr - A CDN for npm and GitHub](https://www.jsdelivr.com/package/npm/svelte-thinking-orbs)
20. [pi-thinking-orbs · Packages · Pi](https://pi.dev/packages/pi-thinking-orbs)
21. [GitHub - Yigitali97/ThinkingOrbs: Animated orb components for AI interfaces: 14 React components that show what an assistant is doing, driven by real audio, tokens, tool calls, sources and progress. · GitHub](https://github.com/Yigitali97/ThinkingOrbs)
22. [Orb](https://ui.elevenlabs.io/docs/components/orb)
23. [Orb UI Docs](https://orb-ui.com/docs)
24. [Thinking orbs: dotted-globe and waveform busy states by zkWizard · Pull Request #1138 · zkWizard/RoamingEye · GitHub](https://github.com/zkWizard/RoamingEye/pull/1138)
25. [Wrap thinking-orbs: nine dotted-globe canvas orbs for AI and agent status (working, searching, solving...) · Issue #34 · PhylaTech/dash-loading-components · GitHub](https://github.com/PhylaTech/dash-loading-components/issues/34)
26. [thinking-orbs • Skills • MengTo • Skills • Registry • Tessl](https://tessl.io/registry/skills/github/MengTo/Skills/thinking-orbs)
27. [thinking-orbs Skill - MengTo](https://www.ui-skills.com/skills/mengto/thinking-orbs)
28. [Thinking Orbs: AI thinking indicator for React](https://libraries.dev/orbs)
29. <https://www.thinkingorbs.com/llms.txt>
30. [thinking-orbs CDN by jsDelivr - A CDN for npm and GitHub](https://www.jsdelivr.com/package/npm/thinking-orbs)
31. [GitHub - kvnloo/orbitals: Agent orchestration UI elements and voice lanes: AODL swarm topologies as animated elements, orbiting lanes, blackboard and council on top of any orb library. Framework-free, 8 themes. · GitHub](https://github.com/kvnloo/orbitals)
32. [GitHub - yogesharc/thinking-orbs: A React component library of animated AI agent status orbs. Thinking, searching, compacting and more, built with attention to detail on every state and variant. · GitHub](https://github.com/yogesharc/thinking-orbs)
33. [Thinking Orbs: Animated AI Status Indicator Component Library for React](https://www.producthunt.com/products/thinking-orbs)
34. [libraries.dev · design-infra](https://www.owencoonahan.xyz/design-infra/sources/librariesdev)
35. [Jetpack Compose port of the orbs, via JitPack by yogesharc · Pull Request #1 · yogesharc/thinking-orbs · GitHub](https://github.com/yogesharc/thinking-orbs/pull/1)
36. [AI SDK Chat UI in React: useChat with shadcn Components](https://www.shadcn.io/ui/ai-sdk)
37. [Loader - AI Elements Vue](https://www.ai-elements-vue.com/components/utilities/loader)
38. [Libraries.dev/skills/libraries-dev/SKILL.md at main · Jakubantalik/Libraries.dev · GitHub](https://github.com/Jakubantalik/Libraries.dev/blob/main/skills/libraries-dev/SKILL.md)
39. [Thinking Orbs - AI Status Indicator Components for React](https://www.thinkingorbs.com/)
40. [AI Elements](https://vercel.com/academy/ai-sdk/ai-elements)

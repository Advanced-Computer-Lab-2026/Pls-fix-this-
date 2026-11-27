// Decorative field of GUC course names behind the sign-in card. Letters near the pointer light up in
// the accent colour and leave a short trail. Plain Canvas 2D: one base layer drawn once, then each frame
// redraws only the lit letters, and the loop stops as soon as nothing is lit.
import { useEffect, useRef } from 'react';

const R = 110; // influence radius, px
const R2 = R * R;
const LIFE = 1333; // trail point lifetime, ms
const MAX_POINTS = 60;
const STEP = 12; // trail interpolation step, px
const ATTACK = 50; // ms, how fast letters light up
const RELEASE = 90; // ms, how fast they dim
// Quiet zones: elements marked `data-words-quiet` (text laid over the field) get an invisible margin
// of QUIET_PAD px. The pointer is ignored inside it and the letters in it never light up, so the
// text over them stays readable. Lighting fades back in over QUIET_FEATHER px past the margin.
const QUIET_PAD = 12; // px
const QUIET_FEATHER = 16; // px

// 0 inside any zone, rising to 1 at QUIET_FEATHER px outside the nearest one
function quietFactor(x, y, zones) {
  let f = 1;
  for (const z of zones) {
    const dx = Math.max(z.l - x, 0, x - z.r);
    const dy = Math.max(z.t - y, 0, y - z.b);
    f = Math.min(f, Math.hypot(dx, dy) / QUIET_FEATHER);
    if (f === 0) break;
  }
  return f;
}

// The look of the field. Unlit words are only slightly lighter than the ink page, so they read as
// texture and only the lit letters stand out. `sm` applies below 768 px. The colours come from
// --word-base and --word-lit in auth.css.
const FONT_SIZE = { md: 13, sm: 12 }; // px
const GAP_X = { md: 24, sm: 20 }; // px between course names
const GAP_Y = { md: 4, sm: 3 }; // px between rows
// Opacity of an unlit word, picked per word in [MIN, MAX] and skewed toward MIN, so most words
// are barely there and only a few stand out a little
const BASE_ALPHA_MIN = 0.05;
const BASE_ALPHA_MAX = 0.17;

// Stable pseudo-random number in [0, 1) for an index, so the layout is the same on every visit
const hash = (i) => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

// A colour custom property as the canvas can use it (a var() chain resolved by the browser)
function readColor(host, property) {
  const el = document.createElement('span');
  el.style.color = `var(${property})`;
  host.appendChild(el);
  const value = getComputedStyle(el).color;
  el.remove();
  return value;
}

export function WordBackground({ words }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || words.length === 0) return undefined;
    const ctx = canvas.getContext('2d');
    const base = document.createElement('canvas');
    const bctx = base.getContext('2d');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');

    let W = 0;
    let H = 0;
    let accent = '';
    let grid = new Map();
    const trail = [];
    const hot = new Set();
    let lastPt = null;
    let raf = 0;
    let last = 0;
    let visible = true;
    let disposed = false;

    // The quiet zones in canvas coordinates. Read live, so they follow the drift, resizes and the
    // text's entry animation.
    function quietZones() {
      const c = canvas.getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-words-quiet]'), (el) => {
        const r = el.getBoundingClientRect();
        return {
          l: r.left - c.left - QUIET_PAD,
          t: r.top - c.top - QUIET_PAD,
          r: r.right - c.left + QUIET_PAD,
          b: r.bottom - c.top + QUIET_PAD,
        };
      });
    }
    const inQuiet = (x, y, zones) => zones.some((z) => x >= z.l && x <= z.r && y >= z.t && y <= z.b);

    function layout() {
      if (disposed) return;
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      // Hidden or not laid out yet: nothing to draw (and drawImage refuses a 0-sized canvas)
      if (!W || !H) return;
      const dpr = window.devicePixelRatio || 1;
      for (const c of [canvas, base]) {
        c.width = W * dpr;
        c.height = H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const bp = window.innerWidth >= 768 ? 'md' : 'sm';
      const size = FONT_SIZE[bp];
      const gapX = GAP_X[bp];
      const gapY = GAP_Y[bp];
      // The page's own typeface (set on .auth-words canvas in auth.css)
      const font = `500 ${size}px ${getComputedStyle(canvas).fontFamily}`;
      ctx.font = font;
      bctx.font = font;
      ctx.textBaseline = 'top';
      bctx.textBaseline = 'top';
      const lineH = Math.round(size * 1.5) + gapY;
      const host = canvas.parentElement;
      accent = readColor(host, '--word-lit');
      const baseColor = readColor(host, '--word-base');

      // Rows of words; each row starts at a different word and offset so columns don't line up
      const items = [];
      grid = new Map();
      hot.clear();
      trail.length = 0;
      lastPt = null;
      for (let y = 0, row = 0; y < H; y += lineH, row++) {
        let x = -hash(row) * 60;
        let i = Math.floor(hash(row + 99) * words.length);
        while (x < W) {
          const text = words[i % words.length];
          i++;
          const glyphs = [];
          let gx = x;
          for (const ch of text) {
            const cw = ctx.measureText(ch).width;
            glyphs.push({ ch, x: gx, cx: gx + cw / 2, level: 0 });
            gx += cw;
          }
          const base = BASE_ALPHA_MIN + hash(i * 7 + row) ** 2 * (BASE_ALPHA_MAX - BASE_ALPHA_MIN);
          const word = { x, y, h: lineH, base, glyphs };
          items.push(word);
          // Index the word in every R-sized cell it touches, so a frame only checks nearby words
          const r = Math.floor((y + lineH / 2) / R);
          for (let c = Math.floor(x / R); c <= Math.floor(gx / R); c++) {
            const key = `${r}:${c}`;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(word);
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

    function frame(now) {
      if (!W || !H) {
        raf = 0;
        return;
      }
      const dt = Math.min(64, last ? now - last : 16);
      last = now;
      while (trail.length && now - trail[0].birth >= LIFE) trail.shift();

      for (const p of trail) {
        const r0 = Math.floor(p.y / R);
        const c0 = Math.floor(p.x / R);
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            grid.get(`${r0 + dr}:${c0 + dc}`)?.forEach((w) => hot.add(w));
          }
        }
      }

      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(base, 0, 0, W, H);
      ctx.fillStyle = accent;
      const zones = quietZones();
      for (const w of hot) {
        const cy = w.y + w.h / 2;
        let maxLevel = 0;
        for (const g of w.glyphs) {
          // Letters in a quiet zone stay dim (and fade out if a zone moves over them)
          const quiet = quietFactor(g.cx, cy, zones);
          // Strongest pull from any trail point; older points reach less far and glow less
          let k = 0;
          for (const p of trail) {
            if (quiet === 0) break;
            const dx = g.cx - p.x;
            const dy = cy - p.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= R2) continue;
            const q = (now - p.birth) / LIFE;
            k = Math.max(k, (1 - Math.sqrt(d2) / R) ** (1 + q * 5) * (1 - q * q));
          }
          k *= quiet;
          const tau = k > g.level ? ATTACK : RELEASE;
          g.level += (k - g.level) * (1 - Math.exp(-dt / tau));
          maxLevel = Math.max(maxLevel, g.level);
          if (g.level > 0.001) {
            ctx.globalAlpha = g.level;
            ctx.fillText(g.ch, g.x, w.y);
          }
        }
        if (maxLevel <= 0.001) {
          w.glyphs.forEach((g) => {
            g.level = 0;
          });
          hot.delete(w);
        }
      }
      ctx.globalAlpha = 1;

      if (trail.length || hot.size) {
        raf = requestAnimationFrame(frame);
      } else {
        // Nothing lit: stop the loop until the mouse moves again
        raf = 0;
        last = 0;
      }
    }

    const start = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    function onMove(event) {
      // Touch gets the static field only
      if (event.pointerType === 'touch' || reduce.matches || !visible) return;
      const rect = canvas.getBoundingClientRect();
      const pt = { x: event.clientX - rect.left, y: event.clientY - rect.top, birth: performance.now() };
      const zones = quietZones();
      // Over quiet text the pointer does not exist for the field; dropping lastPt keeps the next
      // move out of the zone from drawing a streak back through it
      if (inQuiet(pt.x, pt.y, zones)) {
        lastPt = null;
        return;
      }
      if (lastPt) {
        // Fill gaps left by fast moves with a point every STEP px, skipping any that cross a quiet zone
        const n = Math.min(MAX_POINTS, Math.floor(Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) / STEP));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          const x = lastPt.x + (pt.x - lastPt.x) * t;
          const y = lastPt.y + (pt.y - lastPt.y) * t;
          if (inQuiet(x, y, zones)) continue;
          trail.push({ x, y, birth: lastPt.birth + (pt.birth - lastPt.birth) * t });
        }
      }
      trail.push(pt);
      if (trail.length > MAX_POINTS) trail.splice(0, trail.length - MAX_POINTS);
      lastPt = pt;
      start();
    }
    const onLeave = () => {
      lastPt = null;
    };
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
      }
    };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(canvas);
    document.fonts?.ready.then(layout);
    // The colours come from CSS: redraw when the appearance (light or dark) changes
    const themeObserver = new MutationObserver(layout);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [words]);

  return (
    <div aria-hidden="true" className="auth-words">
      {/* Larger than the screen and drifting very slowly, so the field never looks pasted on */}
      <div className="auth-words-drift">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}

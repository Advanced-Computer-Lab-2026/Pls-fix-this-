// The shell's moving parts, driven by springs (lib/motion.js) so each can be interrupted
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createSpring, project, rubberband, trackHorizontalDrag } from '../../lib/motion.js';

const PHONE = '(max-width: 767px)';

// The phone drawer. It follows the finger 1:1 (a drag on the drawer or on the dimmed page behind
// it), resists softly past fully open, and on release goes where the flick was heading: the
// projected resting point, not the release point, decides open or closed, and the spring starts at
// the finger's speed so there is no seam. It can be caught again mid-flight.
// `shellRef` gets data-drawer="shown" while any of the drawer is on screen.
export function useDrawerMotion({ shellRef, navRef, backdropRef, open, setOpen }) {
  const springRef = useRef(null);
  const openRef = useRef(open);
  // A change of `open` made by a release: the release already started the right spring
  const fromGesture = useRef(false);

  useEffect(() => {
    const shell = shellRef.current;
    const nav = navRef.current;
    const backdrop = backdropRef.current;
    const phone = window.matchMedia(PHONE);
    const width = () => nav.offsetWidth || 288;

    const apply = (x) => {
      if (!phone.matches) return;
      const w = width();
      nav.style.transform = `translate3d(${x}px, 0, 0)`;
      // The page dims in step with how far the drawer is out
      backdrop.style.opacity = String(Math.min(1, Math.max(0, 1 + x / w)));
      shell.dataset.drawer = x > -w + 0.5 ? 'shown' : 'hidden';
    };
    const spring = createSpring(openRef.current ? 0 : -width(), apply);
    springRef.current = spring;

    const reset = () => {
      if (!phone.matches) {
        spring.stop();
        nav.style.transform = '';
        backdrop.style.opacity = '';
        delete shell.dataset.drawer;
        return;
      }
      spring.set(openRef.current ? 0 : -width());
    };
    reset();
    phone.addEventListener('change', reset);

    let grabbedAt = 0;
    const handlers = {
      // Only on phones, and only while the drawer is out (or on its way)
      enabled: () => phone.matches && (openRef.current || spring.moving),
      onStart: () => {
        grabbedAt = spring.value;
        spring.stop();
      },
      onMove: (dx) => {
        const x = grabbedAt + dx;
        // Past fully open it resists, the further the more
        spring.set(x > 0 ? rubberband(x, width()) : x);
      },
      onEnd: (_dx, velocity) => {
        const w = width();
        const close = spring.value + project(velocity) < -w / 2;
        // A thrown drawer may overshoot a little and settle; one that is put away just settles
        spring.to(close ? -w : 0, { damping: close ? 1 : 0.8, response: 0.3, velocity });
        if (close === openRef.current) {
          fromGesture.current = true;
          setOpen(!close);
        }
      },
    };
    const stopNav = trackHorizontalDrag(nav, handlers);
    const stopBackdrop = trackHorizontalDrag(backdrop, handlers);

    return () => {
      spring.stop();
      stopNav();
      stopBackdrop();
      phone.removeEventListener('change', reset);
    };
  }, [shellRef, navRef, backdropRef, setOpen]);

  useEffect(() => {
    openRef.current = open;
    if (fromGesture.current) {
      fromGesture.current = false;
      return;
    }
    const spring = springRef.current;
    const nav = navRef.current;
    if (!spring || !window.matchMedia(PHONE).matches) return;
    // From wherever it is now, keeping its speed if it was already moving
    spring.to(open ? 0 : -(nav.offsetWidth || 288), { damping: 1, response: 0.35 });
  }, [open, navRef]);
}

// The emerald bar under the current page in the menu bar. There is one bar, and it travels from the
// page you were on to the one you chose (position and width on separate springs), so the eye
// follows the move instead of seeing one underline vanish and another appear.
export function useNavIndicator({ listRef, indicatorRef, pathname }) {
  const springs = useRef(null);

  // A layout effect, so the springs exist before the one below first places the bar
  useLayoutEffect(() => {
    const indicator = indicatorRef.current;
    const state = { x: 0, w: 0 };
    const draw = () => {
      indicator.style.transform = `translate3d(${state.x}px, 0, 0) scaleX(${state.w})`;
    };
    springs.current = {
      x: createSpring(0, (value) => {
        state.x = value;
        draw();
      }),
      w: createSpring(0, (value) => {
        state.w = value;
        draw();
      }),
      placed: false,
    };
    return () => {
      springs.current.x.stop();
      springs.current.w.stop();
    };
  }, [indicatorRef]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    const motion = springs.current;
    if (!list || !indicator || !motion) return undefined;

    const target = () => {
      const link = list.querySelector('.shell-nav-link.active');
      if (!link) return null;
      // The bar spans the label, inside the link's padding
      const inset = parseFloat(getComputedStyle(link).paddingLeft) || 0;
      return { x: link.offsetLeft + inset, w: Math.max(0, link.offsetWidth - inset * 2) };
    };

    const place = (animate) => {
      const next = target();
      indicator.classList.toggle('is-hidden', !next);
      if (!next) {
        motion.placed = false;
        return;
      }
      if (animate && motion.placed) {
        motion.x.to(next.x, { damping: 1, response: 0.35 });
        motion.w.to(next.w, { damping: 1, response: 0.35 });
      } else {
        motion.x.set(next.x);
        motion.w.set(next.w);
        motion.placed = true;
      }
    };

    place(true);
    // A resize or the web font arriving changes the widths: follow without animating
    // (it also reports once as soon as it starts observing, which must not cut the travel short)
    let width = list.clientWidth;
    const observer = new ResizeObserver(() => {
      if (list.clientWidth === width) return;
      width = list.clientWidth;
      place(false);
    });
    observer.observe(list);
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => place(false));
    return () => observer.disconnect();
  }, [listRef, indicatorRef, pathname]);
}

// True once the page has scrolled under the sticky menu bar, so the bar can show its edge only
// when content is actually behind it
export function useScrolledPast(ref, offset) {
  useEffect(() => {
    const element = ref.current;
    let frame = 0;
    const check = () => {
      frame = 0;
      element.classList.toggle('is-scrolled', window.scrollY > offset());
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [ref, offset]);
}

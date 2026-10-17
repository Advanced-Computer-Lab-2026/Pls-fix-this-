import { useEffect, useRef } from 'react';

// The login screen's background: the brand gradient, two slow drifting glows, and a lattice of
// fine dots that lights up white around the pointer. The light follows with a little lag (eased
// toward the pointer each frame), so it feels physical rather than glued to the cursor.
// Decorative only: hidden from assistive technology, never in the way of the form, and off for
// touch screens and for anyone who asked for reduced motion.
export function AuthBackdrop() {
  const lightRef = useRef(null);

  useEffect(() => {
    const light = lightRef.current;
    if (!light) return undefined;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduce) return undefined;

    // Where the light is, and where it is heading; it starts in the middle of the screen
    const at = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const target = { ...at };
    let frame = 0;

    const step = () => {
      // Close 12% of the gap each frame: quick to follow, smooth to settle
      at.x += (target.x - at.x) * 0.12;
      at.y += (target.y - at.y) * 0.12;
      // The mask's centre is set on the light layer itself, which has no children, so only that one
      // element is restyled each frame
      light.style.setProperty('--x', `${at.x}px`);
      light.style.setProperty('--y', `${at.y}px`);
      frame = Math.abs(target.x - at.x) + Math.abs(target.y - at.y) > 0.5 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (event) => {
      target.x = event.clientX;
      target.y = event.clientY;
      light.classList.add('is-on');
      if (!frame) frame = requestAnimationFrame(step);
    };
    const onLeave = () => light.classList.remove('is-on');

    step();
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div className="auth-backdrop" aria-hidden="true">
      <span className="auth-glow auth-glow-one" />
      <span className="auth-glow auth-glow-two" />
      <span className="auth-dots" />
      {/* The same lattice, brighter, seen only through a soft circle that sits under the pointer */}
      <span className="auth-light" ref={lightRef} />
    </div>
  );
}

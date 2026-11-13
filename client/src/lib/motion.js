// Motion for things people can grab: springs, velocity, momentum and soft edges.
//
// Apple's model ("Designing Fluid Interfaces", WWDC 2018): a spring is described by
//   damping  - 1 settles without overshoot; below 1 it bounces (use ~0.8 only after a flick)
//   response - roughly how many seconds it takes to get there (not a fixed duration)
// A spring always starts from where the thing is right now and keeps its speed when it gets a new
// target, so it can be grabbed and reversed at any moment without a jump.

export const SPRINGS = {
  // Most UI: settles without bouncing
  default: { damping: 1, response: 0.4 },
  // Moving something into place
  move: { damping: 1, response: 0.4 },
  // Drawers and sheets after a flick: a little life
  sheet: { damping: 0.85, response: 0.32 },
};

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// One animated number. onUpdate(value) runs every frame it changes.
//   spring.to(target, { damping, response, velocity }, onRest)  animate from the current value
//   spring.set(value)                                            jump there (a finger dragging it)
export function createSpring(initial, onUpdate) {
  let value = initial;
  let velocity = 0; // units per second
  let target = initial;
  let stiffness = 0;
  let friction = 0;
  let frame = 0;
  let last = 0;
  let onRest = null;

  function tick(now) {
    // At most 64ms per frame, so a tab returning from the background doesn't leap
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    // Small fixed steps keep stiff springs stable
    while (dt > 0) {
      const step = Math.min(dt, 1 / 240);
      const force = -stiffness * (value - target) - friction * velocity;
      velocity += force * step;
      value += velocity * step;
      dt -= step;
    }
    if (Math.abs(value - target) < 0.05 && Math.abs(velocity) < 1) {
      value = target;
      velocity = 0;
      frame = 0;
      onUpdate(value);
      const done = onRest;
      onRest = null;
      done?.();
      return;
    }
    onUpdate(value);
    frame = requestAnimationFrame(tick);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  return {
    get value() {
      return value;
    },
    get velocity() {
      return velocity;
    },
    get moving() {
      return frame !== 0;
    },
    to(next, { damping = 1, response = 0.4, velocity: start } = {}, done) {
      target = next;
      onRest = done ?? null;
      // Reduced motion: arrive at once (callers cross-fade instead of travelling)
      if (prefersReducedMotion()) {
        this.set(next);
        done?.();
        return;
      }
      // Mass 1: stiffness from the response, friction from the damping ratio
      stiffness = ((2 * Math.PI) / response) ** 2;
      friction = (4 * Math.PI * damping) / response;
      // A release hands over the finger's speed (§5). Otherwise the current speed carries on,
      // so reversing mid-flight bends the path instead of hitting a wall (§3)
      if (start !== undefined) velocity = start;
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    },
    set(next) {
      stop();
      value = next;
      target = next;
      velocity = 0;
      onUpdate(value);
    },
    stop,
  };
}

// Where a flick would come to rest, like a scroll view decelerating (Apple's projection, §6).
// velocity in px/s; 0.998 feels like normal scrolling, 0.99 is snappier.
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

// Past an edge the thing follows less and less, so the edge feels soft, not frozen (§9)
export function rubberband(overshoot, dimension, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

// The pointer's speed at release, from its last ~100ms of moves (px/s)
export function createVelocityTracker() {
  let points = [];
  return {
    add(position, time = performance.now()) {
      points.push({ position, time });
      points = points.filter((point) => time - point.time <= 100);
    },
    velocity() {
      if (points.length < 2) return 0;
      const first = points[0];
      const latest = points[points.length - 1];
      const seconds = (latest.time - first.time) / 1000;
      return seconds > 0 ? (latest.position - first.position) / seconds : 0;
    },
    reset() {
      points = [];
    },
  };
}

// A horizontal drag on `element` (§2, §10). It is only recognised once the pointer has clearly moved
// sideways (10px of hysteresis), so taps and vertical scrolling inside keep working.
//   onStart()            the drag is recognised
//   onMove(dx)           every move after that; dx from where the press started (grab offset kept)
//   onEnd(dx, velocity)  on release, with the release speed in px/s
// A drag never also counts as a click. Returns a cleanup function.
export function trackHorizontalDrag(element, { onStart, onMove, onEnd, enabled = () => true }) {
  const tracker = createVelocityTracker();
  let press = null;
  let dragging = false;
  let swallowClick = false;

  function down(event) {
    if (event.button !== 0 || !enabled()) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    dragging = false;
    tracker.reset();
    tracker.add(event.clientX, event.timeStamp);
  }

  function move(event) {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    tracker.add(event.clientX, event.timeStamp);
    if (!dragging) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      // Mostly vertical: a scroll, not ours
      if (Math.abs(dy) > Math.abs(dx)) {
        press = null;
        return;
      }
      dragging = true;
      // Keep tracking even if the pointer leaves the element
      element.setPointerCapture?.(event.pointerId);
      onStart?.();
    }
    onMove(dx);
  }

  function up(event) {
    if (!press || event.pointerId !== press.id) return;
    if (dragging) {
      swallowClick = event.type === 'pointerup';
      onEnd(event.clientX - press.x, tracker.velocity());
    }
    press = null;
    dragging = false;
  }

  function click(event) {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  // Links and images would otherwise start the browser's own drag and drop
  const noNativeDrag = (event) => event.preventDefault();

  element.addEventListener('dragstart', noNativeDrag);
  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', up);
  element.addEventListener('click', click, true);
  return () => {
    element.removeEventListener('dragstart', noNativeDrag);
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', up);
    element.removeEventListener('click', click, true);
  };
}

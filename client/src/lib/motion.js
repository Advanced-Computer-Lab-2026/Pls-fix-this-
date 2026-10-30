// Motion for things a person can grab: springs, velocity, momentum, soft edges.
// Apple's model (WWDC 2018, "Designing Fluid Interfaces"): a spring is described by its damping
// ratio (1 = settles without overshoot, below 1 = bounces) and its response (roughly how many
// seconds it takes to get there). A spring has no fixed duration, always starts from where the
// thing is right now, and keeps its speed when given a new target, so it can be grabbed and
// redirected at any moment without a jump.

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// One animated number. onUpdate(value) runs every frame it changes.
//   spring.to(target, { damping, response, velocity }) animates from the current value
//   spring.set(value) jumps there (a finger dragging it, or reduced motion)
export function createSpring(initial, onUpdate) {
  let value = initial;
  let velocity = 0; // px per second
  let target = initial;
  let stiffness = 0;
  let friction = 0;
  let frame = 0;
  let last = 0;
  let onRest = null;

  function tick(now) {
    // At most 64ms per frame, so a tab coming back from the background does not leap
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    // Small fixed steps keep the integration stable for stiff springs
    while (dt > 0) {
      const step = Math.min(dt, 1 / 240);
      const force = -stiffness * (value - target) - friction * velocity;
      velocity += force * step;
      value += velocity * step;
      dt -= step;
    }
    if (Math.abs(value - target) < 0.1 && Math.abs(velocity) < 2) {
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
      if (reducedMotion()) {
        stop();
        this.set(next);
        done?.();
        return;
      }
      // Mass 1: stiffness from the response, friction from the damping ratio
      stiffness = ((2 * Math.PI) / response) ** 2;
      friction = (4 * Math.PI * damping) / response;
      // A release hands over the finger's speed; otherwise the current speed carries on, so
      // reversing mid-flight bends the path instead of hitting a wall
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

// Where a flick would come to rest, like a scroll view decelerating (Apple's projection function).
// velocity in px/s; 0.998 feels like normal scrolling.
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

// Past an edge the thing follows less and less, so the edge feels soft, not frozen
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
      const lastPoint = points[points.length - 1];
      const dt = (lastPoint.time - first.time) / 1000;
      return dt > 0 ? (lastPoint.position - first.position) / dt : 0;
    },
    reset() {
      points = [];
    },
  };
}

// A horizontal drag on `element`, recognised only once it is clearly sideways (10px of hysteresis),
// so vertical scrolling and taps on links inside keep working. Calls:
//   onStart() when the drag is recognised, onMove(dx) every move after that (dx from the press),
//   onEnd(dx, velocity) on release. A drag never also counts as a click.
// Returns a cleanup function.
export function trackHorizontalDrag(element, { onStart, onMove, onEnd, enabled = () => true }) {
  const tracker = createVelocityTracker();
  let press = null;
  let dragging = false;
  let suppressClick = false;

  function down(event) {
    if (event.button !== 0 || !enabled()) return;
    suppressClick = false;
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
      element.setPointerCapture?.(event.pointerId);
      onStart?.();
    }
    onMove(dx);
  }

  function up(event) {
    if (!press || event.pointerId !== press.id) return;
    if (dragging) {
      // The click that follows this release (if any) belongs to the drag, not to a link
      if (event.type === 'pointerup') {
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 0);
      }
      onEnd(event.clientX - press.x, tracker.velocity());
    }
    press = null;
    dragging = false;
  }

  function cancel(event) {
    if (dragging) up(event);
    press = null;
  }

  function click(event) {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  // Links and images would otherwise start the browser's own drag-and-drop under a mouse
  const noNativeDrag = (event) => event.preventDefault();
  element.addEventListener('dragstart', noNativeDrag);
  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('click', click, true);
  return () => {
    element.removeEventListener('dragstart', noNativeDrag);
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    element.removeEventListener('click', click, true);
  };
}

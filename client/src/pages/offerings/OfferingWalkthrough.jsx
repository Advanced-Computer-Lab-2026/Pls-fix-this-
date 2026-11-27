// "How to create a course offering": a short walkthrough shown before the New offering form.
// The stage shows the real form (OfferingWalkthroughDemo: the same components, sample data), shrunk to
// fit, and a cursor fills it in like a person would: each scene is a script of timed actions (move to
// an element, click it, type, choose, open a menu), sent to the real elements, so what plays is exactly
// what the Coordinator will see. A "camera" scrolls the form so the element being used stays in view.
// Scenes play on their own like a video; play/pause, Back/Next and the step chips move through them.
//   open, onClose(dontShowAgain); firstTime: it opened by itself (offers "Don't show again", ticked)
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Dialog, Icon } from '../../components/ui';
import { DAYS, PERIODS } from './offeringFields.js';
import { DEMO_COURSES, DEMO_TERMS, OfferingWalkthroughDemo } from './OfferingWalkthroughDemo.jsx';
import './walkthrough.css';

// The demo form is laid out at this width, then scaled to the stage
const DEMO_WIDTH = 980;

// ---------- Finding things in the demo ----------
const q = (selector, text) => (root) =>
  text ? [...root.querySelectorAll(selector)].find((el) => el.textContent.includes(text)) : root.querySelector(selector);
const cell = (day, period) => {
  const d = DAYS.find((x) => x.key === day);
  const p = PERIODS.find((x) => x.number === period);
  return q(`.planner-add[aria-label="Place a meeting on ${d.label} ${p.startTime}"]`);
};
// The n-th select in the class editor under the week (0 day, 1 period, 2 instructor)
const editorSelect = (n) => (root) => root.querySelectorAll('.planner-editor-row select')[n];
const COURSE = q('[data-wt="course"] .select');
const TERM = q('[data-wt="term"] .select');
const NEXT = q('[data-wt="next"]');

// ---------- Script helpers: each returns timed actions ----------
const clickAt = (at, target) => [
  { at: at - 500, move: target },
  { at, press: true, click: target },
];
const typeAt = (at, target, text) => [...text].map((_, i) => ({ at: at + i * 140, typeInto: target, value: text.slice(0, i + 1) }));
const placeAt = (at, day, period, type, group, change) => [
  { at, move: cell(day, period) },
  { at: at + 350, hover: cell(day, period) },
  { at: at + 600, press: true },
  { at: at + 650, run: (demo) => demo.place(type, group, { day, period: String(period), ...change }) },
];
// a select opened as the app's own menu, an option picked, then the choice made
const chooseAt = (at, target, options, value) => [
  { at, move: target },
  { at: at + 500, press: true, menu: { target, options } },
  { at: at + 900, move: (root) => root.querySelector(`.wt-menu [data-value="${value}"]`) },
  { at: at + 1000, menuActive: value },
  { at: at + 1400, press: true, menu: null, choose: target, value },
];

const SCENES = [
  {
    step: 'Course and term',
    title: 'Pick the course and the term',
    text: 'Choose the catalogue course and the term it is given in. The step then says how many lectures, tutorials and labs each group needs a week.',
    duration: 7600,
    script: [
      ...chooseAt(300, COURSE, DEMO_COURSES.map((c) => ({ value: c.code, label: `${c.code} ${c.name}` })), 'CSEN 401'),
      ...chooseAt(2400, TERM, DEMO_TERMS, 'spring'),
      { at: 4400, ring: q('.form-step-head'), ms: 1500 },
      ...clickAt(6000, NEXT),
    ],
  },
  {
    step: 'Instructors',
    title: 'Add who teaches it',
    text: 'Search by name or email and click everyone who teaches the course. The chosen ones appear as chips; click a chip to remove it.',
    duration: 7800,
    script: [
      { at: 300, move: q('.instructor-picker-search input') },
      { at: 800, press: true },
      ...typeAt(900, q('.instructor-picker-search input'), 'Nad'),
      ...clickAt(2400, q('.instructor-card', 'Dr. Nadia Fouad')),
      ...clickAt(3500, q('.instructor-card', 'Eng. Nada Samy')),
      { at: 4100, ring: q('.instructor-picker-chosen'), ms: 1500 },
      ...clickAt(6200, NEXT),
    ],
  },
  {
    step: 'Eligible groups',
    title: 'Say who may take it',
    text: 'The course’s recommended semester is filled in for you. Use Add a group for every other major and semester that takes it.',
    duration: 6600,
    script: [
      { at: 400, move: q('[data-wt="group"]') },
      { at: 900, ring: q('[data-wt="group"]'), ms: 1500 },
      { at: 2400, move: q('[data-wt="add-group"]') },
      { at: 2800, ring: q('[data-wt="add-group"]'), ms: 1300 },
      ...clickAt(4900, NEXT),
    ],
  },
  {
    step: 'Slots: place',
    stepNumber: 4,
    title: 'Pick a group and place its meetings on the week',
    text: 'Quick setup makes every lecture, tutorial and lab of a lecture group. On the left, open a group and pick a meeting; then click an empty time on the week. The dialog asks for the instructor and the room, checks for clashes, and Place puts it on the week.',
    duration: 15600,
    script: [
      // 1. Quick setup makes the meetings; the list on the left shows them by group
      ...clickAt(900, q('[data-wt="quick"]')),
      { at: 1500, ring: q('.planner-tray'), ms: 1400 },
      // 2. Open tutorial group 1 and pick its tutorial
      ...clickAt(3200, q('.planner-tg summary', 'Group 1')),
      ...clickAt(4300, q('.planner-tg .planner-meeting', 'Tutorial 1')),
      // 3. Click an empty time on the week: the place dialog opens with that meeting chosen
      { at: 5100, move: cell('Sun', 2) },
      { at: 5500, hover: cell('Sun', 2) },
      { at: 5800, press: true },
      { at: 5850, run: (demo) => demo.openPlace('Sun', 2, 'Tutorial', 1) },
      { at: 6300, ring: q('[data-wt="place-meeting"]'), ms: 1100 },
      // 4. Instructor and room, the clash check, then Place
      ...chooseAt(7600, q('[data-wt="place-instructor"]'), [{ value: 'i3', label: 'Dr. Nadia Fouad' }, { value: 'i2', label: 'Eng. Nada Samy' }], 'i2'),
      { at: 9200, move: q('[data-wt="place-room"] input') },
      { at: 9600, press: true },
      ...typeAt(9700, q('[data-wt="place-room"] input'), 'C7.203'),
      { at: 10700, ring: q('[data-wt="place"] .notice'), ms: 1200 },
      ...clickAt(12200, q('[data-wt="place-submit"]')),
      { at: 12500, ring: q('.week-slot', 'C7.203'), ms: 1400 },
      // 5. The rest the same way
      { at: 13600, run: (demo) => demo.place('Lecture', 1, { day: 'Sat', period: '1', room: 'H13', instructorId: 'i3' }) },
      { at: 14000, run: (demo) => demo.place('Lecture', 1, { day: 'Mon', period: '1', room: 'H13', instructorId: 'i3' }) },
      { at: 14400, run: (demo) => demo.place('Lab', 1, { day: 'Sun', period: '3', room: 'C6.205', instructorId: 'i2' }) },
    ],
  },
  {
    step: 'Slots: edit',
    stepNumber: 4,
    title: 'Change a placed meeting by hand',
    text: 'Click a class on the week: its day, time, room, instructor and seats open under the week, and the clash check updates as you change them. Done, or clicking the class again, closes it.',
    duration: 12600,
    script: [
      // 1. Click a placed class: its editor opens under the week
      ...clickAt(900, q('.week-slot', 'C6.205')),
      { at: 1700, move: q('.planner-editor') },
      { at: 2000, ring: q('.planner-editor'), ms: 2200 },
      // 3. Move it to Wednesday: the class moves on the week, the check stays green
      ...chooseAt(5800, editorSelect(0), DAYS.map((d) => ({ value: d.key, label: d.label })), 'Wed'),
      { at: 7600, ring: q('.week-slot', 'C6.205'), ms: 1200 },
      { at: 8900, move: q('.planner-editor-check') },
      { at: 9200, ring: q('.planner-editor-check'), ms: 1400 },
      // 4. Done: the editor folds away
      ...clickAt(11000, q('.planner-editor-actions button', 'Done')),
    ],
  },
  {
    step: 'Create',
    title: 'Create it as a draft',
    text: 'Once every meeting has a day, a time, a room and an instructor, create the offering. It is saved as a draft: publish it from Course offerings when it is ready for scheduling.',
    duration: 6400,
    script: [
      { at: 300, look: NEXT },
      ...clickAt(1300, NEXT),
      { at: 1350, run: (demo) => demo.setCreating(true) },
      {
        at: 2200,
        run: (demo) => {
          demo.setCreating(false);
          demo.setCreated(true);
        },
      },
      { at: 2500, move: q('[data-wt="created"] .notice') },
      { at: 2900, ring: q('[data-wt="created"] .notice'), ms: 1800 },
    ],
  },
];

const prefersReducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

export function OfferingWalkthrough({ open, firstTime = false, onClose }) {
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0); // bumped to restart the scene on screen
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [ended, setEnded] = useState(false);
  const [dontShow, setDontShow] = useState(true);
  const last = SCENES.length - 1;
  const scene = SCENES[index];

  // Each time it opens it starts from the first scene
  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setRun((r) => r + 1);
    setEnded(false);
    setPlaying(!prefersReducedMotion());
  }, [open]);

  function goTo(i) {
    setIndex(Math.min(last, Math.max(0, i)));
    setRun((r) => r + 1);
    setEnded(false);
  }
  function togglePlay() {
    if (ended) {
      goTo(0);
      setPlaying(true);
    } else setPlaying((p) => !p);
  }
  function sceneOver() {
    if (index < last) goTo(index + 1);
    else {
      setPlaying(false);
      setEnded(true);
    }
  }

  const close = () => onClose(firstTime && dontShow);

  return (
    <Dialog
      open={open}
      wide
      title="How to create a course offering"
      onClose={close}
      cancelLabel={index === last ? 'Close' : 'Skip'}
      submitLabel={index === last ? 'Start building' : 'Next'}
      submitVariant="primary"
      onSubmit={() => (index === last ? close() : goTo(index + 1))}
    >
      <div className="wt">
        {/* the form's steps: where this scene is, and a way to jump */}
        <ol className="wt-steps" aria-label="Walkthrough scenes">
          {SCENES.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                className={`wt-step${i === index ? ' is-current' : ''}${i < index ? ' is-done' : ''}`}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => goTo(i)}
              >
                <span className="wt-step-num">{i < index ? <Icon name="check" size={12} strokeWidth={2.5} /> : i + 1}</span>
                <span className="wt-step-name">{s.step}</span>
              </button>
            </li>
          ))}
        </ol>

        {open && <Stage key={`${index}-${run}`} scene={scene} sceneIndex={index} playing={playing && !ended} onEnd={sceneOver} />}

        <div className="wt-controls">
          <button type="button" className="wt-play" onClick={togglePlay} aria-label={ended ? 'Play again' : playing ? 'Pause' : 'Play'}>
            <Icon name={ended ? 'replay' : playing ? 'pause' : 'play'} size={16} strokeWidth={2.25} />
          </button>
          <div className="wt-progress" role="presentation">
            {SCENES.map((s, i) => (
              <span key={s.title} className="wt-progress-seg">
                <span
                  key={i === index ? run : 'idle'}
                  className={`wt-progress-fill${i < index || (i === index && ended) ? ' is-full' : ''}${i === index && !ended ? ' is-running' : ''}${i === index && !playing ? ' is-paused' : ''}`}
                  style={{ '--scene': `${s.duration}ms` }}
                />
              </span>
            ))}
          </div>
          <span className="wt-count text-footnote text-secondary tabular">
            {index + 1} / {SCENES.length}
          </span>
        </div>

        <div className="wt-caption" aria-live="polite">
          <p className="wt-caption-step text-footnote">
            Step {scene.stepNumber ?? Math.min(index + 1, 4)} · {scene.step}
          </p>
          <h3 className="text-title3">{scene.title}</h3>
          <p className="text-callout text-secondary">{scene.text}</p>
        </div>

        <div className="wt-footer">
          {firstTime ? (
            <label className="check text-footnote">
              <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} />
              Don’t show this again
            </label>
          ) : (
            <span />
          )}
          <Button size="sm" variant="plain" icon="chevron-left" onClick={() => goTo(index - 1)} disabled={index === 0}>
            Back
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// One scene: the demo form, scaled to the stage, a camera over it and the cursor; runs the script
function Stage({ scene, sceneIndex, playing, onEnd }) {
  const stageRef = useRef(null);
  const innerRef = useRef(null);
  const demoRef = useRef(null);
  const [scale, setScale] = useState(0.7);
  const [cam, setCam] = useState(0);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.92, relative: true, pressed: false });
  const [menu, setMenu] = useState(null); // { left, top, width, options, active }
  const elapsed = useRef(0);
  const done = useRef(new Set());
  const view = useRef({ scale, cam });
  view.current.scale = scale;
  const hovered = useRef(null);

  // The demo is laid out at DEMO_WIDTH and shrunk to the stage's width
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const fit = () => setScale(stage.clientWidth / DEMO_WIDTH);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Where an element is in the demo (unscaled px)
  function locate(find) {
    const root = innerRef.current;
    const el = root && find(root);
    if (!el) return null;
    const s = view.current.scale;
    const r = el.getBoundingClientRect();
    const ir = root.getBoundingClientRect();
    return {
      el,
      x: (r.left - ir.left + r.width / 2) / s,
      y: (r.top - ir.top + r.height / 2) / s,
      top: (r.top - ir.top) / s,
      left: (r.left - ir.left) / s,
      width: r.width / s,
      height: r.height / s,
    };
  }
  // The camera keeps y in view: it moves only when y is near or past the stage's edge
  function aimCamera(y) {
    const { scale: s, cam: c } = view.current;
    const visible = stageRef.current.clientHeight / s;
    const total = innerRef.current.scrollHeight;
    const next = y > c + 48 && y < c + visible - 48 ? c : Math.max(0, Math.min(y - visible / 2, total - visible));
    view.current.cam = next;
    setCam(next);
    return next;
  }

  function exec(action) {
    if (action.look) {
      const at = locate(action.look);
      if (at) aimCamera(at.y);
    }
    if (action.move) {
      const at = locate(action.move);
      if (at) {
        const c = aimCamera(at.y);
        setCursor((p) => ({ ...p, relative: false, x: at.x, y: at.y - c }));
      }
      hovered.current?.classList.remove('wt-hover');
      hovered.current = null;
    }
    if (action.hover) {
      const at = locate(action.hover);
      if (at) {
        at.el.classList.add('wt-hover');
        hovered.current = at.el;
      }
    }
    if (action.ring) {
      const at = locate(action.ring);
      if (at) {
        at.el.classList.add('wt-ring');
        setTimeout(() => at.el.classList.remove('wt-ring'), action.ms ?? 1200);
      }
    }
    if (action.press) {
      setCursor((p) => ({ ...p, pressed: true }));
      setTimeout(() => setCursor((p) => ({ ...p, pressed: false })), 180);
    }
    if ('menu' in action) {
      if (!action.menu) setMenu(null);
      else {
        const at = locate(action.menu.target);
        if (at) setMenu({ left: at.left, top: at.top + at.height + 4, width: at.width, options: action.menu.options, active: null });
      }
    }
    if (action.menuActive) setMenu((m) => m && { ...m, active: action.menuActive });
    if (action.click) {
      const at = locate(action.click);
      const target = at && (at.el.matches('button, [role="button"], input') ? at.el : at.el.querySelector('button, [role="button"]') ?? at.el);
      target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }
    if (action.typeInto) {
      const at = locate(action.typeInto);
      if (at) setNativeValue(at.el, action.value, 'input');
    }
    if (action.choose) {
      const at = locate(action.choose);
      const select = at && (at.el.tagName === 'SELECT' ? at.el : at.el.querySelector('select'));
      if (select) setNativeValue(select, action.value, 'change');
    }
    if (action.run && demoRef.current) action.run(demoRef.current);
  }

  // Run the script while playing; a pause keeps what was played, Play carries on from there
  useEffect(() => {
    if (!playing) return undefined;
    const started = performance.now();
    const timers = scene.script.map((action, i) =>
      done.current.has(i)
        ? null
        : setTimeout(() => {
            done.current.add(i);
            exec(action);
          }, Math.max(0, action.at - elapsed.current))
    );
    const end = setTimeout(onEnd, Math.max(0, scene.duration - elapsed.current));
    return () => {
      timers.forEach((t) => t && clearTimeout(t));
      clearTimeout(end);
      elapsed.current += performance.now() - started;
    };
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const cursorStyle = cursor.relative
    ? { left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }
    : { left: cursor.x * scale, top: cursor.y * scale };

  return (
    <div className={`wt-stage${playing ? '' : ' is-paused'}`} ref={stageRef} aria-hidden="true">
      <div className="wt-viewport" ref={innerRef} inert style={{ width: DEMO_WIDTH, transform: `scale(${scale}) translateY(${-cam}px)` }}>
        <OfferingWalkthroughDemo ref={demoRef} scene={sceneIndex} />
        {menu && (
          <ul className="filter-menu wt-menu" role="listbox" style={{ left: menu.left, top: menu.top, minWidth: menu.width }}>
            {menu.options.map((o) => (
              <li key={o.value} className={`filter-menu-option${menu.active === o.value ? ' is-active' : ''}`} data-value={o.value}>
                <span>{o.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className={`wt-cursor${cursor.pressed ? ' is-pressed' : ''}`} style={cursorStyle}>
        <svg width="22" height="22" viewBox="0 0 24 24">
          <path d="M5 3l14 8-6 1.6L10 19z" fill="currentColor" stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </span>
    </div>
  );
}

// Change a real input or select the way typing or choosing does, so React's onChange runs
function setNativeValue(el, value, eventName) {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event(eventName, { bubbles: true }));
}

// A long form split into numbered steps: an orange stepper on top (circles on one line, labelled;
// the line is orange up to the step to do next, a done step shows a check, a failed one is red) and
// each section with its number badge. Clicking a step scrolls to it, just below the app's sticky
// top bar and menu bar. Used by the New offering form (same look as the New course form).
//
//   const steps = [{ id: 'course', title: 'Course and term', done: true }, { id: 'slots', title: 'Slots', optional: true }];
//   <FormStepper steps={steps} idPrefix="offering-step" />
//   <FormStep id="offering-step-course" number={1} title="Course and term" hint="…" done>…fields…</FormStep>
import { Icon } from './Icon.jsx';
import './FormStepper.css';

// Scroll the element to just below the sticky top bar and menu bar (measured at the moment of the click)
export function scrollToStep(elementId) {
  const step = document.getElementById(elementId);
  if (!step) return;
  const top = document.querySelector('.shell-top')?.offsetHeight ?? 0;
  const menu = document.querySelector('.shell-menubar')?.offsetHeight ?? 0;
  window.scrollTo({ top: step.getBoundingClientRect().top + window.scrollY - top - menu - 16, behavior: 'smooth' });
}

// The step to do next: the first failed one, else the first required one not done (else the last)
export function nextStepIndex(steps) {
  const failed = steps.findIndex((s) => s.failed);
  if (failed >= 0) return failed;
  const open = steps.findIndex((s) => !s.optional && !s.done);
  return open >= 0 ? open : steps.length - 1;
}

// steps: [{ id, title, done, failed, optional }]; idPrefix: each step's section has id `${idPrefix}-${id}`
// One step at a time (like the template wizard): pass current (the index shown) and onSelect(index);
// a click then switches to that step instead of scrolling to it.
export function FormStepper({ steps, idPrefix, label = 'Form steps', current, onSelect }) {
  const paged = typeof current === 'number' && Boolean(onSelect);
  const next = paged ? current : nextStepIndex(steps);
  return (
    <nav className="form-stepper" aria-label={label}>
      <ol style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((step, i) => {
          // One step at a time: a tick only on a step already passed (before the one shown)
          const done = step.done && !step.failed && (!paged || i < current);
          return (
            <li
              key={step.id}
              className={`form-stepper-step${done ? ' is-done' : ''}${step.failed ? ' is-failed' : ''}${i === next ? ' is-current' : ''}${i < next ? ' is-passed' : ''}`}
            >
              <button
                type="button"
                aria-current={paged && i === current ? 'step' : undefined}
                onClick={() => (paged ? onSelect(i) : scrollToStep(`${idPrefix}-${step.id}`))}
              >
                <span className="form-stepper-dot" aria-hidden="true">
                  {done ? <Icon name="check" size={14} /> : i + 1}
                </span>
                <span className="form-stepper-label">
                  {step.title}
                  {step.optional && <span className="form-stepper-optional">Optional</span>}
                </span>
                <span className="visually-hidden">{step.failed ? ' — has a problem' : done ? ' — done' : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// One numbered form section: the badge (number, or an orange check once done; red when failed),
// the title and hint, then its fields. number may be left out for a section that isn't a step.
export function FormStep({ id, number, title, hint, done = false, failed = false, optional = false, children }) {
  return (
    <fieldset id={id} className={`form-section form-step${failed ? ' has-error' : ''}`}>
      <div className="form-section-head form-step-head">
        {number != null && (
          <span className={`form-step-badge${done && !failed ? ' is-done' : ''}${failed ? ' is-failed' : ''}`} aria-hidden="true">
            {done && !failed ? <Icon name="check" size={16} /> : number}
          </span>
        )}
        <div>
          <legend className="text-title3">
            {title}
            {optional && <span className="form-step-optional">Optional</span>}
          </legend>
          {hint && <p className="text-footnote text-secondary">{hint}</p>}
        </div>
      </div>
      {children}
    </fieldset>
  );
}

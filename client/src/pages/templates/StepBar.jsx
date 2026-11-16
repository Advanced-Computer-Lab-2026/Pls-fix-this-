// The steps of a guided flow, as a numbered bar: done steps show a tick, the current one is
// highlighted. steps: ['Lecture group', 'Lecture slots', ...]; current: the index of the step shown.
import { Icon } from '../../components/ui';

export function StepBar({ steps, current, label = 'Steps' }) {
  return (
    <ol className="stepbar" aria-label={label}>
      {steps.map((step, i) => {
        const state = i < current ? 'is-done' : i === current ? 'is-current' : '';
        return (
          <li key={step} className={`stepbar-step ${state}`} aria-current={i === current ? 'step' : undefined}>
            <span className="stepbar-dot">{i < current ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="stepbar-label">{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

import { Link } from 'react-router-dom';
import { Icon } from './Icon.jsx';
import './NextSteps.css';

// What usually comes next, shown right after something is done, so the path continues from where
// the user is instead of them having to find the next page in the menu.
//   <NextSteps title="Winter 2031/2032 created" steps={[{ to, label, hint, primary }]} onDismiss />
// A step is a link (to) or a button (onClick). The first primary step is the suggested one.
export function NextSteps({ title, steps, onDismiss, testId = 'next-steps' }) {
  const shown = steps.filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <section className="next-steps" aria-label="Next steps" data-testid={testId}>
      <div className="next-steps-head">
        <span className="next-steps-check" aria-hidden="true">
          <Icon name="check" size={16} />
        </span>
        <p className="next-steps-title">{title}</p>
        {onDismiss && (
          <button type="button" className="next-steps-close" onClick={onDismiss} aria-label="Hide next steps">
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      <p className="next-steps-lead">What next?</p>
      <ul className="next-steps-list">
        {shown.map((step) => {
          const body = (
            <>
              <span className="next-steps-text">
                <span className="next-steps-label">{step.label}</span>
                {step.hint && <span className="next-steps-hint">{step.hint}</span>}
              </span>
              <Icon name="chevronRight" size={18} className="next-steps-arrow" />
            </>
          );
          return (
            <li key={step.label}>
              {step.to ? (
                <Link to={step.to} state={step.state} className={`next-step ${step.primary ? 'is-primary' : ''}`} data-testid={step.testId}>
                  {body}
                </Link>
              ) : (
                <button type="button" onClick={step.onClick} disabled={step.disabled} className={`next-step ${step.primary ? 'is-primary' : ''}`} data-testid={step.testId}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

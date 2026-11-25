// Why a request can't be made (extra hours, req 83; exit exam, req 108): one card per reason the
// server gave, each with what the Advisor can do about it.
//   title: e.g. "Extra hours can't be requested for Omar in Winter 2026/2027"
//   blockers: [{ rule, title, message }]
import { Icon, Panel } from '../../components/ui';
import './extra-hours-request.css';

export function RequestBlockers({ title, blockers }) {
  return (
    <Panel>
      <div className="eh-blocked">
        <span className="eh-blocked-icon" aria-hidden="true">
          <Icon name="alert" size={22} />
        </span>
        <div className="stack-sm">
          <h2 className="eh-blocked-title">{title}</h2>
          <p className="text-callout text-secondary">
            {blockers.length === 1 ? 'One rule stops this request:' : `${blockers.length} rules stop this request:`}
          </p>
          <ul className="eh-reasons">
            {blockers.map((b) => (
              <li key={b.rule}>
                <strong>{b.title}</strong>
                <span className="text-callout text-secondary">{b.message}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

// A rule with a tick or a cross, and the numbers behind it
export function RuleCheck({ passed, title, detail }) {
  return (
    <li className={`eh-check ${passed ? 'is-pass' : 'is-fail'}`}>
      <Icon name={passed ? 'check' : 'alert'} size={16} />
      <span>
        <span className="eh-check-title">{title}</span>
        {detail && <span className="text-footnote text-secondary">{detail}</span>}
      </span>
    </li>
  );
}

import { useId, useState } from 'react';
import { Icon } from './Icon.jsx';
import { Button } from './Button.jsx';
import './FilterPanel.css';

const isWide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;

// A set of select filters driven by a definition array:
//   definitions = [{ key: 'major', label: 'Major', options: [{ value: 'CS', label: 'CS' }] }]
//   values = { major: 'CS' }, onChange(key, value), onClearAll()
// Active filters show as removable chips. An empty value means "any".
export function FilterPanel({ definitions, values, onChange, onClearAll, testId = 'filters' }) {
  // Open by default on desktop; collapsed on phones so the list stays in view
  const [open, setOpen] = useState(isWide);
  const panelId = useId();

  const active = definitions
    .filter((def) => values[def.key] !== undefined && values[def.key] !== '')
    .map((def) => {
      const option = def.options.find((o) => String(o.value) === String(values[def.key]));
      return { key: def.key, label: def.label, valueLabel: option?.label ?? values[def.key] };
    });

  return (
    <section className="filters" aria-label="Filters">
      <div className="filters-bar">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          testId={`${testId}-toggle`}
        >
          <Icon name="filter" size={16} />
          {active.length > 0 ? `Filters (${active.length})` : 'Filters'}
        </Button>

        {active.length > 0 && (
          <ul className="filters-chips" data-testid={`${testId}-chips`}>
            {active.map((chip) => (
              <li key={chip.key}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => onChange(chip.key, '')}
                  aria-label={`Remove filter ${chip.label}: ${chip.valueLabel}`}
                  data-testid={`${testId}-chip-${chip.key}`}
                >
                  <span className="chip-label">{chip.label}:</span> {chip.valueLabel}
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
            <li>
              <Button variant="ghost" size="sm" onClick={onClearAll} testId={`${testId}-clear-all`}>
                Clear all
              </Button>
            </li>
          </ul>
        )}
      </div>

      {open && (
        <div className="filters-grid" id={panelId}>
          {definitions.map((def) => (
            <label key={def.key} className="filters-field">
              <span className="field-label">{def.label}</span>
              <select
                className="field-control"
                value={values[def.key] ?? ''}
                onChange={(event) => onChange(def.key, event.target.value)}
                data-testid={`${testId}-${def.key}`}
              >
                <option value="">Any</option>
                {def.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

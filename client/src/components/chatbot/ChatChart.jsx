// A ```chart block of an answer, drawn as SVG that fits the chat panel: grouped bars, a line, or one
// progress meter (chartSpec.js checks the JSON first). Every label has a hover and focus tooltip;
// when the assistant gave it a question ("ask"), clicking it (or Enter) sends that question. Colours
// are the four validated series slots in chatbot.css (--chart-1..4, light and dark); text always
// wears the text colours. "Show the numbers" gives the same data as a table.
import { useId, useMemo, useState } from 'react';
import { formatValue, niceTicks, parseChartSpec } from './chartSpec.js';
import { useChatActions } from './ChatActionsContext.js';

const WIDTH = 400;
const HEIGHT = 200;
const PAD = { top: 12, right: 8, bottom: 30, left: 34 };
const BAR_MAX = 24;
const GAP = 2;
const RADIUS = 4;

// A bar with a rounded top and a square foot on the baseline
function barPath(x, y, width, height) {
  const r = Math.min(RADIUS, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

// Long label lists show every nth label on the axis (all of them stay in the tooltips and the table)
const labelStep = (count) => Math.max(1, Math.ceil(count / 8));
const short = (label, max = 10) => (label.length > max ? `${label.slice(0, max - 1)}…` : label);

export function ChatChart({ source }) {
  const parsed = useMemo(() => parseChartSpec(source), [source]);
  const [table, setTable] = useState(false);
  const id = useId();

  if (parsed.error) {
    return (
      <p className="chat-chart-error" data-testid="chat-chart-error">
        {parsed.error}
      </p>
    );
  }
  const { spec } = parsed;
  return (
    <figure className="chat-chart" aria-labelledby={spec.title ? `${id}-title` : undefined} data-testid="chat-chart">
      {spec.title && (
        <figcaption id={`${id}-title`} className="chat-chart-title">
          {spec.title}
        </figcaption>
      )}
      {spec.type === 'progress' ? <Progress spec={spec} /> : table ? <ChartTable spec={spec} /> : <Plot spec={spec} />}
      {spec.type !== 'progress' && (
        <div className="chat-chart-foot">
          {spec.series.length > 1 && !table && <Legend spec={spec} />}
          <button type="button" className="chat-chart-toggle" aria-pressed={table} onClick={() => setTable(!table)}>
            {table ? 'Show the chart' : 'Show the numbers'}
          </button>
        </div>
      )}
    </figure>
  );
}

function Legend({ spec }) {
  return (
    <ul className="chat-chart-legend">
      {spec.series.map((series, index) => (
        <li key={series.name}>
          <span className={`chat-chart-key is-${index + 1}`} aria-hidden="true" />
          {series.name}
        </li>
      ))}
    </ul>
  );
}

function ChartTable({ spec }) {
  return (
    <div className="chat-table-wrap">
      <table className="chat-table">
        <thead>
          <tr>
            <th scope="col" />
            {spec.series.map((series) => (
              <th key={series.name} scope="col">
                {series.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.labels.map((label, row) => (
            <tr key={`${label}-${row}`}>
              <th scope="row">{label}</th>
              {spec.series.map((series) => (
                <td key={series.name}>{formatValue(series.values[row], spec.unit)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Plot({ spec }) {
  const { ask, busy } = useChatActions();
  const [hover, setHover] = useState(null); // the label index under the pointer or focus
  const { labels, series, unit } = spec;
  const top = Math.max(spec.max ?? 0, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(top);
  const yMax = ticks.at(-1);
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / labels.length;
  const y = (value) => PAD.top + plotH - (value / yMax) * plotH;
  const step = labelStep(labels.length);

  // Bars: the group is centred in its band, each bar at most BAR_MAX wide, 2px apart
  const barWidth = Math.min(BAR_MAX, (band * 0.7 - GAP * (series.length - 1)) / series.length);
  const groupWidth = barWidth * series.length + GAP * (series.length - 1);
  const center = (index) => PAD.left + band * index + band / 2;

  const questionAt = (index) => (ask && spec.ask[index] ? spec.ask[index] : null);
  const describe = (index) =>
    `${labels[index]}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ''}${formatValue(s.values[index], unit)}`).join(', ')}`;

  const tip = hover == null ? null : { index: hover, left: (center(hover) / WIDTH) * 100, top: (y(Math.max(...series.map((s) => s.values[hover]))) / HEIGHT) * 100 };

  return (
    <div className="chat-chart-plot">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={spec.title || 'Chart'} className={`chat-chart-svg is-${spec.type}`}>
        {/* Recessive grid and the y axis' values */}
        {ticks.map((tick) => (
          <g key={tick} className="chat-chart-grid">
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text x={PAD.left - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {formatValue(tick)}
            </text>
          </g>
        ))}

        {spec.type === 'bar' &&
          labels.map((_, index) =>
            series.map((s, k) => {
              const x = center(index) - groupWidth / 2 + k * (barWidth + GAP);
              const height = Math.max(0, y(0) - y(s.values[index]));
              return (
                <path
                  key={`${index}-${s.name}`}
                  d={barPath(x, y(0) - height, barWidth, height)}
                  className={`chat-chart-mark is-${k + 1}${hover != null && hover !== index ? ' is-dim' : ''}`}
                />
              );
            })
          )}

        {spec.type === 'line' &&
          series.map((s, k) => (
            <g key={s.name} className={`chat-chart-series is-${k + 1}`}>
              <polyline
                className="chat-chart-line"
                points={s.values.map((value, index) => `${center(index)},${y(value)}`).join(' ')}
              />
              {s.values.map((value, index) => (
                <circle key={index} className="chat-chart-dot" cx={center(index)} cy={y(value)} r={hover === index ? 5 : 4} />
              ))}
            </g>
          ))}

        {spec.type === 'line' && hover != null && (
          <line className="chat-chart-crosshair" x1={center(hover)} x2={center(hover)} y1={PAD.top} y2={y(0)} />
        )}

        <line className="chat-chart-baseline" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(0)} y2={y(0)} />

        {labels.map((label, index) =>
          index % step === 0 ? (
            <text key={`label-${index}`} className="chat-chart-label" x={center(index)} y={HEIGHT - PAD.bottom + 16} textAnchor="middle">
              {short(label, Math.max(4, Math.floor(band * step / 6.5)))}
            </text>
          ) : null
        )}

        {/* Hit targets: the whole band of each label, taller and wider than the marks */}
        {labels.map((label, index) => {
          const question = questionAt(index);
          return (
            <rect
              key={`hit-${index}`}
              className={`chat-chart-hit${question ? ' is-askable' : ''}`}
              x={PAD.left + band * index}
              y={PAD.top}
              width={band}
              height={plotH + PAD.bottom}
              tabIndex={0}
              role={question ? 'button' : 'img'}
              aria-label={question ? `${describe(index)}. Ask: ${question}` : describe(index)}
              aria-disabled={question && busy ? true : undefined}
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
              onClick={() => question && !busy && ask(question)}
              onKeyDown={(event) => {
                if (question && !busy && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault();
                  ask(question);
                }
              }}
              data-testid="chat-chart-hit"
            />
          );
        })}
      </svg>

      {tip && (
        <div
          className={`chat-chart-tip${tip.left > 60 ? ' is-left' : ''}`}
          style={{ left: `${tip.left}%`, top: `${tip.top}%` }}
          role="presentation"
        >
          <strong>{labels[tip.index]}</strong>
          {series.map((s, k) => (
            <span key={s.name} className="chat-chart-tip-row">
              {series.length > 1 && <span className={`chat-chart-key is-${k + 1}`} aria-hidden="true" />}
              {series.length > 1 ? `${s.name}: ` : ''}
              {formatValue(s.values[tip.index], unit)}
            </span>
          ))}
          {questionAt(tip.index) && <span className="chat-chart-tip-ask">Click to ask about it</span>}
        </div>
      )}
    </div>
  );
}

// One value out of a maximum, as a thin meter with the number above it
function Progress({ spec }) {
  const { ask, busy } = useChatActions();
  const [value] = spec.series[0].values;
  const share = Math.round((value / spec.max) * 100);
  const question = ask && spec.ask[0] ? spec.ask[0] : null;
  const body = (
    <>
      <span className="chat-progress-figure">
        <strong>{formatValue(value)}</strong> of {formatValue(spec.max, spec.unit)}
        <span className="chat-progress-share">{share}%</span>
      </span>
      <span
        className="chat-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={spec.max}
        aria-valuenow={value}
        aria-label={spec.series[0].name}
      >
        <span className="chat-progress-fill" style={{ width: `${share}%` }} />
      </span>
    </>
  );
  return question ? (
    <button type="button" className="chat-progress is-askable" disabled={busy} onClick={() => ask(question)} title={question}>
      {body}
    </button>
  ) : (
    <div className="chat-progress">{body}</div>
  );
}

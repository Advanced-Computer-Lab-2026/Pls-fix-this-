// The assistant's ```chart blocks: JSON the model writes, checked here before ChatChart draws it.
// Anything that isn't a small, finite chart is refused with a reason (the widget then shows a short
// note instead of a broken drawing). Plain JavaScript with no imports, so it is easy to test.
//   { "type": "bar" | "line" | "progress", "title": "GPA per year",
//     "labels": ["2023/2024", "2024/2025"], "series": [{ "name": "GPA", "values": [2.1, 1.8] }],
//     "unit": "h", "max": 140, "ask": ["Why did my GPA go up in 2024/2025?", …] }

export const CHART_TYPES = ['bar', 'line', 'progress'];
export const MAX_LABELS = 24;
export const MAX_SERIES = 4; // the validated categorical slots (chatbot.css --chart-1..4)
const MAX_TEXT = 80;
const MAX_ASK = 200;

const text = (value, max = MAX_TEXT) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// source: the block's text. Returns { spec } or { error }
export function parseChartSpec(source) {
  let raw;
  try {
    raw = JSON.parse(source);
  } catch {
    return { error: 'The chart data could not be read.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The chart data could not be read.' };
  if (!CHART_TYPES.includes(raw.type)) return { error: 'This kind of chart is not supported.' };

  const series = Array.isArray(raw.series) ? raw.series : [];
  if (!series.length) return { error: 'The chart has no numbers.' };
  if (series.length > MAX_SERIES) return { error: `A chart shows at most ${MAX_SERIES} series.` };

  const max = isNumber(raw.max) && raw.max > 0 ? raw.max : null;
  const base = { type: raw.type, title: text(raw.title), unit: text(raw.unit, 12) };

  if (raw.type === 'progress') {
    const value = series[0]?.values?.[0];
    if (!isNumber(value) || value < 0) return { error: 'The chart has no numbers.' };
    if (!max) return { error: 'A progress chart needs a "max".' };
    return {
      spec: {
        ...base,
        labels: [text(raw.labels?.[0]) || text(series[0].name) || base.title],
        series: [{ name: text(series[0].name) || base.title, values: [Math.min(value, max)] }],
        max,
        ask: [text(raw.ask?.[0], MAX_ASK)],
      },
    };
  }

  const labels = Array.isArray(raw.labels) ? raw.labels.map((label) => text(String(label ?? ''))) : [];
  if (!labels.length) return { error: 'The chart has no labels.' };
  if (labels.length > MAX_LABELS) return { error: `A chart shows at most ${MAX_LABELS} labels.` };

  const clean = [];
  for (const [index, one] of series.entries()) {
    const values = Array.isArray(one?.values) ? one.values : [];
    if (values.length !== labels.length || !values.every(isNumber)) {
      return { error: 'Each series needs one number per label.' };
    }
    // Bars and lines grow from a zero baseline (GPAs, hours, grades, money owed are never negative)
    if (values.some((value) => value < 0)) return { error: 'The chart can only show numbers from zero up.' };
    clean.push({ name: text(one.name) || `Series ${index + 1}`, values });
  }
  const ask = Array.isArray(raw.ask) ? labels.map((_, index) => text(raw.ask[index], MAX_ASK)) : labels.map(() => '');
  return { spec: { ...base, labels, series: clean, max, ask } };
}

// "Nice" axis ticks from 0 to at least `top`: about `count` round steps (1, 2, 2.5 or 5 × 10^n)
export function niceTicks(top, count = 4) {
  if (!(top > 0)) return [0, 1];
  const rough = top / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough);
  const ticks = [];
  for (let tick = 0; tick < top + step * 0.999; tick += step) ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}

// A value as the chart prints it: at most 2 decimals, with the unit
export const formatValue = (value, unit = '') => `${Number(value.toFixed(2))}${unit ? ` ${unit}` : ''}`;

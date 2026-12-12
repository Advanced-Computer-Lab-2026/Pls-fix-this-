// The assistant's answers the student can click: questions to ask next (chips, table rows, chart
// bars, diagram nodes), tables that sort, and the Living plan card, whose picks, what-if and save
// call /api/plan-recovery directly (never the assistant).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChatWidget } from './ChatWidget.jsx';
import { CHAT_ID_KEY } from './useChat.js';
import { parseChartSpec, niceTicks } from './chartSpec.js';
import { askLines } from './MermaidDiagram.jsx';
import { ToastProvider } from '../ui';
import { api } from '../../lib/api.js';
import { NEXT, recoveryWith } from '../../pages/graduation-plans/livingPlan.fixture.js';

vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(), stream: vi.fn(), del: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

vi.mock('thinking-orbs', async () => {
  const { createElement } = await import('react');
  return { ThinkingOrb: ({ state }) => createElement('span', { 'data-testid': 'thinking-orb', 'data-state': state }) };
});

// Mermaid can't lay out text in jsdom: it draws one flowchart node per "A[label]" it finds
vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    parse: vi.fn(async () => true),
    render: vi.fn(async (id, source) => ({
      svg: `<svg id="${id}">${[...source.matchAll(/(\w+)\[([^\]]+)\]/g)]
        .map(([, node, label]) => `<g class="node" data-id="${node}" id="${id}-flowchart-${node}-0"><rect></rect><text>${label}</text></g>`)
        .join('')}</svg>`,
    })),
  },
}));

const CHAT_A = 'a'.repeat(24);
const MESSAGES = '/chatbot/messages/stream';

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
  api.get.mockResolvedValue({ messages: [] });
  api.del.mockResolvedValue(null);
  api.stream.mockResolvedValue({ reply: 'Sure.', links: [], cards: [], chatId: CHAT_A });
});

function renderWidget() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/']}>
        <ChatWidget studentType="advising" userName="Omar Khaled" />
      </MemoryRouter>
    </ToastProvider>
  );
}

// Opens the widget on a chat whose last answer is this
async function openWith(answer) {
  window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
  api.get.mockResolvedValue({ messages: [{ role: 'user', content: 'Question', links: [] }, { role: 'assistant', links: [], ...answer }] });
  renderWidget();
  fireEvent.click(screen.getByTestId('chat-launcher'));
  await screen.findByText('Question');
}

const sentQuestion = () => api.stream.mock.calls.at(-1)?.[1]?.message;

describe('questions to click', () => {
  it('sends an ask chip as the next question', async () => {
    await openWith({ content: 'You can [ask why](#ask "Why is CSEN 702 in Summer 2027?") or keep going.' });
    fireEvent.click(screen.getByTestId('chat-ask'));
    await waitFor(() => expect(api.stream).toHaveBeenCalledWith(MESSAGES, expect.objectContaining({ message: 'Why is CSEN 702 in Summer 2027?' }), expect.any(Function)));
  });

  it('sorts a table by a column, and a row with a question sends it when clicked', async () => {
    await openWith({
      content:
        '| Course | Hours |\n|---|---|\n| [CSEN 702](#ask "Tell me about CSEN 702") | 4 |\n| DMET 501 | 12 |\n| NETW 501 | 2 |',
    });
    const rows = () => screen.getAllByRole('row').slice(1).map((row) => [...row.cells].map((cell) => cell.textContent));
    expect(rows()[0][0]).toContain('CSEN 702');

    const [, hours] = screen.getAllByTestId('chat-th');
    fireEvent.click(hours); // ascending, as numbers
    expect(rows().map((cells) => cells[1])).toEqual(['2', '4', '12']);
    fireEvent.click(hours); // descending
    expect(rows().map((cells) => cells[1])).toEqual(['12', '4', '2']);

    fireEvent.click(screen.getByTestId('chat-row'));
    await waitFor(() => expect(sentQuestion()).toBe('Tell me about CSEN 702'));
  });
});

describe('charts', () => {
  const chart = (spec) => `Here it is:\n\n\`\`\`chart\n${JSON.stringify(spec)}\n\`\`\``;

  it('draws a bar chart with a tooltip, and a bar with a question sends it', async () => {
    await openWith({
      content: chart({
        type: 'bar',
        title: 'GPA per year',
        labels: ['2023/2024', '2024/2025'],
        series: [{ name: 'GPA', values: [2.1, 1.8] }],
        ask: ['Why was 2023/2024 harder?', ''],
      }),
    });
    expect(screen.getByTestId('chat-chart').textContent).toContain('GPA per year');
    const [first, second] = screen.getAllByTestId('chat-chart-hit');
    expect(first.getAttribute('role')).toBe('button');
    expect(second.getAttribute('role')).toBe('img');
    fireEvent.mouseEnter(second);
    expect(screen.getByTestId('chat-chart').textContent).toContain('1.8');
    fireEvent.click(first);
    await waitFor(() => expect(sentQuestion()).toBe('Why was 2023/2024 harder?'));
  });

  it('shows the same numbers as a table, and a note instead of a broken chart', async () => {
    await openWith({
      content: `${chart({ type: 'line', labels: ['W', 'S'], series: [{ name: 'Hours', values: [18, 24] }] })}\n\n\`\`\`chart\n{"type":"pie"}\n\`\`\``,
    });
    fireEvent.click(screen.getByText('Show the numbers'));
    const table = within(screen.getByTestId('chat-chart')).getByRole('table');
    expect(table.textContent).toContain('24');
    expect(screen.getByTestId('chat-chart-error').textContent).toBe('This kind of chart is not supported.');
  });

  it('checks the spec before drawing: types, one number per label, from zero up, at most 4 series', () => {
    expect(parseChartSpec('not json').error).toBeTruthy();
    expect(parseChartSpec('{"type":"bar","labels":["a"],"series":[{"name":"x","values":[1,2]}]}').error).toMatch(/one number per label/);
    expect(parseChartSpec('{"type":"bar","labels":["a"],"series":[{"name":"x","values":[-1]}]}').error).toMatch(/zero/);
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `s${i}`, values: [1] }));
    expect(parseChartSpec(JSON.stringify({ type: 'bar', labels: ['a'], series: five })).error).toMatch(/at most 4/);
    expect(parseChartSpec('{"type":"progress","series":[{"name":"Hours","values":[96]}]}').error).toMatch(/max/);
    const { spec } = parseChartSpec('{"type":"progress","series":[{"name":"Hours","values":[96]}],"max":140,"unit":"h"}');
    expect(spec.series[0].values).toEqual([96]);
    expect(niceTicks(1.8)).toEqual([0, 0.5, 1, 1.5, 2]);
  });
});

describe('diagrams', () => {
  it('draws a Mermaid diagram whose "%% ask" nodes send their question', async () => {
    expect(askLines('graph LR\n  A[Now] --> B[Summer]\n  %% ask B: Why Summer?')).toEqual({ B: 'Why Summer?' });
    await openWith({ content: '```mermaid\ngraph LR\n  A[Winter 2026] --> B[Summer 2027]\n  %% ask B: Why is it in Summer 2027?\n```' });
    const diagram = screen.getByTestId('chat-mermaid');
    await waitFor(() => expect(diagram.dataset.state).toBe('ready'));
    const node = diagram.querySelector('g.node[data-id="B"]');
    expect(node.getAttribute('role')).toBe('button');
    expect(diagram.querySelector('g.node[data-id="A"]').getAttribute('role')).toBeNull();
    fireEvent.click(node);
    await waitFor(() => expect(sentQuestion()).toBe('Why is it in Summer 2027?'));
  });
});

// ---------- The Living plan card ----------

describe('the Living plan card', () => {
  it('walks a new answer through the path one card at a time, ending on the final path and its link', async () => {
    api.stream.mockResolvedValue({
      reply: 'You still graduate on time.',
      links: [],
      cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }],
      chatId: CHAT_A,
    });
    renderWidget();
    fireEvent.click(screen.getByTestId('chat-launcher'));
    fireEvent.click(screen.getAllByTestId('chat-suggestion')[3]);

    // The steps on top: graduation, each course, the path
    const overview = await screen.findByTestId('chat-lp-overview');
    expect(screen.getAllByTestId('chat-lp-step').map((dot) => dot.textContent)).toEqual(['1Graduation', '2CSEN 601', '3Your path']);
    // 1. Where graduation lands, in one line, and nothing else yet
    expect(overview.textContent).toContain("You're still on track to graduate");
    const grad = within(overview).getByTestId('chat-lp-graduation');
    expect(grad.textContent).toContain('Semester 10');
    expect(grad.textContent).toContain('On time');
    expect(overview.textContent).not.toContain('From earlier in this chat');
    expect(screen.queryByTestId('chat-lp-course-step')).toBeNull();

    // 2. One course on its own card: what happened, where it goes and why, the options with their cost
    fireEvent.click(screen.getByTestId('chat-lp-start'));
    const course = screen.getByTestId('chat-lp-course-step');
    expect(course.textContent).toContain('Course 1 of 1');
    expect(course.textContent).toContain('Failed · F');
    expect(course.textContent).toContain('Keeps your graduation on time');
    const chips = within(course).getAllByTestId('chat-lp-option');
    expect(chips.map((chip) => chip.textContent)).toEqual(['Summer R1 26/27Our pick', 'Winter 27/28+1 sem']);
    expect(chips[0].getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('chat-lp-overview')).toBeNull();
    // The step before is ticked, and its dot goes back to it
    const [first] = screen.getAllByTestId('chat-lp-step');
    expect(first.className).toContain('is-done');
    fireEvent.click(first);
    expect(screen.getByTestId('chat-lp-overview')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chat-lp-start'));

    // 3. The final path: the courses on a timeline, ending at graduation, and the main button
    fireEvent.click(screen.getByTestId('chat-lp-next'));
    const final = screen.getByTestId('chat-lp-final');
    expect(within(final).getByTestId('chat-lp-headline').textContent).toBe('Your path is ready');
    const timeline = within(final).getByTestId('chat-lp-timeline');
    expect(timeline.textContent).toContain('Summer R1 26/27');
    expect(timeline.textContent).toContain('CSEN 601');
    expect(timeline.textContent).toContain('Graduation');
    expect(within(final).getByTestId('chat-lp-save').textContent).toContain('Continue with this path');

    // The message ends with one link to the Living plan page, after the cards, even when the answer had none
    const [pill] = screen.getAllByTestId('chat-link');
    expect(pill.getAttribute('href')).toBe('/my-graduation-plan/living-plan');
    expect(screen.getAllByTestId('chat-link')).toHaveLength(1);
    expect(final.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens a card from an earlier visit on the final path; tapping another option previews it without asking the assistant', async () => {
    await openWith({ content: 'Here is your path.', cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }] });
    const final = screen.getByTestId('chat-lp-final');
    expect(within(final).getByTestId('chat-lp-graduation').textContent).toContain('Semester 10');
    // From an earlier visit: it says so and can load the plan again
    expect(final.textContent).toContain('From earlier in this chat');

    // A course on the timeline opens its card again
    fireEvent.click(within(final).getByTestId('chat-lp-revisit'));
    const course = screen.getByTestId('chat-lp-course-step');
    api.post.mockResolvedValue({ recovery: recoveryWith(NEXT) });
    const [, next] = within(course).getAllByTestId('chat-lp-option');
    fireEvent.click(next);
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/plan-recovery/mine/preview', {
        choices: [{ courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Winter' }],
      })
    );
    // The card shows the new place and what it costs, right away
    await waitFor(() => expect(within(course).getAllByTestId('chat-lp-option')[1].getAttribute('aria-checked')).toBe('true'));
    expect(course.textContent).toContain('Our pick would be Summer Round 1 2026/2027');
    const grad = within(course).getByTestId('chat-lp-graduation');
    expect(grad.textContent).toContain('Semester 11');
    expect(grad.textContent).toContain('1 semester later');
    expect(api.stream).not.toHaveBeenCalled();
  });

  it('saves the path only after the student confirms, then says so', async () => {
    await openWith({ content: 'Try this.', cards: [{ type: 'livingPlan', variant: 'preview', recovery: recoveryWith(NEXT) }] });
    expect(screen.getByTestId('chat-lp-headline').textContent).toBe('A path to try');
    api.put.mockResolvedValue({ recovery: recoveryWith(NEXT, { savedAt: '2026-12-11T10:00:00Z' }) });

    fireEvent.click(screen.getByTestId('chat-lp-save'));
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByTestId('chat-lp-confirm')).getByTestId('chat-lp-confirm-save'));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/plan-recovery/mine', {
        choices: [{ courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Winter' }],
      })
    );
    await waitFor(() => expect(screen.getByTestId('chat-lp-save-state').textContent).toContain('Saved'));
    expect(screen.getByTestId('chat-lp-headline').textContent).toBe('Saved · your Advisor was told');
    // Nothing left to save: the main button goes, undo stays
    expect(screen.queryByTestId('chat-lp-save')).toBeNull();
    expect(screen.getByTestId('chat-lp-undo')).toBeTruthy();
  });

  it('asks the assistant about a course with its ✨ button; the path has no extra panels', async () => {
    await openWith({ content: 'Here.', cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }] });
    expect(screen.queryByTestId('chat-lp-path-toggle')).toBeNull();
    expect(screen.queryByTestId('chat-lp-what-if-toggle')).toBeNull();

    fireEvent.click(screen.getByTestId('chat-lp-revisit'));
    fireEvent.click(screen.getByTestId('chat-lp-ask'));
    await waitFor(() => expect(sentQuestion()).toMatch(/^Why is CSEN 601 placed in Summer Round 1 2026\/2027\?/));
  });
});

describe('the semester planner card', () => {
  const week = (n, from, official, personal, items = [], classes = 12) => ({
    week: n, from, to: from, classes, official, personal, total: official + personal,
    level: official + personal >= 38 ? 'peak' : official + personal >= 28 ? 'high' : official + personal >= 18 ? 'moderate' : 'light',
    items,
  });
  const load = {
    term: { name: 'Winter 2026/2027' },
    today: '2026-12-12',
    levels: { moderate: 18, high: 28, peak: 38 },
    currentWeek: 2,
    peakWeek: 3,
    weeks: [
      week(1, '2026-09-19', 12, 0),
      week(2, '2026-09-26', 12, 3, [
        { title: 'CSEN 701 quiz', kind: 'quiz', source: 'personal', date: '2026-09-29', startTime: '10:00', endTime: '10:45', points: 3 },
      ]),
      week(3, '2026-10-03', 18, 4, [
        { title: 'CSEN 702 Midterm', kind: 'midterm', source: 'official', date: '2026-10-04', startTime: '09:00', endTime: '11:00', points: 6 },
        { title: 'DB project due', kind: 'project', source: 'personal', date: '2026-10-08', startTime: null, endTime: null, points: 4 },
      ]),
    ],
  };

  it("draws a bar per week, opens on this week, and shows a quiz with its start and end time", async () => {
    await openWith({ content: 'Week 3 is your busiest.', cards: [{ type: 'semesterLoad', load }] });
    const bars = screen.getAllByTestId('chat-sl-bar');
    expect(bars).toHaveLength(3);
    expect(bars[1].getAttribute('aria-pressed')).toBe('true');
    expect(bars[2].getAttribute('aria-label')).toBe('Week 3: Moderate · 18 official + 4 personal points');
    // the busiest week says so above its bar
    expect(bars[2].previousElementSibling?.textContent).toBe('Peak');

    const items = () => screen.getAllByTestId('chat-sl-item').map((item) => item.textContent);
    expect(items()).toEqual(['CSEN 701 quiz · Tue 10:00–10:45Personal', '12 classes · Sat–ThuOfficial']);
  });

  it('opens another week when its bar is clicked, and asks about it', async () => {
    await openWith({ content: 'Here it is.', cards: [{ type: 'semesterLoad', load }] });
    fireEvent.click(screen.getAllByTestId('chat-sl-bar')[2]);
    const panel = screen.getByTestId('chat-sl-week');
    expect(within(panel).getByText('Week 3')).toBeTruthy();
    expect(screen.getAllByTestId('chat-sl-item').map((item) => item.textContent)).toEqual([
      'CSEN 702 Midterm · Sun 09:00–11:00Official',
      'DB project due · ThuPersonal',
      '12 classes · Sat–ThuOfficial',
    ]);
    fireEvent.click(screen.getByTestId('chat-sl-ask'));
    await waitFor(() => expect(sentQuestion()).toBe('What should I focus on in week 3?'));
  });
});

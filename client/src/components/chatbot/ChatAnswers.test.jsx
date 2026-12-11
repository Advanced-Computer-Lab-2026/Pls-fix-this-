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
  it('shows the path with the graduation card, and picking another option previews it without asking the assistant', async () => {
    await openWith({ content: 'Here is your path.', cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }] });
    const card = screen.getByTestId('chat-lp');
    expect(card.textContent).toContain("You're still on track to graduate");
    expect(within(card).getByTestId('chat-lp-graduation').textContent).toContain('Semester 10');
    // From an earlier visit: it says so and can load the plan again
    expect(card.textContent).toContain('From earlier in this chat');

    api.post.mockResolvedValue({ recovery: recoveryWith(NEXT) });
    fireEvent.click(within(card).getByTestId('chat-lp-change'));
    const [, next] = within(card).getAllByTestId('chat-lp-option');
    fireEvent.click(next);
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/plan-recovery/mine/preview', {
        choices: [{ courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Winter' }],
      })
    );
    await waitFor(() => expect(within(card).getByTestId('chat-lp-graduation').textContent).toContain('Semester 11'));
    expect(api.stream).not.toHaveBeenCalled();
  });

  it('saves the path only after the student confirms', async () => {
    await openWith({ content: 'Try this.', cards: [{ type: 'livingPlan', variant: 'preview', recovery: recoveryWith(NEXT) }] });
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
  });

  it('asks the assistant about a course, and tries "what if" on this term\'s courses', async () => {
    await openWith({ content: 'Here.', cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }] });
    fireEvent.click(screen.getByTestId('chat-lp-ask'));
    await waitFor(() => expect(sentQuestion()).toMatch(/^Why is CSEN 601 placed in Summer Round 1 2026\/2027\?/));

    api.post.mockResolvedValue({ recovery: { ...recoveryWith(), whatIf: ['CSEN 701'] } });
    fireEvent.click(screen.getByTestId('chat-lp-what-if-toggle'));
    fireEvent.click(screen.getByTestId('chat-lp-what-if-course'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/plan-recovery/mine/what-if', { courseCodes: ['CSEN 701'] }));
  });

  it('lets a course on the path be clicked to light up its links and ask about it', async () => {
    await openWith({ content: 'Here.', cards: [{ type: 'livingPlan', variant: 'current', recovery: recoveryWith() }] });
    fireEvent.click(screen.getByTestId('chat-lp-path-toggle'));
    const retake = screen.getAllByText('CSEN 601').find((el) => el.closest('.lp-course'));
    fireEvent.click(retake.closest('.lp-course'));
    fireEvent.click(screen.getByTestId('chat-lp-ask-course'));
    await waitFor(() => expect(sentQuestion()).toMatch(/^Tell me about CSEN 601 in my path: why is it in Summer Round 1 2026\/2027/));
  });
});

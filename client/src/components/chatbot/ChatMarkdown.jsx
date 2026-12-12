// An answer's text as Markdown (GitHub flavour: tables, lists, bold…). Raw HTML and images are never
// rendered. Besides plain Markdown, the assistant has a few things the student can click:
//   [label](#ask "question")  a chip that sends the question as the student's next message
//   [Page](/path)             a link inside the app (the server already removed any it may not open)
//   tables                    sortable by any column; a row with an ask chip can be clicked whole
//   ```chart / ```mermaid     a chart (ChatChart) or a diagram (MermaidDiagram), clickable too
import { Children, cloneElement, isValidElement, useMemo, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link } from 'react-router-dom';
import { Icon } from '../ui';
import { ChatChart } from './ChatChart.jsx';
import { MermaidDiagram } from './MermaidDiagram.jsx';
import { useChatActions } from './ChatActionsContext.js';

const REMARK_PLUGINS = [remarkGfm];

// The text of a Markdown syntax-tree node (hast), for sorting and for questions
const textOf = (node) => (node?.type === 'text' ? node.value : (node?.children ?? []).map(textOf).join(''));
const elements = (node, tag) => (node?.children ?? []).filter((child) => child.type === 'element' && child.tagName === tag);

// The first ask link inside a node: its question (the title, or the label)
function askIn(node) {
  if (node?.type !== 'element') return null;
  if (node.tagName === 'a' && node.properties?.href === '#ask') return node.properties.title || textOf(node);
  for (const child of node.children ?? []) {
    const found = askIn(child);
    if (found) return found;
  }
  return null;
}

function AskChip({ question, children }) {
  const { ask, busy } = useChatActions();
  if (!ask) return <span>{children}</span>;
  return (
    <button
      type="button"
      className="chat-ask"
      title={question}
      disabled={busy}
      onClick={(event) => {
        event.stopPropagation(); // not the table row's click too
        ask(question);
      }}
      data-testid="chat-ask"
    >
      {children}
      <Icon name="sparkle" size={12} />
    </button>
  );
}

// A number at the start of a cell ("3.5", "24 h", "EGP 1,200"), or null
const numberIn = (text) => {
  const match = String(text).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
};

function SortableTable({ node, children }) {
  const { ask, busy } = useChatActions();
  const [sort, setSort] = useState(null); // { column, direction: 1 | -1 }

  const headRow = elements(elements(node, 'thead')[0], 'tr')[0];
  const headers = elements(headRow, 'th').map(textOf);
  const bodyNode = elements(node, 'tbody')[0];
  const rowNodes = elements(bodyNode, 'tr');
  const parts = Children.toArray(children).filter(isValidElement);
  const body = parts.find((part) => part.type === 'tbody');
  const rows = body ? Children.toArray(body.props.children).filter(isValidElement) : [];

  const order = useMemo(() => {
    const indexes = rows.map((_, index) => index);
    if (!sort || rows.length !== rowNodes.length) return indexes;
    const cell = (index) => textOf(elements(rowNodes[index], 'td')[sort.column]).trim();
    const numeric = indexes.every((index) => !cell(index) || numberIn(cell(index)) != null);
    return indexes.sort((a, b) => {
      const result = numeric
        ? (numberIn(cell(a)) ?? -Infinity) - (numberIn(cell(b)) ?? -Infinity)
        : cell(a).localeCompare(cell(b), undefined, { numeric: true });
      return result * sort.direction;
    });
  }, [sort, rows.length, rowNodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortBy = (column) =>
    setSort((current) => (current?.column === column ? (current.direction === 1 ? { column, direction: -1 } : null) : { column, direction: 1 }));

  return (
    <div className="chat-table-wrap">
      <table className="chat-table">
        <thead>
          <tr>
            {headers.map((header, column) => {
              const sorted = sort?.column === column ? sort.direction : 0;
              return (
                <th key={`${header}-${column}`} scope="col" aria-sort={sorted === 1 ? 'ascending' : sorted === -1 ? 'descending' : undefined}>
                  <button type="button" className="chat-th" onClick={() => sortBy(column)} data-testid="chat-th">
                    {header}
                    <Icon name={sorted === -1 ? 'chevron-up' : 'chevron-down'} size={12} className={sorted ? 'is-on' : ''} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {order.map((index) => {
            const row = rows[index];
            const question = ask ? askIn(rowNodes[index]) : null;
            if (!question) return cloneElement(row, { key: index });
            return cloneElement(row, {
              key: index,
              className: 'is-askable',
              tabIndex: 0,
              title: question,
              'aria-disabled': busy || undefined,
              onClick: () => !busy && ask(question),
              onKeyDown: (event) => {
                if (event.target === event.currentTarget && event.key === 'Enter' && !busy) ask(question);
              },
              'data-testid': 'chat-row',
            });
          })}
        </tbody>
      </table>
    </div>
  );
}

// The fenced block's language and text, from the <pre><code class="language-x"> node
function fenced(node) {
  const code = elements(node, 'code')[0];
  const language = (code?.properties?.className ?? []).find((name) => String(name).startsWith('language-'));
  return { language: language ? String(language).slice('language-'.length) : null, text: textOf(code).replace(/\n$/, '') };
}

function InlineLink({ to, children }) {
  const { onNavigate } = useChatActions();
  return (
    <Link to={to} onClick={onNavigate} className="chat-inline-link">
      {children}
    </Link>
  );
}

// One set for every answer, so typing in the chat never redraws a chart or a diagram
const COMPONENTS = {
  a({ node, href = '', title, children }) {
    if (href === '#ask') return <AskChip question={title || textOf(node)}>{children}</AskChip>;
    if (href.startsWith('/')) return <InlineLink to={href}>{children}</InlineLink>;
    return <span>{children}</span>;
  },
  pre({ node, children }) {
    const { language, text: source } = fenced(node);
    if (language === 'chart') return <ChatChart source={source} />;
    if (language === 'mermaid') return <MermaidDiagram source={source} />;
    return <pre className="chat-pre">{children}</pre>;
  },
  table: SortableTable,
};

export function ChatMarkdown({ text }) {
  return (
    <div className="chat-markdown">
      <Markdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS} skipHtml disallowedElements={['img']} unwrapDisallowed>
        {text}
      </Markdown>
    </div>
  );
}

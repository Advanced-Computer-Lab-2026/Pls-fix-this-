// A ```mermaid block of an answer: a timeline, a gantt chart or a small flowchart, drawn by Mermaid.
// Mermaid is large, so it is loaded the first time a diagram appears (its own chunk). It runs with
// securityLevel 'strict' (labels are sanitised, no scripts, no click callbacks; the server's answer
// guard also refuses click/href lines). Clickable nodes come from comment lines the assistant adds:
//   %% ask B: Why is CSEN 702 in Summer 2027?
// after drawing, node B (a flowchart node, or a gantt task with that id) sends that question.
import { useEffect, useId, useRef, useState } from 'react';
import { useChatActions } from './ChatActionsContext.js';

const ASK_LINE = /^\s*%%\s*ask\s+([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/gm;

// { nodeId: question } from the diagram's "%% ask" lines
export function askLines(source = '') {
  const asks = {};
  for (const [, node, question] of String(source).matchAll(ASK_LINE)) asks[node] = question.slice(0, 200);
  return asks;
}

let loading = null;
const loadMermaid = () => {
  loading ??= import('mermaid').then((module) => module.default);
  return loading;
};

const isDark = () => document.documentElement.dataset.theme === 'dark';

// The drawn elements of one node: a flowchart node (data-id, or an id like "flowchart-B-3") or a
// gantt task (its id). Node ids are letters, digits, _ and - only (ASK_LINE), so they need no escaping
function nodeElements(svg, node) {
  if (!svg) return [];
  const found = svg.querySelectorAll(
    `g.node[data-id="${node}"], g.node[id*="flowchart-${node}-"], rect.task[id="${node}"], text[id="${node}-text"]`
  );
  return [...new Set(found)];
}

export function MermaidDiagram({ source }) {
  const { ask, busy } = useChatActions();
  const holder = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | error
  const [dark, setDark] = useState(isDark);
  const renderId = `chat-mermaid-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Draw again when the app switches between light and dark
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = await loadMermaid();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'dark' : 'neutral',
          fontFamily: 'inherit',
          // Natural size: shrunk to the panel's width, a wide diagram's words would be unreadable
          flowchart: { useMaxWidth: false, htmlLabels: false },
          gantt: { useMaxWidth: false },
          timeline: { useMaxWidth: false },
        });
        if (!(await mermaid.parse(source, { suppressErrors: true }))) throw new Error('unreadable');
        const { svg } = await mermaid.render(renderId, source);
        if (cancelled || !holder.current) return;
        holder.current.innerHTML = svg;
        const drawn = holder.current.querySelector('svg');
        drawn?.setAttribute('role', 'img');
        drawn?.setAttribute('aria-label', 'Diagram');
        for (const [node, question] of Object.entries(askLines(source))) {
          for (const element of nodeElements(drawn, node)) {
            element.classList.add('chat-mermaid-askable');
            element.setAttribute('tabindex', '0');
            element.setAttribute('role', 'button');
            element.setAttribute('aria-label', `Ask: ${question}`);
            const send = () => !busyRef.current && ask?.(question);
            element.addEventListener('click', send);
            element.addEventListener('keydown', (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                send();
              }
            });
          }
        }
        setState('ready');
      } catch {
        // Mermaid leaves its error drawing in the page when a render fails
        document.getElementById(`d${renderId}`)?.remove();
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, dark, renderId, ask]);

  return (
    <figure className="chat-mermaid" data-testid="chat-mermaid" data-state={state}>
      {state === 'loading' && <span className="chat-mermaid-loading">Drawing the diagram…</span>}
      {state === 'error' ? (
        <pre className="chat-mermaid-source" aria-label="The diagram could not be drawn; its text">
          {source}
        </pre>
      ) : (
        <div ref={holder} className="chat-mermaid-svg" />
      )}
      {state === 'ready' && Object.keys(askLines(source)).length > 0 && (
        <figcaption className="chat-mermaid-hint">Click a highlighted step to ask about it</figcaption>
      )}
    </figure>
  );
}

import { createContext, Fragment, isValidElement, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Skeleton } from './Spinner.jsx';
import { EmptyState } from './Panel.jsx';
import { FilterRow } from './Toolbar.jsx';
import './DataTable.css';

// A table of records.
//   columns: [{ key, header, render?(row), align?: 'end', width?, wrap? }]
//   fit: the data columns share the width evenly (each up to a sensible size, so a table with few
//     columns doesn't stretch), the button columns sit at the very right, and any width left over
//     goes between the two. On by default where TableFitContext says so (the Administrator's pages).
//     column.action marks a button column (a column keyed 'actions' or 'publish' is one too);
//     column.wrap gives a long-text column more room
//   rows, rowKey(row) -> unique key
//   onRowClick(row): makes rows clickable (mouse, touch and keyboard: Enter or Space)
//   loading: skeleton rows in the shape of the real ones, so nothing jumps when data arrives
//   empty: { title, text, action } shown when there are no rows
// footer: an optional closing row (a total or summary), as { [column key]: what to show in that column }
// columnFilters: { [column key]: <FilterSelect … /> }: that column's header becomes its filter (the
//   header text with a funnel; set, it shows the value and an × to clear it)
// expandedKey + renderExpanded(row): the row whose key is expandedKey opens in place, with what
//   renderExpanded returns in a full-width row right under it (e.g. a request's history)
// A loading cell shaped like the real one (column.skeleton), so a row is as tall loading as loaded:
//   'two'    a value with a second line under it (a code over a name)
//   'button' a small button
//   none     one line of text
function SkeletonCell({ kind, width }) {
  if (kind === 'two') {
    return (
      <span className="cell-two table-skeleton-two">
        <Skeleton width="4.5rem" />
        <Skeleton width={width} height="0.75rem" />
      </span>
    );
  }
  if (kind === 'button') return <Skeleton width="5.5rem" height="2rem" radius="var(--radius-sm)" />;
  return <Skeleton width={width} />;
}

// Tables fit their columns to their content when this is true (the app shell sets it for a role)
export const TableFitContext = createContext(false);

// Fitted tables: each data column as wide as its widest content plus the same extra space, so the
// gap between every pair of columns is equal (Account → Role as Role → Status). The extra is capped,
// so a table with few columns doesn't spread them across the screen; what is left over goes to the
// empty column before the buttons. Measured after each render and when the table is resized; below
// 64rem the table is left to the usual layout.
const MAX_EXTRA_REM = 10;
const WRAP_COLUMN_REM = 22;
function useEqualGaps(enabled, frameRef, dataCount, wrapCols, deps) {
  const [widths, setWidths] = useState(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!enabled || !frame) {
      setWidths(null);
      return undefined;
    }
    const measure = () => {
      const table = frame.querySelector('table');
      if (!table?.tHead || window.matchMedia('(max-width: 64rem)').matches) {
        setWidths((w) => (w ? null : w));
        return;
      }
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      // Each column's full width: lay the table out once at its content's size (no set widths, no
      // wrapping), read the widths, then put it back; all before the browser draws, so nothing flickers
      const headCells = [...table.tHead.rows[0].cells];
      const saved = headCells.map((th) => th.style.width);
      headCells.forEach((th) => {
        th.style.width = '';
      });
      table.classList.add('table-measuring');
      // a long-text column: as wide as its longest text, but no wider than WRAP_COLUMN_REM (then it wraps)
      const naturals = Array.from({ length: dataCount }, (_, i) => {
        const full = headCells[i]?.getBoundingClientRect().width ?? 0;
        return wrapCols[i] ? Math.min(full, WRAP_COLUMN_REM * rem) : full;
      });
      table.classList.remove('table-measuring');
      headCells.forEach((th, i) => {
        th.style.width = saved[i];
      });
      // the button columns: everything after the empty column
      const actions = headCells.slice(dataCount + 1).reduce((sum, th) => sum + th.offsetWidth, 0);
      let leftover = frame.clientWidth - actions - naturals.reduce((a, b) => a + b, 0);
      // Too tight: the long-text columns give up width first (down to a readable 14rem), so short
      // values like names never have to break
      for (let i = 0; i < dataCount && leftover < 0; i += 1) {
        if (!wrapCols[i]) continue;
        const give = Math.min(-leftover, naturals[i] - 14 * rem);
        if (give > 0) {
          naturals[i] -= give;
          leftover += give;
        }
      }
      const extra = Math.max(0, Math.min(leftover / dataCount, MAX_EXTRA_REM * rem));
      const next = naturals.map((n) => Math.ceil(n + extra));
      setWidths((w) => (w && w.length === next.length && w.every((x, i) => Math.abs(x - next[i]) < 2) ? w : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, dataCount, ...deps]);
  return widths;
}

// Nothing to show: no value, or only a dash (as text or in a span)
const DASHES = ['—', '-'];
function isEmptyCell(content) {
  if (content === null || content === undefined || content === false || content === '') return true;
  if (typeof content === 'string') return DASHES.includes(content.trim());
  if (isValidElement(content) && typeof content.props?.children === 'string') return DASHES.includes(content.props.children.trim());
  return false;
}

//   column.skeleton: how its loading cell looks ('two' | 'button'), see SkeletonCell
export function DataTable({ columns, rows = [], rowKey = (row) => row._id, onRowClick, loading = false, empty, label, footer, columnFilters, expandedKey, renderExpanded, fit }) {
  const clickable = Boolean(onRowClick);
  const fitByDefault = useContext(TableFitContext);
  const fitted = fit ?? fitByDefault;
  // Fitted: the button columns at the end, the data columns before them, and an empty column
  // between the two that takes the width left over
  const isAction = (col) => col.action ?? ['actions', 'publish'].includes(col.key);
  let fillAt = columns.length;
  while (fitted && fillAt > 0 && isAction(columns[fillAt - 1])) fillAt -= 1;
  const dataCount = Math.max(1, fillAt);
  const withFill = (cells, Tag = 'td') =>
    fitted ? [...cells.slice(0, fillAt), <Tag key="table-fill" className="table-fill" aria-hidden="true" />, ...cells.slice(fillAt)] : cells;
  // each data column's equal share of the width, as if there were at least 5 columns: a table with
  // only a few doesn't stretch them across the screen (the rest goes to the empty column)
  const frameRef = useRef(null);
  const measured = useEqualGaps(
    fitted && !loading && rows.length > 0,
    frameRef,
    fillAt,
    columns.slice(0, fillAt).map((col) => Boolean(col.wrap)),
    [rows, columns, expandedKey]
  );
  // before it is measured (and while loading), an equal share as if there were at least 5 columns
  const shareOf = (col, i) =>
    col.width ??
    (fitted && !isAction(col) ? (measured?.[i] != null ? measured[i] : `${(100 / Math.max(dataCount, 5)).toFixed(2)}%`) : undefined);
  const cellClass = (col, extra) =>
    [col.align === 'end' && 'align-end', fitted && isAction(col) && 'cell-action', col.wrap && 'cell-wrap', extra].filter(Boolean).join(' ') || undefined;

  function onKeyDown(event, row) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick(row);
    }
  }

  const emptyState = empty && (
    <EmptyState icon={empty.icon} title={empty.title} action={empty.action}>
      {empty.text}
    </EmptyState>
  );
  // Without header filters an empty list is just the message. With them the headers stay, so a
  // filter that left nothing can be changed or cleared right there.
  const isEmpty = !loading && rows.length === 0 && empty;
  if (isEmpty && !columnFilters) return emptyState;
  // Column filters show in the site's filter row above the table, like every other list's filters
  const filterRow = columnFilters && (
    <div className="table-filters">
      <FilterRow filters={Object.values(columnFilters)} />
    </div>
  );
  if (isEmpty) {
    return (
      <>
        {filterRow}
        {emptyState}
      </>
    );
  }

  return (
    <>
    {filterRow}
    <div className="table-frame" ref={frameRef}>
      <table className={`table${clickable ? ' table-clickable' : ''}${fitted ? ' table-fit' : ''}`} aria-label={label} aria-busy={loading || undefined}>
        <thead>
          <tr>
            {withFill(
              columns.map((col, i) => (
                <th key={col.key} scope="col" className={cellClass(col)} style={{ width: shareOf(col, i) }}>
                  {col.header}
                </th>
              )),
              'th'
            )}
          </tr>
        </thead>
        {!isEmpty && (
          <>
            <tbody>
              {loading
                ? Array.from({ length: 5 }, (_, i) => (
                    <tr key={i} className="table-skeleton-row">
                      {withFill(
                        columns.map((col) => (
                          <td key={col.key} className={cellClass(col)}>
                            <SkeletonCell kind={col.skeleton} width={`${50 + ((i * 17 + col.key.length * 7) % 40)}%`} />
                          </td>
                        ))
                      )}
                    </tr>
                  ))
                : rows.map((row) => {
                    const key = rowKey(row);
                    const expanded = Boolean(renderExpanded) && key === expandedKey;
                    return (
                      <Fragment key={key}>
                        <tr
                          onClick={clickable ? () => onRowClick(row) : undefined}
                          onKeyDown={clickable ? (event) => onKeyDown(event, row) : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          aria-expanded={renderExpanded ? expanded : undefined}
                          className={expanded ? 'is-expanded' : undefined}
                        >
                          {withFill(columns.map((col) => {
                            const content = col.render ? col.render(row) : row[col.key];
                            // An empty cell shows a dash in the middle of its column
                            if (isEmptyCell(content)) {
                              return (
                                <td key={col.key} className={cellClass({ ...col, align: undefined }, 'cell-empty')}>
                                  —
                                </td>
                              );
                            }
                            return (
                              <td key={col.key} className={cellClass(col, col.align === 'end' && 'tabular')}>
                                {content}
                              </td>
                            );
                          }))}
                        </tr>
                        {expanded && (
                          <tr className="table-expanded">
                            <td colSpan={columns.length + (fitted ? 1 : 0)}>{renderExpanded(row)}</td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
            </tbody>
            {footer && !loading && (
              <tfoot>
                <tr>
                  {withFill(
                    columns.map((col) => (
                      <td key={col.key} className={cellClass(col, col.align === 'end' && 'tabular')}>
                        {footer[col.key] ?? null}
                      </td>
                    ))
                  )}
                </tr>
              </tfoot>
            )}
              </>
        )}
      </table>
      {isEmpty && emptyState}
    </div>
    </>
  );
}

import { Fragment, isValidElement } from 'react';
import { Skeleton } from './Spinner.jsx';
import { EmptyState } from './Panel.jsx';
import { FilterRow } from './Toolbar.jsx';
import './DataTable.css';

// A table of records.
//   columns: [{ key, header, render?(row), align?: 'end', width? }]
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

// Nothing to show: no value, or only a dash (as text or in a span)
const DASHES = ['—', '-'];
function isEmptyCell(content) {
  if (content === null || content === undefined || content === false || content === '') return true;
  if (typeof content === 'string') return DASHES.includes(content.trim());
  if (isValidElement(content) && typeof content.props?.children === 'string') return DASHES.includes(content.props.children.trim());
  return false;
}

//   column.skeleton: how its loading cell looks ('two' | 'button'), see SkeletonCell
export function DataTable({ columns, rows = [], rowKey = (row) => row._id, onRowClick, loading = false, empty, label, footer, columnFilters, expandedKey, renderExpanded }) {
  const clickable = Boolean(onRowClick);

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
    <div className="table-frame">
      <table className={`table${clickable ? ' table-clickable' : ''}`} aria-label={label} aria-busy={loading || undefined}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={col.align === 'end' ? 'align-end' : undefined}
                style={{ width: col.width }}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        {!isEmpty && (
          <>
            <tbody>
              {loading
                ? Array.from({ length: 5 }, (_, i) => (
                    <tr key={i} className="table-skeleton-row">
                      {columns.map((col) => (
                        <td key={col.key} className={col.align === 'end' ? 'align-end' : undefined}>
                          <SkeletonCell kind={col.skeleton} width={`${50 + ((i * 17 + col.key.length * 7) % 40)}%`} />
                        </td>
                      ))}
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
                          {columns.map((col) => {
                            const content = col.render ? col.render(row) : row[col.key];
                            // An empty cell shows a dash in the middle of its column
                            if (isEmptyCell(content)) {
                              return (
                                <td key={col.key} className="cell-empty">
                                  —
                                </td>
                              );
                            }
                            return (
                              <td key={col.key} className={col.align === 'end' ? 'align-end tabular' : undefined}>
                                {content}
                              </td>
                            );
                          })}
                        </tr>
                        {expanded && (
                          <tr className="table-expanded">
                            <td colSpan={columns.length}>{renderExpanded(row)}</td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
            </tbody>
            {footer && !loading && (
              <tfoot>
                <tr>
                  {columns.map((col) => (
                    <td key={col.key} className={col.align === 'end' ? 'align-end tabular' : undefined}>
                      {footer[col.key] ?? null}
                    </td>
                  ))}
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

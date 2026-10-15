import { Icon } from './Icon.jsx';
import './DataTable.css';

// numeric: right-aligned tabular figures. nowrap: keep a short value (name, email, id, date) on one
// line; the table scrolls sideways before such a value breaks.
const cellClass = (col) => [col.numeric && 'is-numeric', (col.nowrap || col.numeric) && 'is-nowrap'].filter(Boolean).join(' ') || undefined;

// A list table: columns, clickable rows, empty and loading states, pagination.
//   columns = [{ key, header, render?: (row) => node, numeric?: bool, nowrap?: bool }]
//   rowKey = 'id' or (row) => key
//   pagination = { page, totalPages, total? }, onPageChange(page)
// testId prefixes every handle: <testId>-table, -row, -empty, -prev, -next, -page.
// Below 768px each row is shown as a card of label/value pairs, so nothing scrolls sideways.
export function DataTable({
  columns,
  rows,
  rowKey = 'id',
  onRowClick,
  emptyMessage = 'Nothing to show yet',
  loading = false,
  pagination,
  onPageChange,
  caption,
  testId = 'table',
}) {
  const keyOf = typeof rowKey === 'function' ? rowKey : (row) => row[rowKey];
  const clickable = Boolean(onRowClick);

  function handleKeyDown(event, row) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick(row);
    }
  }

  return (
    <div className="datatable">
      <div className="datatable-frame" aria-busy={loading || undefined}>
        <table
          className={`datatable-table ${clickable ? 'is-clickable' : ''} ${loading && rows.length > 0 ? 'is-refreshing' : ''}`}
          data-testid={`${testId}-table`}
        >
          {caption && <caption className="visually-hidden">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key} scope="col" className={cellClass(col)}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* First load: grey bars in the shape of the rows to come, so the page does not jump */}
            {loading &&
              rows.length === 0 &&
              Array.from({ length: 5 }, (_, index) => (
                <tr key={`skeleton-${index}`} className="datatable-skeleton-row" aria-hidden="true">
                  {columns.map((col) => (
                    <td key={col.key} className={cellClass(col)}>
                      <span className="datatable-skeleton" style={{ '--skeleton-width': `${45 + ((index * 17 + col.key.length * 7) % 45)}%` }} />
                    </td>
                  ))}
                </tr>
              ))}
            {rows.map((row) => (
              <tr
                key={keyOf(row)}
                data-testid={`${testId}-row`}
                data-id={keyOf(row)}
                onClick={clickable ? () => onRowClick(row) : undefined}
                onKeyDown={clickable ? (event) => handleKeyDown(event, row) : undefined}
                tabIndex={clickable ? 0 : undefined}
              >
                {columns.map((col) => (
                  <td key={col.key} data-label={col.header} className={cellClass(col)}>
                    {col.render ? col.render(row) : (row[col.key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && rows.length === 0 && (
          <p className="datatable-empty" data-testid={`${testId}-empty`}>
            {emptyMessage}
          </p>
        )}

        {loading && (
          <p className="visually-hidden" role="status">
            Loading rows
          </p>
        )}
      </div>

      {pagination && pagination.totalPages > 1 && (
        <nav className="datatable-pagination" aria-label="Pages">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onPageChange(pagination.page - 1)}
            disabled={pagination.page <= 1 || loading}
            data-testid={`${testId}-prev`}
          >
            <Icon name="chevronLeft" size={16} />
            Previous
          </button>
          <span className="datatable-page tabular" data-testid={`${testId}-page`}>
            Page {pagination.page} of {pagination.totalPages}
            {pagination.total !== undefined && <span className="muted"> ({pagination.total} total)</span>}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onPageChange(pagination.page + 1)}
            disabled={pagination.page >= pagination.totalPages || loading}
            data-testid={`${testId}-next`}
          >
            Next
            <Icon name="chevronRight" size={16} />
          </button>
        </nav>
      )}
    </div>
  );
}

import { Skeleton } from './Spinner.jsx';
import { EmptyState } from './Panel.jsx';
import './DataTable.css';

// A table of records.
//   columns: [{ key, header, render?(row), align?: 'end', width? }]
//   rows, rowKey(row) -> unique key
//   onRowClick(row): makes rows clickable (mouse, touch and keyboard: Enter or Space)
//   loading: skeleton rows in the shape of the real ones, so nothing jumps when data arrives
//   empty: { title, text, action } shown when there are no rows
// footer: an optional closing row (a total or summary), as { [column key]: what to show in that column }
export function DataTable({ columns, rows = [], rowKey = (row) => row._id, onRowClick, loading = false, empty, label, footer }) {
  const clickable = Boolean(onRowClick);

  function onKeyDown(event, row) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick(row);
    }
  }

  if (!loading && rows.length === 0 && empty) {
    return (
      <EmptyState icon={empty.icon} title={empty.title} action={empty.action}>
        {empty.text}
      </EmptyState>
    );
  }

  return (
    <div className="table-frame">
      <table className={`table${clickable ? ' table-clickable' : ''}`} aria-label={label} aria-busy={loading || undefined}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col" className={col.align === 'end' ? 'align-end' : undefined} style={{ width: col.width }}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="table-skeleton-row">
                  {columns.map((col) => (
                    <td key={col.key}>
                      <Skeleton width={`${50 + ((i * 17 + col.key.length * 7) % 40)}%`} />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={clickable ? () => onRowClick(row) : undefined}
                  onKeyDown={clickable ? (event) => onKeyDown(event, row) : undefined}
                  tabIndex={clickable ? 0 : undefined}
                >
                  {columns.map((col) => (
                    <td key={col.key} className={col.align === 'end' ? 'align-end tabular' : undefined}>
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              ))}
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
      </table>
    </div>
  );
}

// Pages for a list whose rows are all loaded already (the catalogue, a term's offerings, a
// group's students): the rows of one page, and the pagination object DataTable takes.
//
//   const [query, setQuery] = useQueryState();
//   const { pageRows, pagination } = usePagedRows(courses, query.page);
//   <DataTable rows={pageRows} pagination={pagination} onPageChange={(page) => setQuery({ page })} />
//
// A page number past the end (a filter made the list shorter) shows the last page.
export const PAGE_SIZE = 10;

export function usePagedRows(rows, page, pageSize = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  return {
    pageRows: rows.slice((current - 1) * pageSize, current * pageSize),
    pagination: { page: current, totalPages, total: rows.length },
  };
}

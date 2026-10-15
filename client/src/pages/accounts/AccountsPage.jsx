// Req 10: every account (staff and students, active and inactive) for the administrator to
// activate or deactivate. Search, filters and page live in the URL, like the Students list.
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { ROLE_LABELS } from '../../session/menu.js';
import { DataTable, FilterPanel, SearchBar, StatusBadge } from '../../components/ui';
import { AccountStatusToggle } from './AccountStatusToggle.jsx';

const PAGE_SIZE = 20;
const FILTER_KEYS = ['role', 'accountStatus'];

const DEFINITIONS = [
  {
    key: 'role',
    label: 'Role',
    options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
  },
  {
    key: 'accountStatus',
    label: 'Account status',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'inactive', label: 'Inactive' },
    ],
  },
];

export function AccountsPage() {
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState({ page: '1' });
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const search = location.search;
  useEffect(() => {
    const id = ++requestId.current;
    const params = Object.fromEntries(new URLSearchParams(search));
    setLoading(true);
    setError('');
    api
      .get('/users', { ...params, limit: PAGE_SIZE })
      .then(({ users, page, limit, total }) => {
        if (id !== requestId.current) return;
        setRows(users);
        setPagination({ page, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
      })
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setPagination(null);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [search]);

  // The PATCH answer has the same shape as a row, so the row is replaced in place
  const replaceRow = (updated) => setRows((list) => list.map((row) => (row.id === updated.id ? updated : row)));

  const columns = [
    { key: 'fullName', header: 'Full name', nowrap: true },
    { key: 'gucEmail', header: 'GUC email', nowrap: true },
    { key: 'role', header: 'Role', render: (row) => ROLE_LABELS[row.role] ?? row.role },
    {
      key: 'isActive',
      header: 'Status',
      render: (row) => <StatusBadge status={row.isActive ? 'Active' : 'Inactive'} testId="accounts-status" />,
    },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => <AccountStatusToggle account={row} onChange={replaceRow} testId="accounts-toggle" />,
    },
  ];

  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));

  return (
    <div className="page" data-testid="accounts-page">
      <header className="page-header">
        <div>
          <h1>Accounts</h1>
          <p>
            Deactivated accounts cannot log in. Nothing is deleted, so their history stays.
            {pagination && ` ${pagination.total} ${pagination.total === 1 ? 'account' : 'accounts'}.`}
          </p>
        </div>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by name, GUC email or student ID"
          testId="accounts-search"
        />
        <FilterPanel
          definitions={DEFINITIONS}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, 'search'])}
          testId="accounts-filters"
        />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="accounts-error">
          {error}
        </p>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        emptyMessage="No accounts found"
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        caption="Accounts"
        testId="accounts"
      />
    </div>
  );
}

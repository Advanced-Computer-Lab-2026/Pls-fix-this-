// Req 10: every account (staff and students); an administrator activates or deactivates one.
// Deactivating asks first (the person can no longer sign in); activating doesn't.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { ROLE_LABELS } from '../../session/menu.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ClearFilters, ConfirmDialog, DataTable, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, Toolbar, useToast,
} from '../../components/ui';

const PAGE_SIZE = 20;

export function AccountsPage() {
  const toast = useToast();
  const { user: me } = useSession();
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const criteria = { search: query.search, role: query.role, accountStatus: query.accountStatus, page, limit: PAGE_SIZE };
  const { data, loading, error, setData } = useLoad(() => api.get('/users', criteria), [JSON.stringify(criteria)]);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const narrowed = Boolean(query.search || query.role || query.accountStatus);

  async function setStatus(account, isActive) {
    setBusy(account.id);
    setActionError('');
    try {
      const { user } = await api.patch(`/users/${account.id}/status`, { isActive });
      setData((d) => ({ ...d, users: d.users.map((u) => (u.id === user.id ? user : u)) }));
      toast.success(`${user.fullName} ${isActive ? 'activated' : 'deactivated'}`);
      setConfirming(null);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  }

  const columns = [
    {
      key: 'name',
      header: 'Account',
      render: (u) => (
        <span className="cell-two">
          <strong>{u.fullName}</strong>
          <span>{u.gucEmail}</span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', render: (u) => ROLE_LABELS[u.role] ?? u.role },
    { key: 'status', header: 'Status', render: (u) => <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      align: 'end',
      render: (u) =>
        u.id === String(me.id) ? (
          <span className="text-footnote text-secondary">You</span>
        ) : u.isActive ? (
          <Button size="sm" variant="plain" onClick={() => setConfirming(u)}>
            Deactivate
          </Button>
        ) : (
          <Button size="sm" loading={busy === u.id} onClick={() => setStatus(u, true)}>
            Activate
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Accounts" subtitle={data ? `${data.total} accounts${narrowed ? ' match' : ''}` : 'Every staff and student account.'} />
      {(error || actionError) && <Notice tone="danger">{actionError || error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by name, email or student ID" />
          <FilterChips>
            <ClearFilters visible={narrowed} onClear={() => clearQuery(['search', 'role', 'accountStatus'])} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Accounts"
          columnFilters={{
            role: (
              <FilterSelect label="Role" value={query.role} onChange={(v) => setQuery({ role: v })} options={Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))} />
            ),
            status: (
              <FilterSelect
                label="Status"
                value={query.accountStatus}
                onChange={(v) => setQuery({ accountStatus: v })}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
            ),
          }}
          columns={columns}
          rows={data?.users ?? []}
          rowKey={(u) => u.id}
          loading={loading && !data}
          empty={{ icon: 'search', title: 'No accounts match' }}
        />
        <Pagination page={page} totalPages={data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1} total={data?.total ?? 0} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="accounts" />
      </Panel>
      <ConfirmDialog
        open={Boolean(confirming)}
        destructive
        title={`Deactivate ${confirming?.fullName ?? ''}?`}
        confirmLabel="Deactivate"
        loading={busy === confirming?.id}
        onConfirm={() => setStatus(confirming, false)}
        onCancel={() => setConfirming(null)}
        message="They can no longer sign in. Everything linked to the account is kept, and it can be activated again."
      />
    </>
  );
}

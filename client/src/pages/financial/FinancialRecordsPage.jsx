// Reqs 98, 99, 100, 101, 127: Extra-hours financial records listing, search, filters, details and PDF export.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import {
  Button, ClearFilters, DataTable, FilterChips, FilterDate, FilterSelect, Notice, Pagination, Panel, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  FILTER_KEYS,
  buildFinancialFilterDefinitions,
  financialStatusLabel,
  formatDateTime,
  formatMoney,
  settlementOptionLabel,
} from './financialFormat.js';
import './financial.css';

const PAGE_SIZE = 20;

export function FinancialRecordsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState({ page: '1' });
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const search = location.search;

  useEffect(() => {
    const id = ++requestId.current;
    const params = Object.fromEntries(new URLSearchParams(search));
    setLoading(true);
    setError('');

    api
      .get('/financial-records', { ...params, page: params.page ?? 1, limit: PAGE_SIZE })
      .then((res) => {
        if (id !== requestId.current) return;
        const data = res?.data ?? res?.financialRecords ?? [];
        setRows(data);
        setPagination(res?.pagination ?? null);
      })
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setPagination(null);
        setError(err.message);
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [search]);

  // Definitions for status and settlement option filters (Req 100)
  const definitions = useMemo(() => buildFinancialFilterDefinitions(), []);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));

  function handleFilterChange(key, value) {
    setQuery({ [key]: value });
  }

  // Req 127: Export the currently filtered records as a PDF using the shared export utility
  async function handleExport() {
    try {
      setExporting(true);
      const params = Object.fromEntries(new URLSearchParams(location.search));
      delete params.page;
      delete params.limit;
      await api.download('/financial-records/export', 'financial-records.pdf', params);
    } catch (err) {
      setError(err.message || 'Could not export financial records');
    } finally {
      setExporting(false);
    }
  }

  // Req 101: Open details of selected record, preserving active search & filters for back navigation
  function handleRowClick(row) {
    navigate(`/financial-records/${row._id}`, {
      state: { fromList: location.search },
    });
  }

  const columns = [
    { key: 'reference', header: 'Reference' },
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <div>
          <div>{row.student?.fullName ?? '—'}</div>
          <div className="muted">{row.student?.studentId ?? ''}</div>
        </div>
      ),
    },
    {
      key: 'extraHoursRequest',
      header: 'Request',
      render: (row) => row.extraHoursRequest?.reference ?? String(row.extraHoursRequest?._id ?? row.extraHoursRequest ?? '—').slice(-6),
    },
    {
      key: 'settlementOption',
      header: 'Settlement option',
      render: (row) => settlementOptionLabel(row.settlementOption),
    },
    {
      key: 'relatedRef',
      header: 'Transaction / Def ref',
      render: (row) => row.transactionReference || row.deferredChargeReference || '—',
    },
    {
      key: 'totalAmount',
      header: 'Amount',
      numeric: true,
      render: (row) => formatMoney(row.totalAmount),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge
          status={financialStatusLabel(row.status)}
          testId="financial-status-badge"
        />
      ),
    },
    {
      key: 'relevantDate',
      header: 'Date',
      render: (row) => formatDateTime(row.relevantDate ?? row.createdAt),
    },
  ];

  const hasCriteria =
    Boolean(query.search) ||
    Boolean(query.status) ||
    Boolean(query.settlementOption) ||
    Boolean(query.startDate) ||
    Boolean(query.endDate);

  return (
    <>
      <PageHeader
        title="Financial records"
        subtitle="Extra-hours financial records, settlements and charges."
        actions={
          /* Req 127: export the filtered records */
          <Button icon="download" onClick={handleExport} loading={exporting} disabled={loading} data-testid="financial-export-btn">
            Export PDF
          </Button>
        }
      />
      <div className="stack" data-testid="financial-records-page">
        {error && <Notice tone="danger">{error}</Notice>}
        <Panel padded={false}>
          <Toolbar>
            {/* Req 99: search by student ID, request ID, transaction reference or deferred charge reference */}
            <SearchField
              value={query.search ?? ''}
              onChange={(val) => setQuery({ search: val })}
              placeholder="Search by student ID, request ID, transaction ref or deferred ref"
            />
            {/* Req 100: filter by settlement option, status and date range */}
            <FilterChips>
              {definitions.map((def) => (
                <FilterSelect
                  key={def.key}
                  label={def.label}
                  value={filterValues[def.key]}
                  onChange={(v) => handleFilterChange(def.key, v)}
                  options={def.options}
                />
              ))}
              <FilterDate label="Date from" value={query.startDate} max={query.endDate} onChange={(v) => handleFilterChange('startDate', v)} />
              <FilterDate label="Date to" value={query.endDate} min={query.startDate} onChange={(v) => handleFilterChange('endDate', v)} />
              <ClearFilters visible={hasCriteria} onClear={() => clearQuery(['search', ...FILTER_KEYS])} />
            </FilterChips>
          </Toolbar>

          {/* Reqs 98 & 101: list the records; a row opens its details */}
          <DataTable
            label="Financial records"
            columns={columns}
            rows={rows}
            loading={loading}
            onRowClick={handleRowClick}
            empty={{
              icon: 'wallet',
              title: hasCriteria ? 'No financial records match the filters' : 'No financial records yet',
            }}
          />
          {pagination && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              pageSize={pagination.limit ?? PAGE_SIZE}
              onPage={(page) => setQuery({ page: String(page) })}
              noun="records"
            />
          )}
        </Panel>
      </div>
    </>
  );
}

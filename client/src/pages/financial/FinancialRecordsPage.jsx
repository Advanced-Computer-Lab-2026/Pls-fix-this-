// Reqs 98, 99, 100, 101, 127: Extra-hours financial records listing, search, filters, details and PDF export.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, DataTable, FilterPanel, Icon, SearchBar, StatusBadge } from '../../components/ui';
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
    setQuery({ [key]: value, page: '1' });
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
    <div className="page financial-page" data-testid="financial-records-page">
      <header className="page-header">
        <div>
          <h1>Financial Records</h1>
          <p className="muted">
            Coordinator & Administrator oversight of extra-hours financial records, settlements and charges.
          </p>
        </div>

        <div className="financial-header-actions">
          {/* Req 127: Export filtered records button */}
          <Button
            variant="secondary"
            onClick={handleExport}
            disabled={exporting || loading}
            testId="financial-export-btn"
          >
            <Icon name="download" size={16} />
            {exporting ? 'Exporting PDF…' : 'Export PDF'}
          </Button>
        </div>
      </header>

      {error && (
        <div className="banner banner-danger" data-testid="financial-error-banner">
          {error}
        </div>
      )}

      <div className="financial-toolbar">
        {/* Req 99: Search by student ID, request ID, transaction reference or deferred charge reference */}
        <SearchBar
          value={query.search ?? ''}
          onChange={(val) => setQuery({ search: val, page: '1' })}
          placeholder="Search by student ID, request ID, transaction ref or deferred ref…"
          testId="financial-search"
        />

        {/* Req 100: Filter by settlement option and status */}
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={handleFilterChange}
          onClearAll={clearQuery}
          testId="financial-filters"
        />

        {/* Req 100: Filter by date range (Date from / Date to) */}
        <div className="financial-date-filters" data-testid="financial-date-filters">
          <div className="financial-date-field">
            <label htmlFor="financial-start-date">Date from:</label>
            <input
              id="financial-start-date"
              type="date"
              value={query.startDate ?? ''}
              onChange={(e) => handleFilterChange('startDate', e.target.value)}
              data-testid="financial-start-date"
            />
          </div>

          <div className="financial-date-field">
            <label htmlFor="financial-end-date">Date to:</label>
            <input
              id="financial-end-date"
              type="date"
              value={query.endDate ?? ''}
              onChange={(e) => handleFilterChange('endDate', e.target.value)}
              data-testid="financial-end-date"
            />
          </div>

          {(query.startDate || query.endDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setQuery({ startDate: '', endDate: '', page: '1' })}
            >
              Clear dates
            </Button>
          )}
        </div>
      </div>

      {/* Req 98 & 101: List rows and click row to open details */}
      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        onRowClick={handleRowClick}
        pagination={pagination}
        onPageChange={(page) => setQuery({ page: String(page) })}
        emptyMessage={hasCriteria ? 'No financial records match the filter criteria.' : 'No financial records found.'}
        testId="financial-records"
      />
    </div>
  );
}

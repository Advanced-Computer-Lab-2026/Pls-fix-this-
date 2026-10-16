// Req 16: the administrator's list of academic terms. A row opens the term for editing (req 17).
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, DataTable, NextSteps, StatusBadge } from '../../components/ui';
import { formatDate } from '../../lib/format.js';
import { PHASES } from './termFields.js';

const COLUMNS = [
  { key: 'name', header: 'Term' },
  { key: 'academicYear', header: 'Academic year', render: (term) => <span className="tabular">{term.academicYear}</span> },
  { key: 'season', header: 'Season' },
  {
    key: 'phase',
    header: 'Phase',
    render: (term) => <StatusBadge status={PHASES[term.phase]?.label ?? term.phase} tone={PHASES[term.phase]?.tone} testId="terms-phase" />,
  },
  { key: 'startDate', header: 'Starts', render: (term) => formatDate(term.startDate) },
  { key: 'endDate', header: 'Ends', render: (term) => formatDate(term.endDate) },
];

export function TermsPage() {
  const navigate = useNavigate();
  const [terms, setTerms] = useState(null);
  const [error, setError] = useState(null);
  // The term just created or saved on the form, so the list can say what comes next
  const location = useLocation();
  const [saved, setSaved] = useState(location.state?.saved ?? null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/academic-terms')
      .then((data) => !cancelled && setTerms(data.terms))
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page" data-testid="terms-page">
      <header className="page-header">
        <div>
          <h1>Academic terms</h1>
          <p>Each term sets the dates that registration, advising and schedule swaps follow.</p>
        </div>
        <Button onClick={() => navigate('/admin/terms/new')} testId="terms-new">
          New term
        </Button>
      </header>

      {saved && (
        <NextSteps
          title={saved.created ? `${saved.name} created` : `${saved.name} saved`}
          onDismiss={() => setSaved(null)}
          testId="terms-next"
          steps={[
            { to: `/admin/offerings/new?termId=${saved.id}`, label: 'Add course offerings', hint: `Courses given in ${saved.name}`, primary: true, testId: 'terms-next-offering' },
            { to: `/admin/offerings?termId=${saved.id}`, label: 'See its offerings', hint: 'Everything already offered in it' },
            saved.created && { to: '/admin/terms/new', label: 'Create another term', hint: 'Start from this one to copy its dates' },
          ]}
        />
      )}

      {error ? (
        <p className="notice notice-danger" data-testid="terms-error">
          {error.message}
        </p>
      ) : (
        <DataTable
          columns={COLUMNS}
          rows={terms ?? []}
          rowKey="_id"
          loading={terms === null}
          onRowClick={(term) => navigate(`/admin/terms/${term._id}`)}
          emptyMessage="No academic terms yet. Create the first one with New term."
          caption="Academic terms"
          testId="terms"
        />
      )}
    </div>
  );
}

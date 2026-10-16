// Req 128: import courses from a CSV file. The file is read as text in the browser and always
// checked first (a dry run): either every row problem is listed, or what would be created, updated
// and restored, with a preview of every row as it will be saved. Only then can the same text be
// imported. All or nothing: one bad row stops it all.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, DataTable, Icon, NextSteps, StatusBadge, useToast } from '../../components/ui';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { majorsText, typeLabel } from './courseFields.js';
import './courses.css';

const COLUMNS_HELP = [
  ['code, name, courseType, faculty', 'Required. courseType is core, elective or huma.'],
  ['recommendedFor', 'Required. "CSEN:5;DMET:7"; the semester is optional ("CSEN").'],
  ['offeringSeasons', 'Required. "Winter;Spring".'],
  ['lectureHours, tutorialHours, labHours', 'Optional. An empty cell counts as 0.'],
  ['creditHours', 'Optional. Only checked against the sum of the hours.'],
  ['prerequisites', 'Optional. "CSEN 102;MATH 103", from the file or the catalogue.'],
];

const ERROR_COLUMNS = [
  { key: 'row', header: 'Row', numeric: true },
  { key: 'code', header: 'Code', render: (error) => <span className="tabular">{error.code ?? '—'}</span> },
  {
    key: 'problems',
    header: 'Problems',
    render: (error) => (
      <ul className="import-problems">
        {error.problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    ),
  },
];

// The preview: one row of the file as the course it becomes
const ACTIONS = {
  created: { label: 'New', tone: 'success' },
  updated: { label: 'Update', tone: 'info' },
  restored: { label: 'Bring back', tone: 'warning' },
};
const PREVIEW_COLUMNS = [
  { key: 'row', header: 'Row', numeric: true },
  { key: 'action', header: 'What happens', render: (row) => <StatusBadge status={ACTIONS[row.action]?.label ?? row.action} tone={ACTIONS[row.action]?.tone} testId="import-preview-action" /> },
  { key: 'code', header: 'Code', render: (row) => <span className="tabular course-code">{row.code}</span> },
  { key: 'name', header: 'Name' },
  { key: 'courseType', header: 'Type', render: (row) => typeLabel(row.courseType) },
  { key: 'hours', header: 'Lecture / tutorial / lab', render: (row) => <span className="tabular">{`${row.lectureHours} / ${row.tutorialHours} / ${row.labHours}`}</span> },
  { key: 'creditHours', header: 'Credit hours', numeric: true },
  { key: 'majors', header: 'Majors', render: (row) => majorsText(row.recommendedFor) },
  { key: 'offeringSeasons', header: 'Seasons', render: (row) => row.offeringSeasons.join(', ') || '—' },
  { key: 'prerequisites', header: 'Prerequisites', render: (row) => row.prerequisites.join(', ') || '—' },
];

const OUTCOMES = [
  ['created', 'New courses'],
  ['updated', 'Existing courses updated'],
  ['restored', 'Deleted courses brought back'],
];

function Outcome({ result, testId }) {
  return (
    <dl className="facts">
      {OUTCOMES.map(([key, label]) => (
        <div className="fact" key={key}>
          <dt>
            {label} ({result[key].length})
          </dt>
          <dd className="import-codes tabular" data-testid={`${testId}-${key}`}>
            {result[key].join(', ') || '—'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function CourseImportPage() {
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null); // { name, csv }
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [check, setCheck] = useState(null); // the dry run: { valid, ... }
  const [error, setError] = useState(''); // a refusal that is not about rows (e.g. a missing column)
  const [imported, setImported] = useState(null);
  const [previewPage, setPreviewPage] = useState(1);
  const { pageRows: previewRows, pagination: previewPagination } = usePagedRows(check?.preview ?? [], previewPage);

  // The server answers a file with row problems as 400 { valid: false, errors }; anything else
  // (a missing column, an empty file) is a plain message
  function readRefusal(err) {
    if (err.body?.valid === false) setCheck(err.body);
    else setError(err.message);
  }

  async function handleFile(event) {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    setCheck(null);
    setError('');
    setImported(null);
    setPreviewPage(1);
    setChecking(true);
    try {
      const csv = await chosen.text();
      setFile({ name: chosen.name, csv });
      setCheck(await api.post('/courses/import?dryRun=true', { csv }));
    } catch (err) {
      readRefusal(err);
    } finally {
      setChecking(false);
    }
  }

  async function handleImport() {
    setImporting(true);
    setError('');
    try {
      const result = await api.post('/courses/import', { csv: file.csv });
      setImported(result);
      setCheck(null);
      toast.success(`${result.created.length + result.updated.length + result.restored.length} courses imported`);
    } catch (err) {
      // The catalogue can change between the check and the import: show the new answer
      readRefusal(err);
    } finally {
      setImporting(false);
    }
  }

  function reset() {
    setFile(null);
    setCheck(null);
    setError('');
    setImported(null);
    if (input.current) input.current.value = '';
  }

  return (
    <div className="page" data-testid="import-page">
      <Link to="/admin/courses" className="course-back" data-testid="import-back">
        <Icon name="chevronLeft" size={16} /> Course catalogue
      </Link>
      <header className="page-header">
        <div>
          <h1>Import courses</h1>
          <p>Choose a CSV file. It is checked first; nothing is saved until you press Import.</p>
        </div>
      </header>

      <section className="panel stack">
        <div className="import-file">
          <label className="field-label" htmlFor="import-file">
            CSV file
          </label>
          <input
            ref={input}
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFile}
            disabled={checking || importing}
            data-testid="import-file"
          />
          {file && (
            <p className="field-hint" data-testid="import-filename">
              {checking ? `Checking ${file.name}…` : file.name}
            </p>
          )}
        </div>

        <details className="import-help">
          <summary>Columns the file can have</summary>
          <dl>
            {COLUMNS_HELP.map(([column, text]) => (
              <div key={column}>
                <dt className="tabular">{column}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p className="field-hint">Column names match in any case or spacing. Lists inside a cell use a semicolon.</p>
        </details>
      </section>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="import-error">
          {error}
        </p>
      )}

      {check?.valid === false && (
        <section className="stack" data-testid="import-invalid">
          <p role="alert" className="notice notice-danger" data-testid="import-invalid-message">
            {check.message}
          </p>
          <DataTable columns={ERROR_COLUMNS} rows={check.errors} rowKey="row" caption="Rows with problems" testId="import-errors" />
          <p className="muted">Correct the file and choose it again.</p>
        </section>
      )}

      {check?.valid && (
        <section className="panel stack" data-testid="import-valid">
          <h2>The file is valid</h2>
          <p className="muted">This is what importing it will do. Nothing has been saved yet.</p>
          <Outcome result={check} testId="import-check" />
          <h3>
            Preview <span className="muted">({check.preview.length} course{check.preview.length === 1 ? '' : 's'}, as they will be saved)</span>
          </h3>
          <DataTable
            columns={PREVIEW_COLUMNS}
            rows={previewRows}
            rowKey="row"
            pagination={previewPagination}
            onPageChange={setPreviewPage}
            caption="Courses in the file"
            testId="import-preview"
          />
          <div className="row">
            <Button onClick={handleImport} loading={importing} testId="import-confirm">
              Import
            </Button>
            <Button variant="ghost" onClick={reset} disabled={importing} testId="import-reset">
              Choose another file
            </Button>
          </div>
        </section>
      )}

      {imported && (
        <NextSteps
          title={`${imported.created.length + imported.updated.length + imported.restored.length} courses imported`}
          testId="import-next"
          steps={[
            { to: '/admin/courses', label: 'Browse the catalogue', hint: 'The imported courses are in it now', primary: true },
            { to: '/admin/offerings/new', label: 'Offer a course in a term', hint: 'Create its lecture, tutorial and lab groups' },
          ]}
        />
      )}

      {imported && (
        <section className="panel stack" data-testid="import-done">
          <h2>Import finished</h2>
          <Outcome result={imported} testId="import-result" />
          {imported.offeringsToAdjust?.length > 0 && (
            <div className="notice course-adjust" data-testid="import-adjust">
              <p>The new hours no longer match the offerings of:</p>
              <ul>
                {imported.offeringsToAdjust.map(({ code, offerings }) => (
                  <li key={code}>
                    <span className="tabular">{code}</span>:{' '}
                    {offerings.map((offering, index) => (
                      <span key={offering.offeringId}>
                        {index > 0 && ', '}
                        <Link
                          to={`/admin/offerings/${offering.offeringId}/adjust`}
                          state={{ queue: imported.offeringsToAdjust.flatMap((entry) => entry.offerings), returnTo: '/admin/courses' }}
                        >
                          {offering.term}
                        </Link>{' '}
                        ({offering.timing})
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="row">
            <Link to="/admin/courses" data-testid="import-to-catalogue">
              Open the catalogue
            </Link>
            <Button variant="ghost" onClick={reset} testId="import-again">
              Import another file
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

// Req 128: import courses from a CSV file. The file is read in the browser and always checked first
// (a dry run): either every row problem is listed, or what would be created, updated and brought
// back, with a preview. Only then can it be imported. All or nothing: one bad row stops it all.
import { Fragment, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { usePaged } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, DataTable, DescriptionList, Icon, Notice, Pagination, Panel, Spinner, useToast } from '../../components/ui';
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

const ACTIONS = {
  created: { label: 'New', tone: 'success' },
  updated: { label: 'Update', tone: 'accent' },
  restored: { label: 'Bring back', tone: 'warning' },
};

const ERROR_COLUMNS = [
  { key: 'row', header: 'Row', align: 'end', width: '5rem' },
  { key: 'code', header: 'Code', render: (e) => <span className="tabular">{e.code ?? '—'}</span> },
  {
    key: 'problems',
    header: 'Problems',
    wrap: true,
    render: (e) => (
      <ul className="import-problems">
        {e.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    ),
  },
];

const PREVIEW_COLUMNS = [
  { key: 'row', header: 'Row', align: 'end', width: '4rem' },
  { key: 'action', header: 'Result', render: (r) => <Badge tone={ACTIONS[r.action]?.tone}>{ACTIONS[r.action]?.label ?? r.action}</Badge> },
  { key: 'code', header: 'Code', render: (r) => <strong className="tabular nowrap">{r.code}</strong> },
  { key: 'name', header: 'Name', wrap: true },
  { key: 'courseType', header: 'Type', render: (r) => typeLabel(r.courseType) },
  { key: 'hours', header: 'Lec / Tut / Lab', render: (r) => <span className="tabular">{`${r.lectureHours} / ${r.tutorialHours} / ${r.labHours}`}</span> },
  { key: 'majors', header: 'Majors', render: (r) => majorsText(r.recommendedFor) },
  { key: 'prerequisites', header: 'Prerequisites', wrap: true, render: (r) => r.prerequisites.join(', ') || '—' },
];

function Outcome({ result }) {
  return (
    <DescriptionList
      items={[
        ['created', 'New courses'],
        ['updated', 'Updated'],
        ['restored', 'Brought back'],
      ].map(([key, label]) => ({
        label: `${label} (${result[key].length})`,
        value: <span className="tabular">{result[key].join(', ') || '—'}</span>,
      }))}
    />
  );
}

export function CourseImportPage() {
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [over, setOver] = useState(false);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [check, setCheck] = useState(null);
  const [error, setError] = useState('');
  const [imported, setImported] = useState(null);
  const [page, setPage] = useState(1);
  const preview = usePaged(check?.preview ?? [], page, 10);

  // Row problems come back as 400 { valid: false, errors }; anything else is a plain message
  const readRefusal = (e) => (e.body?.valid === false ? setCheck(e.body) : setError(e.message));

  async function choose(chosen) {
    if (!chosen) return;
    setCheck(null);
    setError('');
    setImported(null);
    setPage(1);
    setChecking(true);
    try {
      const csv = await chosen.text();
      setFile({ name: chosen.name, csv });
      setCheck(await api.post('/courses/import?dryRun=true', { csv }));
    } catch (e) {
      readRefusal(e);
    } finally {
      setChecking(false);
    }
  }

  async function runImport() {
    setImporting(true);
    setError('');
    try {
      const result = await api.post('/courses/import', { csv: file.csv });
      setImported(result);
      setCheck(null);
      toast.success(`${result.created.length + result.updated.length + result.restored.length} courses imported`);
    } catch (e) {
      readRefusal(e);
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
    <>
      <PageHeader
        title="Import courses"
        subtitle="The file is checked first. Nothing is saved until you press Import."
        back={{ to: '/admin/courses', label: 'Course catalogue' }}
      />
      <div className="stack">
        {!imported && (
          <Panel>
            <div className="stack-sm">
              <div
                className={`import-drop${over ? ' is-over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  choose(e.dataTransfer.files?.[0]);
                }}
              >
                <span className="import-drop-icon">{checking ? <Spinner size={22} label="Checking the file" /> : <Icon name="upload" size={24} />}</span>
                <p className="text-title3">{checking ? `Checking ${file?.name ?? 'the file'}…` : file ? file.name : 'Drop a CSV file here'}</p>
                <p className="text-footnote text-secondary">{file && !checking ? 'Choose or drop another file to check it instead' : 'or click to choose one'}</p>
                <input
                  ref={input}
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Choose a CSV file"
                  onChange={(e) => choose(e.target.files?.[0])}
                  disabled={checking || importing}
                />
              </div>
              <details className="import-help">
                <summary className="text-callout">Columns the file can have</summary>
                <dl>
                  {COLUMNS_HELP.map(([column, text]) => (
                    <Fragment key={column}>
                      <dt>{column}</dt>
                      <dd>{text}</dd>
                    </Fragment>
                  ))}
                </dl>
              </details>
            </div>
          </Panel>
        )}

        {error && (
          <Notice tone="danger" title="The file couldn’t be read">
            {error}
          </Notice>
        )}

        {check?.valid === false && (
          <Panel className="import-result" title="Rows with problems" description="Fix the file and choose it again. Nothing was saved." padded={false}>
            <div className="form-errors">
              <Notice tone="danger">{check.message}</Notice>
            </div>
            <DataTable label="Rows with problems" columns={ERROR_COLUMNS} rows={check.errors} rowKey={(e) => e.row} />
          </Panel>
        )}

        {check?.valid && (
          <Panel
            className="import-result"
            title="The file is valid"
            description="This is what importing it will do. Nothing is saved yet."
            padded={false}
            actions={
              <>
                <Button onClick={reset} disabled={importing}>
                  Choose another file
                </Button>
                <Button variant="success" onClick={runImport} loading={importing}>
                  Import {check.preview.length} course{check.preview.length === 1 ? '' : 's'}
                </Button>
              </>
            }
          >
            <div className="panel-body">
              <Outcome result={check} />
            </div>
            <DataTable label="Courses in the file" columns={PREVIEW_COLUMNS} rows={preview.pageRows} rowKey={(r) => r.row} />
            <Pagination {...preview} onPage={setPage} noun="courses" />
          </Panel>
        )}

        {imported && (
          <Panel
            className="import-result"
            title="Import finished"
            actions={
              <>
                <Button onClick={reset}>Import another file</Button>
                <Button to="/admin/courses" variant="primary">
                  Open the catalogue
                </Button>
              </>
            }
          >
            <div className="stack-sm">
              <Outcome result={imported} />
              {imported.offeringsToAdjust?.length > 0 && (
                <Notice tone="warning" title="The new hours no longer match some offerings">
                  <ul>
                    {imported.offeringsToAdjust.map(({ code, offerings }) => (
                      <li key={code}>
                        <span className="tabular">{code}</span>:{' '}
                        {offerings.map((o, i) => (
                          <span key={o.offeringId}>
                            {i > 0 && ', '}
                            <Link
                              to={`/admin/offerings/${o.offeringId}/adjust`}
                              state={{ queue: imported.offeringsToAdjust.flatMap((e) => e.offerings), returnTo: '/admin/courses' }}
                            >
                              {o.term}
                            </Link>{' '}
                            ({o.timing})
                          </span>
                        ))}
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}

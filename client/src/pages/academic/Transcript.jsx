// Reqs 55-56: a student's transcript for one attended academic year, section by section (seasons,
// then makeups), with the year and cumulative figures, and the same transcript as a PDF.
// The chosen year lives in the URL (?year=), so it survives a reload.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Badge, Button, DataTable, EmptyState, Notice, Panel, Skeleton, Toolbar } from '../../components/ui';
import { gpaText } from '../students/studentFormat.js';

const COLUMNS = [
  { key: 'courseCode', header: 'Code', render: (r) => <strong className="tabular">{r.courseCode}</strong> },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', align: 'end' },
  { key: 'gradePoints', header: 'Points', align: 'end', render: (r) => r.gradePoints ?? '—' },
  { key: 'grade', header: 'Grade', align: 'end', render: (r) => <Badge tone={r.passed ? 'success' : 'danger'}>{r.grade}</Badge> },
];

export function Transcript({ studentId }) {
  const [query, setQuery] = useQueryState();
  const { data: years, error: yearsError } = useLoad(
    () => (studentId ? api.get(`/academic-records/${studentId}/transcript/years`).then((d) => d.years) : null),
    [studentId]
  );
  const year = years?.includes(query.year) ? query.year : years?.[years.length - 1];
  const index = years ? years.indexOf(year) : -1;
  const { data: transcript, error } = useLoad(
    () => (year ? api.get(`/academic-records/${studentId}/transcript`, { year }) : null),
    [studentId, year]
  );
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  async function download() {
    setDownloading(true);
    setDownloadError('');
    try {
      await api.download(`/academic-records/${studentId}/transcript/pdf`, `transcript-${year.replace('/', '-')}.pdf`, { year });
    } catch (e) {
      setDownloadError(e.message);
    } finally {
      setDownloading(false);
    }
  }

  if (yearsError) return <Notice tone="danger">{yearsError.message}</Notice>;
  if (years && years.length === 0) {
    return (
      <Panel>
        <EmptyState icon="transcript" title="No transcript yet">
          Grades show here after the first term with results.
        </EmptyState>
      </Panel>
    );
  }

  return (
    <div className="stack">
      {(error || downloadError) && <Notice tone="danger">{downloadError || error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          {/* The year this transcript is for, in large type, with arrows and a button per attended year */}
          <div className="transcript-year">
            <span className="transcript-year-eyebrow">Academic year</span>
            <div className="transcript-year-row">
              <Button
                iconOnly
                icon="chevron-left"
                label="Previous academic year"
                size="sm"
                disabled={index <= 0}
                onClick={() => setQuery({ year: years[index - 1] })}
                data-testid="transcript-prev"
              />
              <h2 className="transcript-year-value tabular" aria-live="polite">
                {year ?? '…'}
              </h2>
              <Button
                iconOnly
                icon="chevron-right"
                label="Next academic year"
                size="sm"
                disabled={!years || index >= years.length - 1}
                onClick={() => setQuery({ year: years[index + 1] })}
                data-testid="transcript-next"
              />
            </div>
            {years && index >= 0 && (
              <span className="transcript-year-meta">
                Year {index + 1} of {years.length}
              </span>
            )}
          </div>
          {years && years.length > 1 && (
            <div className="transcript-years" role="group" aria-label="Academic years">
              {years.map((y) => (
                <button
                  key={y}
                  type="button"
                  className={`transcript-year-pill tabular${y === year ? ' is-current' : ''}`}
                  aria-pressed={y === year}
                  onClick={() => setQuery({ year: y })}
                >
                  {y}
                </button>
              ))}
            </div>
          )}
          <span className="toolbar-end">
            <Button icon="download" onClick={download} loading={downloading} disabled={!transcript}>
              Download PDF
            </Button>
          </span>
        </Toolbar>
        <div className="panel-body">
          {!transcript ? (
            <Skeleton width="50%" height="2.5rem" />
          ) : (
            <div className="figures">
              <div className="figure">
                <span className="figure-value">{gpaText(transcript.yearGpa)}</span>
                <span className="figure-label">{transcript.academicYear} GPA</span>
              </div>
              <div className="figure">
                <span className="figure-value">{gpaText(transcript.cumulativeGpa)}</span>
                <span className="figure-label">Cumulative GPA</span>
              </div>
              <div className="figure">
                <span className="figure-value">{transcript.cumulativeCompletedHours}</span>
                <span className="figure-label">Completed hours so far</span>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {transcript?.sections.map((s) => (
        <Panel key={s.title} title={`${s.title} ${transcript.academicYear}`} padded={false}>
          {/* The season's GPA is the last entry of its table, under Points, with its total hours */}
          <DataTable
            label={`${s.title} ${transcript.academicYear}`}
            columns={COLUMNS}
            rows={s.courses}
            rowKey={(r) => `${r.courseCode}-${r.attempt}`}
            footer={{ courseName: `${s.title} ${transcript.academicYear} GPA`, creditHours: s.creditHours, gradePoints: gpaText(s.gpa) }}
          />
        </Panel>
      ))}
    </div>
  );
}

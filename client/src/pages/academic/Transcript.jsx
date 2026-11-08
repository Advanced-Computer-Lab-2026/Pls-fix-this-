// Reqs 55, 56: a student's transcript for one academic year (every term of it in order, each with
// its GPA), and the same transcript as a PDF. Takes the university studentId, like AcademicHistory.
// layout="cards" (the student's own page): the years as pills, the GPAs and hours as tiles, and
// each term as a card with its GPA and colour-coded grade pills. Staff keep the tables.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, DataTable, Field, Icon, Spinner, useToast } from '../../components/ui';
import { gpaText, gradeTone, transcriptFileName } from './academicFormat.js';
import './academic.css';

// One term of the transcript as a card: its title, hours and GPA, then the courses
function TermCard({ section, testId }) {
  return (
    <section className="term-card" data-testid={`${testId}-section`}>
      <header className="term-card-head">
        <h3>{section.title}</h3>
        <span className="term-card-gpa">
          <span className="tabular">{section.creditHours} hours</span> · GPA <strong className="tabular">{gpaText(section.gpa)}</strong>
        </span>
      </header>
      <table className="term-card-table" data-testid={`${testId}-courses`}>
        <caption className="visually-hidden">{section.title}</caption>
        <thead>
          <tr>
            <th scope="col">Course</th>
            <th scope="col" className="is-numeric">
              Hours
            </th>
            <th scope="col">Grade</th>
            <th scope="col" className="is-numeric">
              Points
            </th>
          </tr>
        </thead>
        <tbody>
          {section.courses.map((course) => (
            <tr key={`${course.courseCode}-${course.attempt}`}>
              <td>
                <strong className="tabular">{course.courseCode}</strong> {course.courseName}
              </td>
              <td className="is-numeric tabular">{course.creditHours}</td>
              <td>
                <span className={`grade-pill is-${gradeTone(course.gradePoints)}`}>{course.grade ?? '—'}</span>
              </td>
              <td className="is-numeric tabular">{typeof course.gradePoints === 'number' ? course.gradePoints.toFixed(1) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'grade', header: 'Grade' },
  { key: 'gradePoints', header: 'Points', numeric: true },
];

export function Transcript({ studentId, layout = 'tables', testId = 'transcript' }) {
  const toast = useToast();
  const [years, setYears] = useState(null);
  const [year, setYear] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  // The attended years, oldest first; the latest is shown first
  useEffect(() => {
    let cancelled = false;
    setYears(null);
    setYear('');
    setError('');
    api
      .get(`/academic-records/${studentId}/transcript/years`)
      .then((data) => {
        if (cancelled) return;
        setYears(data.years);
        setYear(data.years.at(-1) ?? '');
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  useEffect(() => {
    if (!year) return undefined;
    let cancelled = false;
    setTranscript(null);
    setError('');
    api
      .get(`/academic-records/${studentId}/transcript`, { year })
      .then((data) => !cancelled && setTranscript(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId, year]);

  async function download() {
    setDownloading(true);
    try {
      await api.download(`/academic-records/${studentId}/transcript/pdf`, transcriptFileName(studentId, year), { year });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  }

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  }
  if (!years) return <Spinner label="Loading transcript" />;
  if (years.length === 0) {
    return (
      <p className="muted" data-testid={`${testId}-empty`}>
        No transcript yet: no grades are recorded.
      </p>
    );
  }

  if (layout === 'cards') {
    return (
      <div className="stack academic transcript-cards" data-testid={testId}>
        <div className="transcript-toolbar">
          <div className="year-pills" role="group" aria-label="Academic year" data-testid={`${testId}-year`}>
            {years.map((y) => (
              <button
                key={y}
                type="button"
                className="year-pill tabular"
                aria-pressed={y === year}
                onClick={() => setYear(y)}
                data-testid={`${testId}-year-${y.replace('/', '-')}`}
              >
                {y}
              </button>
            ))}
          </div>
          <Button onClick={download} loading={downloading} disabled={!transcript} testId={`${testId}-pdf`}>
            <Icon name="download" size={16} />
            Download PDF
          </Button>
        </div>

        {!transcript ? (
          <Spinner label="Loading transcript" />
        ) : (
          <>
            <dl className="transcript-tiles" data-testid={`${testId}-summary`}>
              <div className="is-strong">
                <dt>Cumulative GPA</dt>
                <dd className="tabular">{gpaText(transcript.cumulativeGpa)}</dd>
              </div>
              <div>
                <dt>{transcript.academicYear} GPA</dt>
                <dd className="tabular">{gpaText(transcript.yearGpa)}</dd>
              </div>
              <div>
                <dt>Cumulative completed hours</dt>
                <dd className="tabular">{transcript.cumulativeCompletedHours}</dd>
              </div>
            </dl>
            <div className="term-cards">
              {transcript.sections.map((section) => (
                <TermCard key={section.title} section={section} testId={testId} />
              ))}
            </div>
            <p className="muted transcript-key">Grade pills: mint for A grades, pale mint up to 2.3, amber up to 4.0, red for a fail. 0.7 is the best grade.</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="stack academic" data-testid={testId}>
      <div className="academic-toolbar">
        <Field
          as="select"
          label="Academic year"
          options={[...years].reverse().map((y) => ({ value: y, label: y }))}
          value={year}
          onChange={(event) => setYear(event.target.value)}
          testId={`${testId}-year`}
        />
        <Button variant="secondary" onClick={download} loading={downloading} disabled={!transcript} testId={`${testId}-pdf`}>
          <Icon name="download" size={16} />
          Download PDF
        </Button>
      </div>

      {!transcript ? (
        <Spinner label="Loading transcript" />
      ) : (
        <>
          {transcript.sections.map((section) => (
            <section key={section.title} className="stack academic-section" data-testid={`${testId}-section`}>
              <div className="academic-section-head">
                <h3>{section.title}</h3>
                <p className="muted">
                  {section.creditHours} hours · GPA {gpaText(section.gpa)}
                </p>
              </div>
              <DataTable
                columns={COLUMNS}
                rows={section.courses}
                rowKey={(row) => `${row.courseCode}-${row.attempt}`}
                caption={`${section.title} ${transcript.academicYear}`}
                testId={`${testId}-courses`}
              />
            </section>
          ))}

          <dl className="facts academic-facts" data-testid={`${testId}-summary`}>
            <div className="fact">
              <dt>Year GPA</dt>
              <dd>{gpaText(transcript.yearGpa)}</dd>
            </div>
            <div className="fact">
              <dt>Cumulative GPA</dt>
              <dd>{gpaText(transcript.cumulativeGpa)}</dd>
            </div>
            <div className="fact">
              <dt>Cumulative completed hours</dt>
              <dd>{transcript.cumulativeCompletedHours}</dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}

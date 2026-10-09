// Reqs 55, 56: a student's transcript for one academic year (every term of it in order, each with
// its GPA), and the same transcript as a PDF. Takes the university studentId, like AcademicHistory.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, DataTable, Field, Icon, Spinner, useToast } from '../../components/ui';
import { gpaText, transcriptFileName } from './academicFormat.js';
import './academic.css';

const COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'grade', header: 'Grade' },
  { key: 'gradePoints', header: 'Points', numeric: true },
];

export function Transcript({ studentId, testId = 'transcript' }) {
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

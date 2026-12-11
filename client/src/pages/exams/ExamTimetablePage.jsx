// A student's exam timetable for a term: the published midterms and finals, with every clash
// arrangement applied (back-to-back, alternate midterm, make-up final). Students open their own
// (/my-exams); the administrator opens a student's (/exam-timetable/:studentId). Also as a PDF.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Toolbar, useToast } from '../../components/ui';
import { ARRANGEMENT, examTime, formatDay } from './examFormat.js';
import './exams.css';

export function ExamTimetablePage() {
  const { studentId } = useParams();
  const { user } = useSession();
  // The administrator builds the schedule but doesn't handle clash cases; they come from Student clashes.
  const isAdmin = user?.role === 'administrator';
  const toast = useToast();
  const { data: terms } = useTerms();
  const [query] = useQueryState();
  const termId = query.termId;
  const params = { termId, ...(studentId && { studentId }) };
  const { data, error, loading } = useLoad(() => (termId ? api.get('/exams/timetable', params).then((r) => r.data) : null), [termId, studentId]);
  const [downloading, setDownloading] = useState(false);

  async function download() {
    setDownloading(true);
    try {
      await api.download('/exams/timetable/pdf', 'exam-timetable.pdf', params);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  }

  // A clash is only flagged in red here (the choice is made on its Exam clashes page). Other
  // arrangements keep their short note for the student; the administrator sees just the badges.
  const isClash = (r) => r.arrangement === 'clash';
  const firstOpenClashId = data?.rows.find(isClash)?.caseId;
  const showNote = (r) => r.note && !isClash(r) && !isAdmin;
  const flag = (r, content) => (isClash(r) ? <span className="exam-clash-flag">{content}</span> : content);
  const days = Object.entries((data?.rows ?? []).reduce((groups, row) => {
    (groups[row.date] ??= []).push(row);
    return groups;
  }, {}))
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .map(([, rows]) => rows.sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '')));

  const title = studentId ? (data ? `Exam timetable: ${data.student.fullName}` : 'Exam timetable') : 'My exams';
  return (
    <>
      <PageHeader
        title={title}
        subtitle={studentId && data ? data.student.studentId : 'Your midterms and finals, with any clash arrangement.'}
        back={studentId ? { to: termId ? `/exam-student-clashes?termId=${termId}` : '/exam-student-clashes', label: 'Student clashes' } : undefined}
        actions={data?.rows.length > 0 && <Button icon="download" onClick={download} loading={downloading}>Download PDF</Button>}
      />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data?.openClashes > 0 && (
        <Notice tone="danger" title={`${data.openClashes} exam clash${data.openClashes === 1 ? '' : 'es'} to solve`} action={<Button size="sm" to={firstOpenClashId ? `/exam-clashes/${firstOpenClashId}` : '/exam-clashes'}>Choose now</Button>}>
          Two exams are at the same time. Choose to sit them back-to-back or take the alternative before the deadline.
        </Notice>
      )}
      {data && !data.rows.length ? (
        <Panel>
          <EmptyState icon="terms" title="No exams published yet">
            The midterms and finals show here once the exam schedule of this term is published.
          </EmptyState>
        </Panel>
      ) : (
        <div className="student-exam-schedule" aria-label="Exam timetable">
          {days.map((rows) => (
            <section className="student-exam-day" key={rows[0].date}>
              <h2 className="student-exam-day-title">{formatDay(rows[0].date, true)}</h2>
              <div className="student-exam-day-entries">
                {rows.map((r) => (
                  <article className={`student-exam-entry${isClash(r) ? ' is-clashing' : ''}`} key={`${r.id}-${r.kind}`}>
                    <div className="student-exam-entry-time">{flag(r, examTime(r) || <span className="text-secondary">With final</span>)}</div>
                    <div className="student-exam-entry-course">
                      {flag(r, <strong>{r.courseCode}</strong>)}
                      <span className="text-secondary">{r.courseName}</span>
                    </div>
                    <div className="student-exam-entry-details">
                      <span>{r.label}</span>
                      {r.arrangement && <Badge tone={ARRANGEMENT[r.arrangement].tone}>{ARRANGEMENT[r.arrangement].label}</Badge>}
                      {showNote(r) && <span className="text-footnote">{r.note}</span>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

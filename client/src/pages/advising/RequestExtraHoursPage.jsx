// Req 83 (Team 2): an Advisor requests extra hours for one of their advising students, on a screen of
// its own. Before any course is picked it says whether the student can get extra hours in the chosen
// term, how many, and if not, why and what to do. While picking, every eligibility rule is checked as
// the courses are ticked, with the estimated cost (req 84 prices: EGP 1,000 a repeated hour, 800 a new one).
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { defaultTerm, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Badge, Button, EmptyState, Field, Icon, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import './extra-hours-request.css';

const NEW_HOUR_PRICE = 800; // EGP per hour of a course not taken before
const PHASES = { registration: 'Registration open', ongoing: 'Ongoing', upcoming: 'Upcoming' };
const hoursText = (n) => `${n} ${n === 1 ? 'hour' : 'hours'}`;

// One course to tick: code and name, hours, whether it is a repeat, its price
function CourseOption({ course, checked, onToggle }) {
  const subtotal = course.creditHours * course.pricePerHour;
  return (
    <label className={`eh-course${checked ? ' is-on' : ''}`}>
      <input type="checkbox" checked={checked} onChange={() => onToggle(course.courseCode)} />
      <span className="eh-course-check" aria-hidden="true">{checked && <Icon name="check" size={14} />}</span>
      <span className="eh-course-main">
        <strong>{course.courseCode}</strong>
        <span className="text-footnote text-secondary">{course.courseName}</span>
      </span>
      <span className="eh-course-tags">
        {course.reason && <Badge tone={course.isRepeated ? 'warning' : 'neutral'}>{course.isRepeated ? 'Repeated' : 'Never taken'}</Badge>}
        <span className="tabular">{hoursText(course.creditHours)}</span>
      </span>
      <span className="eh-course-price tabular">
        {formatMoney(subtotal * 100)}
        <span className="text-caption text-secondary">{formatMoney(course.pricePerHour * 100)} / hour</span>
      </span>
    </label>
  );
}

function CourseGroup({ title, description, courses, codes, onToggle, empty }) {
  return (
    <Panel title={title} description={description}>
      {courses.length ? (
        <div className="eh-courses">
          {courses.map((c) => (
            <CourseOption key={c.courseCode} course={c} checked={codes.includes(c.courseCode)} onToggle={onToggle} />
          ))}
        </div>
      ) : (
        <p className="text-callout text-secondary">{empty}</p>
      )}
    </Panel>
  );
}

// A rule with a tick or a cross, and the numbers behind it
function Check({ passed, title, detail }) {
  return (
    <li className={`eh-check ${passed ? 'is-pass' : 'is-fail'}`}>
      <Icon name={passed ? 'check' : 'alert'} size={16} />
      <span>
        <span className="eh-check-title">{title}</span>
        {detail && <span className="text-footnote text-secondary">{detail}</span>}
      </span>
    </li>
  );
}

// Why nothing can be requested: one card per reason, each with what to do
function Blockers({ eligibility }) {
  const first = eligibility.student.fullName?.split(' ')[0] ?? 'This student';
  return (
    <Panel>
      <div className="eh-blocked">
        <span className="eh-blocked-icon" aria-hidden="true"><Icon name="alert" size={22} /></span>
        <div className="stack-sm">
          <h2 className="eh-blocked-title">Extra hours can’t be requested for {first} in {eligibility.term.name}</h2>
          <p className="text-callout text-secondary">
            {eligibility.blockers.length === 1 ? 'One rule stops this request:' : `${eligibility.blockers.length} rules stop this request:`}
          </p>
          <ul className="eh-reasons">
            {eligibility.blockers.map((b) => (
              <li key={b.rule}>
                <strong>{b.title}</strong>
                <span className="text-callout text-secondary">{b.message}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

export function RequestExtraHoursPage() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const back = `/advising/${studentId}?tab=extra`;

  // Only terms extra hours can still be requested for (the server refuses an ended one)
  const { data: allTerms } = useTerms();
  const terms = (allTerms ?? []).filter((t) => t.phase !== 'ended');
  const termId = terms.some((t) => t._id === query.termId) ? query.termId : defaultTerm(terms)?._id;

  const { data: eligibility, error: eligibilityError } = useLoad(
    () => (termId ? api.get('/extra-hours-requests/eligibility', { studentId, termId }).then((d) => d.data) : null),
    [studentId, termId]
  );
  // The courses to pick from, once a request can be made: the student's mandatory courses offered in
  // the term (Team 2) and the other courses they are eligible for (Team 3, req 70)
  const canRequest = Boolean(eligibility?.canRequest);
  const { data: options, error: optionsError } = useLoad(
    () =>
      termId && canRequest
        ? Promise.all([
            api.get('/extra-hours-requests/mandatory-courses', { studentId, termId }).then((d) => d.data ?? []),
            api.get(`/eligible-courses/${studentId}`, { termId }).then((d) => d.courses ?? []),
          ]).then(([mandatory, eligible]) => ({
            mandatory,
            other: eligible.map((c) => ({ ...c, isRepeated: false, pricePerHour: NEW_HOUR_PRICE })),
          }))
        : null,
    [studentId, termId, canRequest]
  );
  const { data: catalogue } = useLoad(() => api.get('/courses').then((d) => d.courses), []);

  const [codes, setCodes] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setCodes([]);
    setError('');
  }, [termId]);

  const offered = options ? [...options.mandatory, ...options.other] : [];
  const picked = offered.filter((c) => codes.includes(c.courseCode));
  const hours = picked.reduce((n, c) => n + c.creditHours, 0);
  const cost = picked.reduce((sum, c) => sum + c.creditHours * c.pricePerHour, 0);
  const toggle = (code) => setCodes((list) => (list.includes(code) ? list.filter((x) => x !== code) : [...list, code]));

  const allowance = eligibility?.standardAllowance ?? 0;
  const max = eligibility?.maxExtraHours ?? 0;
  const total = allowance + hours;
  const over = hours - max;
  const capRule = eligibility?.bachelorSemester
    ? 'Bachelor semester: up to the 34-hour maximum'
    : eligibility?.graduatingWithinYear
      ? 'Graduating within a year: up to the 34-hour maximum'
      : 'Not graduating within a year: at most 3 extra hours';
  const blockedBy = !codes.length ? 'Pick at least one course.' : over > 0 ? `Remove ${hoursText(over)} to stay within the limit.` : '';

  async function send() {
    setSaving(true);
    setError('');
    try {
      const ids = (catalogue ?? []).filter((c) => codes.includes(c.code)).map((c) => c._id);
      await api.post('/extra-hours-requests', { studentId, termId, courses: ids, requestedHours: hours });
      toast.success(`${hoursText(hours)} requested. The Coordinator has been notified.`);
      navigate(back);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const student = eligibility?.student;
  return (
    <div className="eh-page">
      <PageHeader
        title="Request extra hours"
        subtitle={student ? `${student.fullName} · ${student.studentId} · ${student.major} semester ${student.currentSemester}` : studentId}
        back={{ to: back, label: 'Back to the student' }}
      />

      <Panel>
        <div className="eh-term">
          <Field label="Term" hint="Only current and upcoming terms can get extra hours.">
            <Select value={termId ?? ''} onChange={(e) => setQuery({ termId: e.target.value })} disabled={!terms.length}>
              {terms.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name} · {PHASES[t.phase] ?? t.phase}
                </option>
              ))}
            </Select>
          </Field>
          {eligibility && (
            <div className="figures eh-figures">
              <div className="figure">
                <span className="figure-value">{eligibility.standardAllowance ?? '—'}</span>
                <span className="figure-label">{eligibility.bachelorSemester ? 'Bachelor allowance' : 'Standard allowance'}</span>
              </div>
              <div className="figure">
                <span className="figure-value">{max}</span>
                <span className="figure-label">Extra hours allowed</span>
              </div>
              <div className="figure">
                <span className="figure-value">{eligibility.maxTotalHours}</span>
                <span className="figure-label">Maximum in a term</span>
              </div>
              <div className="figure">
                <span className="figure-value eh-standing">{eligibility.academicStanding === 'probation' ? 'Probation' : 'Good'}</span>
                <span className="figure-label">Academic standing</span>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {allTerms && !terms.length && (
        <EmptyState icon="terms" title="No term open for extra hours">Every term has ended. Extra hours can be requested once a new term is added.</EmptyState>
      )}
      {eligibilityError && (
        <Notice tone="danger" title={eligibilityError.status === 403 ? 'Not your advising student' : 'Couldn’t check the eligibility'}>
          {eligibilityError.message}
        </Notice>
      )}
      {termId && !eligibility && !eligibilityError && <Skeleton width="100%" height="8rem" />}

      {eligibility && !canRequest && <Blockers eligibility={eligibility} />}

      {canRequest && (
        <div className="split eh-split">
          <div className="stack">
            {optionsError && <Notice tone="danger" title="Couldn’t load the courses">{optionsError.message}</Notice>}
            {!options && !optionsError && <Skeleton width="100%" height="12rem" />}
            {options && (
              <>
                <CourseGroup
                  title="Mandatory courses"
                  description="Failed, missed or skipped from an earlier semester, and offered this term. A repeated course costs EGP 1,000 an hour."
                  courses={options.mandatory}
                  codes={codes}
                  onToggle={toggle}
                  empty={`No mandatory course of this student is offered in ${eligibility.term.name}.`}
                />
                <CourseGroup
                  title="Other courses"
                  description="Courses the student is eligible for this term, EGP 800 an hour."
                  courses={options.other}
                  codes={codes}
                  onToggle={toggle}
                  empty={`No other course the student is eligible for is offered in ${eligibility.term.name}.`}
                />
              </>
            )}
          </div>

          <aside className="eh-summary">
            <Panel title="Request summary">
              <div className="stack">
                <div>
                  <div className="inline-between text-callout">
                    <span>Extra hours</span>
                    <strong className="tabular">{hours} of {max}</strong>
                  </div>
                  <div className={`eh-meter${over > 0 ? ' is-over' : ''}`} role="presentation">
                    <span style={{ width: `${max ? Math.min(100, (hours / max) * 100) : 100}%` }} />
                  </div>
                </div>

                <ul className="eh-checks">
                  <Check passed title="Not on academic probation" />
                  <Check
                    passed={total <= eligibility.maxTotalHours}
                    title={`At most ${eligibility.maxTotalHours} hours in total`}
                    detail={`${allowance} allowance + ${hours} extra = ${total}`}
                  />
                  <Check passed={over <= 0} title={capRule} detail={over > 0 ? `${hoursText(over)} too many` : `${hoursText(max - hours)} left`} />
                </ul>

                {picked.length > 0 ? (
                  <ul className="eh-lines">
                    {picked.map((c) => (
                      <li key={c.courseCode} className="inline-between">
                        <span>
                          {c.courseCode} <span className="text-secondary">· {hoursText(c.creditHours)}</span>
                        </span>
                        <span className="tabular">{formatMoney(c.creditHours * c.pricePerHour * 100)}</span>
                      </li>
                    ))}
                    <li className="inline-between eh-total">
                      <span>Estimated cost</span>
                      <strong className="tabular">{formatMoney(cost * 100)}</strong>
                    </li>
                  </ul>
                ) : (
                  <p className="text-callout text-secondary">Tick the courses to request. Their hours and cost add up here.</p>
                )}

                {error && (
                  <Notice tone="danger" title="The request wasn’t sent">
                    {error}
                  </Notice>
                )}
                <Button variant="primary" onClick={send} loading={saving} disabled={Boolean(blockedBy) || !catalogue} data-testid="extra-hours-submit">
                  {hours ? `Request ${hoursText(hours)}` : 'Request extra hours'}
                </Button>
                {blockedBy && <p className="text-footnote text-secondary">{blockedBy}</p>}
                <p className="text-footnote text-secondary">The Coordinator approves or rejects the request. Once approved, the student pays now or with the next installment.</p>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}

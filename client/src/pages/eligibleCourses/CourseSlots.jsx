// Req 75: one chosen course's lecture, tutorial and lab slots in the term, with remaining capacity.
// Each lecture group is shown with the tutorials and labs that belong to it. Full slots are marked,
// slots already in the student's schedule are marked, and overlaps with that schedule are flagged.
// Req 76: tick the slots (weekly meetings) to give the student and Assign them to the student's
// draft. The server refuses overlaps, a course already assigned and full slots (atomic seats).
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Spinner, StatusBadge } from '../../components/ui';

function MeetingRow({ group, meeting, checked, onToggle, pickable, testId }) {
  // Req 76: a full slot can't be taken; req 77: a slot already in the schedule can be ticked to give it up.
  // pickable: false for an offering other than the draft's (or a course not in the draft): view only.
  const blocked = meeting.inSchedule ? false : meeting.full || !pickable;
  return (
    <tr data-testid={`${testId}-meeting`}>
      <td>
        <input
          type="checkbox"
          checked={checked}
          disabled={blocked}
          onChange={() => onToggle(meeting.slotId)}
          aria-label={`Choose ${group.type} ${group.groupNumber} ${meeting.day} ${meeting.startTime}`}
          data-testid={`${testId}-pick`}
        />
      </td>
      <td>
        {group.type} {group.groupNumber}
        {group.major && <span className="muted"> · {group.major}</span>}
      </td>
      <td className="tabular">
        {meeting.day} {meeting.startTime}-{meeting.endTime}
      </td>
      <td>{meeting.room}</td>
      <td>{meeting.instructor ?? '—'}</td>
      <td className="tabular" data-testid={`${testId}-seats`}>
        {meeting.remainingCapacity} / {meeting.maxCapacity}
      </td>
      <td>
        {meeting.full && <StatusBadge status="Full" tone="danger" testId={`${testId}-full`} />}{' '}
        {meeting.inSchedule && <StatusBadge status="In schedule" tone="success" testId={`${testId}-in-schedule`} />}{' '}
        {meeting.clashes.map((clash) => (
          <span key={clash} className="notice notice-danger" data-testid={`${testId}-clash`}>
            {clash}
          </span>
        ))}
        {!meeting.full && !meeting.inSchedule && !meeting.clashes.length && <span className="muted">Available</span>}
      </td>
    </tr>
  );
}

function GroupRows({ group, selected, onToggle, pickable, testId }) {
  return group.meetings.map((meeting) => (
    <MeetingRow
      key={meeting.slotId}
      group={group}
      meeting={meeting}
      checked={selected.has(meeting.slotId)}
      onToggle={onToggle}
      pickable={pickable}
      testId={testId}
    />
  ));
}

// studentId: university ID; termId and courseCode: what to show. onClose hides the panel.
export function CourseSlots({ studentId, termId, courseCode, onClose, testId = 'course-slots' }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => new Set()); // req 76: the slot ids ticked
  const [assigning, setAssigning] = useState(false);
  const [outcome, setOutcome] = useState(null); // req 76: { message, warnings } after an assignment
  const [reload, setReload] = useState(0); // bumped after an assignment to show the new seats
  const [needsDraft, setNeedsDraft] = useState(false); // the student has no schedule for the term yet
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError('');
    api
      .get(`/eligible-courses/${studentId}/slots`, { termId, courseCode })
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId, termId, courseCode, reload]);

  // Another course or term: start again
  useEffect(() => {
    setResult(null);
    setSelected(new Set());
    setOutcome(null);
  }, [studentId, termId, courseCode]);

  function toggle(slotId) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  }

  // Req 76: the server checks everything again (overlaps, already assigned, seats) and answers why not
  async function handleAssign() {
    setAssigning(true);
    setError('');
    setOutcome(null);
    setNeedsDraft(false);
    try {
      const data = await api.post(`/eligible-courses/${studentId}/assignments`, {
        termId,
        courseCode: result.course.code,
        slotIds: [...selected],
      });
      setOutcome({ message: data.message, warnings: data.warnings ?? [] });
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message);
      setNeedsDraft(err.status === 404 && /open the draft first/.test(err.message));
    } finally {
      setAssigning(false);
    }
  }

  // Req 77: the ticked slots split into the ones the student has (given up) and new ones (taken)
  const scheduled = new Set(
    (result?.offerings ?? [])
      .flatMap((o) => [...o.lectureGroups.flatMap((l) => [l, ...l.sections]), ...o.sections])
      .flatMap((g) => g.meetings)
      .filter((m) => m.inSchedule)
      .map((m) => m.slotId)
  );
  const fromSlotIds = [...selected].filter((id) => scheduled.has(id));
  const toSlotIds = [...selected].filter((id) => !scheduled.has(id));

  async function handleChange() {
    setAssigning(true);
    setError('');
    setOutcome(null);
    try {
      const data = await api.patch(`/eligible-courses/${studentId}/assignments`, {
        termId,
        courseCode: result.course.code,
        fromSlotIds,
        toSlotIds,
      });
      setOutcome({ message: data.message, warnings: data.warnings ?? [] });
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setAssigning(false);
    }
  }

  // Req 78: remove the ticked slots the student has, or (no slotIds) every slot of the course
  async function handleRemove(wholeCourse) {
    setAssigning(true);
    setError('');
    setOutcome(null);
    try {
      const data = await api.post(`/eligible-courses/${studentId}/assignments/remove`, {
        termId,
        courseCode: result.course.code,
        ...(wholeCourse ? {} : { slotIds: fromSlotIds }),
      });
      setOutcome({ message: data.message, warnings: data.warnings ?? [] });
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setAssigning(false);
    }
  }

  // No schedule for the term yet: open the draft with Team 4's req 62 route, then Assign again
  async function handleOpenDraft() {
    setOpening(true);
    try {
      await api.post(`/students/${result.student.id}/draft-schedule`, { termId });
      setError('');
      setNeedsDraft(false);
      setOutcome({ message: `Draft opened for ${result.student.fullName} in ${result.term.name}. Now assign the slots.`, warnings: [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setOpening(false);
    }
  }

  const rowProps = { selected, onToggle: toggle, testId };
  return (
    <section className="panel" aria-label={`Slots of ${courseCode}`} data-testid={testId}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>
          {result ? `${result.course.code} ${result.course.name}` : courseCode} · slots in {result?.term.name ?? 'the term'}
        </h3>
        {onClose && (
          <Button variant="secondary" size="sm" onClick={onClose} testId={`${testId}-close`}>
            Close
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
          {error}
        </p>
      )}
      {needsDraft && (
        <Button variant="secondary" onClick={handleOpenDraft} loading={opening} testId={`${testId}-open-draft`}>
          Open the draft for {result?.term.name}
        </Button>
      )}
      {outcome && (
        <div className="notice notice-success" role="status" data-testid={`${testId}-assigned`}>
          <p>{outcome.message}</p>
          {outcome.warnings.length > 0 && (
            <ul>
              {outcome.warnings.map((warning) => (
                <li key={warning} data-testid={`${testId}-warning`}>
                  {warning}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!error && !result && <Spinner label="Loading slots" />}
      {result?.message && (
        <p className="notice" data-testid={`${testId}-none`}>
          {result.message}
        </p>
      )}
      {/* Reqs 76-77: only courses in the draft's course list (Team 4's req 71) can get slots */}
      {result && !result.inDraft && result.offerings.length > 0 && (
        <p className="notice" data-testid={`${testId}-not-in-draft`}>
          {result.course.code} is not in the student&apos;s draft. Add it to the draft (Draft schedule tab) to assign its slots.
        </p>
      )}

      {result?.offerings.map((offering) => {
        // Slots can be picked only from the offering the draft lists for the course
        const pickable = Boolean(result.inDraft) && String(result.inDraft.offeringId) === String(offering.offeringId);
        return (
        <div key={offering.offeringId} data-testid={`${testId}-offering`}>
          <p className="muted">
            Offering for {offering.eligibleGroups.map((g) => `${g.major} semester ${g.semester}`).join(', ') || 'any group'}
            {result.inDraft && (pickable ? ' · the draft’s offering' : ' · not the draft’s offering (view only)')}
          </p>
          <div className="datatable">
            <div className="datatable-frame">
              <table className="datatable-table" data-testid={`${testId}-table`}>
                <thead>
                  <tr>
                    <th>
                      <span className="visually-hidden">Choose</span>
                    </th>
                    <th>Group</th>
                    <th>Day and time</th>
                    <th>Room</th>
                    <th>Instructor</th>
                    <th>Seats left</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {offering.lectureGroups.map((lecture) => [
                    <GroupRows key={`L${lecture.groupNumber}`} group={lecture} pickable={pickable} {...rowProps} />,
                    ...lecture.sections.map((section) => (
                      <GroupRows key={`${section.type}${section.groupNumber}`} group={section} pickable={pickable} {...rowProps} />
                    )),
                  ])}
                  {offering.sections.map((section) => (
                    <GroupRows key={`${section.type}${section.groupNumber}`} group={section} pickable={pickable} {...rowProps} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        );
      })}

      {result?.offerings.length > 0 && (result.inDraft || scheduled.size > 0) && (
        <div className="row">
          {fromSlotIds.length && !toSlotIds.length ? (
            // Req 78: only slots the student has are ticked: remove them
            <Button variant="secondary" onClick={() => handleRemove(false)} loading={assigning} testId={`${testId}-remove`}>
              Remove {fromSlotIds.length} slot(s) from the student's draft
            </Button>
          ) : fromSlotIds.length ? (
            // Req 77: some ticked slots are the student's: give those up and take the others
            <Button onClick={handleChange} loading={assigning} disabled={!toSlotIds.length} testId={`${testId}-change`}>
              Change: give up {fromSlotIds.length}, take {toSlotIds.length} slot(s)
            </Button>
          ) : (
            <Button onClick={handleAssign} loading={assigning} disabled={!selected.size} testId={`${testId}-assign`}>
              Assign {selected.size ? `${selected.size} slot(s)` : 'slots'} to the student's draft
            </Button>
          )}
          {scheduled.size > 0 && (
            // Req 78: take the whole course out of the draft (Team 4's req 72 does the same)
            <Button variant="secondary" onClick={() => handleRemove(true)} loading={assigning} testId={`${testId}-remove-course`}>
              Remove the whole course
            </Button>
          )}
          <span className="muted">
            To assign, tick new slots (a partly assigned course can get its missing lecture, tutorial or lab). To change,
            also tick the In schedule slots to give up. To remove, tick only In schedule slots.
          </span>
        </div>
      )}
    </section>
  );
}

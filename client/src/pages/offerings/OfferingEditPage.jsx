// Req 25: change an offering's instructors and eligible groups, on its own page (like Edit course)
// instead of a dialog. The course, term, status and slots are changed elsewhere (slots have their
// own actions on the offering's page). Only what changed is sent; the server owns the rules.
// Step 3 shows the offering's week: click a class to change it in the box under the grid (the free
// times for it are marked in the grid, click one to move it there), or add one. A slot is saved on
// its own (Save slot); Save changes is only for steps 1 and 2. ?slot=<id> or ?slot=new opens one.
// A slot is deleted by dragging it onto the bin next to Add a slot, or with Delete slot in its box;
// both ask first.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { Button, ConfirmDialog, Field, Icon, Input, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import { FormStep, FormStepper, scrollToStep } from '../../components/ui/FormStepper.jsx';
import { MAJORS, SEMESTERS, dayLabel, newGroupRow, slotName, termName, timeText } from './offeringFields.js';
import { SlotEditor, timeKey } from './SlotEditor.jsx';
import './offerings.css';

const groupsKey = (groups) => groups.map(({ major, semester }) => `${major}-${semester}`).sort().join(',');
const idsKey = (ids) => [...ids].sort().join();

// The search's filter: lecturers are "Dr.", teaching assistants "Eng."
const INSTRUCTOR_FILTERS = {
  all: () => true,
  lecturers: (i) => /^dr\.?\s/i.test(i.name),
  tas: (i) => /^eng\.?\s/i.test(i.name),
};

export function OfferingEditPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error: loadError, setData } = useLoad(
    () =>
      Promise.all([api.get(`/course-offerings/${id}`), api.get('/course-offerings/instructors')]).then(([one, all]) => ({
        offering: one.offering,
        instructors: all.instructors,
      })),
    [id]
  );
  const offering = data?.offering;
  const instructors = data?.instructors;

  const [instructorIds, setInstructorIds] = useState([]);
  const [groups, setGroups] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [instructorSearch, setInstructorSearch] = useState('');
  const [instructorFilter, setInstructorFilter] = useState('all');
  const [instructorOpen, setInstructorOpen] = useState(false); // the search's dropdown list is open
  const [instructorActive, setInstructorActive] = useState(0); // the highlighted name (arrow keys)

  // Start from the saved offering once it has loaded (only once: saving a slot replaces the offering
  // and must not undo instructor or group changes not saved yet)
  const startedFor = useRef(null);
  useEffect(() => {
    if (!offering || startedFor.current === offering._id) return;
    startedFor.current = offering._id;
    setInstructorIds(offering.instructors.map((i) => i._id));
    setGroups(offering.eligibleGroups.map((g) => newGroupRow({ major: g.major, semester: String(g.semester) })));
  }, [offering]);

  // Step 3: the chosen slot lives in the URL (?slot=<id> | new), so the details page can link to it
  const [query, setQuery] = useQueryState();
  const slotParam = query.slot ?? '';
  const selectedSlot = offering?.slots.find((s) => s._id === slotParam) ?? null;
  const adding = slotParam === 'new';
  const editorOpen = Boolean(offering && (adding || selectedSlot));
  const [time, setTime] = useState(''); // the chosen slot's time, "day|start|end"
  const [options, setOptions] = useState(null); // its safe times, for the grid's free cells
  const [slotWarnings, setSlotWarnings] = useState([]);
  const chooseSlot = (value) => setQuery({ slot: value }, { replace: true });

  // Opened from the Adjust screen's "Add a meeting" (state.adjust): the new slot starts as that
  // group's meeting and is checked against the course's new hours (not saved yet). Once it's added,
  // or the editor is cancelled, it goes back to Adjust with its queue, so the course's hours can
  // still be saved at the end. Kept in a ref: changing ?slot= replaces the location and its state.
  const adjust = useRef(location.state?.adjust ?? null).current;
  const adjustPath = `/admin/offerings/${id}/adjust`;
  const backToAdjust = () => navigate(adjustPath, { state: adjust.returnState, replace: true });

  // A newly chosen slot starts at its own time (a new one at the first safe time)
  useEffect(() => {
    setTime(selectedSlot ? timeKey(selectedSlot) : '');
    setOptions(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotParam, selectedSlot?._id]);

  // Opened from the details page for one slot: scroll down to the week once it is there
  const scrolled = useRef(false);
  useEffect(() => {
    if (!offering || !slotParam || scrolled.current) return;
    scrolled.current = true;
    setTimeout(() => scrollToStep('offering-edit-step-slots'), 50);
  }, [offering, slotParam]);

  // Deleting: the slot dragged onto the bin (or whose Delete slot was pressed) waits for a yes
  const [dragging, setDragging] = useState(false); // a slot is being dragged: the bin lights up
  const [overBin, setOverBin] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const askDelete = (slot) => {
    setDeleteError('');
    setToDelete(slot);
  };
  function dropOnBin(e) {
    e.preventDefault();
    setOverBin(false);
    setDragging(false);
    const slotId = e.dataTransfer.getData('text/plain');
    if (slotId === 'new') return chooseSlot(''); // the new slot isn't saved: dropping it just drops it
    const slot = offering?.slots.find((s) => s._id === slotId);
    if (slot) askDelete(slot);
  }
  async function deleteSlot() {
    setDeleting(true);
    setDeleteError('');
    try {
      const result = await api.del(`/course-offerings/${id}/slots/${toDelete._id}`);
      const fresh = await api.get(`/course-offerings/${id}`);
      setData((d) => ({ ...d, offering: fresh.offering }));
      setSlotWarnings(result.warnings ?? []);
      toast.success(result.message ?? 'Slot deleted');
      if (toDelete._id === slotParam) chooseSlot('');
      setToDelete(null);
    } catch (e) {
      setDeleteError(e.message);
    } finally {
      setDeleting(false);
    }
  }

  function slotSaved(result, what) {
    if (adjust && what === 'added') {
      toast.success('Meeting added');
      backToAdjust();
      return;
    }
    setData((d) => ({ ...d, offering: result.offering }));
    setSlotWarnings(result.warnings ?? []);
    toast.success(what === 'added' ? 'Slot added' : 'Slot changed');
    chooseSlot('');
  }

  // Back to the offering's page, keeping the list's filters for its own Back link
  const back = { to: `/admin/offerings/${id}`, label: offering?.course.code ?? 'Offering' };
  const backState = { fromList: location.state?.fromList };

  if (loadError) {
    return (
      <>
        <PageHeader title="Edit offering" back={back} />
        <Notice tone="danger" title={loadError.status === 404 ? 'Offering not found' : 'Couldn’t load this offering'}>
          {loadError.status === 404 ? 'It may have been deleted.' : loadError.message}
        </Notice>
      </>
    );
  }

  // Only what differs from the saved offering is sent
  const changes = {};
  if (offering && idsKey(instructorIds) !== idsKey(offering.instructors.map((i) => i._id))) changes.instructorIds = instructorIds;
  if (offering && groupsKey(groups) !== groupsKey(offering.eligibleGroups)) {
    changes.eligibleGroups = groups.map(({ major, semester }) => ({ major, semester: Number(semester) }));
  }
  const nothingChanged = Object.keys(changes).length === 0;

  const toggleInstructor = (iid) => setInstructorIds((ids) => (ids.includes(iid) ? ids.filter((x) => x !== iid) : [...ids, iid]));
  const setGroup = (key, change) => setGroups((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const chosenInstructors = (instructors ?? []).filter((i) => instructorIds.includes(i._id));
  const search = instructorSearch.trim().toLowerCase();
  const pickable = (instructors ?? []).filter(
    (i) =>
      !instructorIds.includes(i._id) &&
      INSTRUCTOR_FILTERS[instructorFilter](i) &&
      (!search || `${i.name} ${i.email ?? ''}`.toLowerCase().includes(search))
  );
  // Add the picked instructor and clear the search for the next one
  const pickInstructor = (iid) => {
    toggleInstructor(iid);
    setInstructorSearch('');
    setInstructorActive(0);
  };

  async function submit(event) {
    event.preventDefault();
    if (nothingChanged || !instructorIds.length) return;
    setSaving(true);
    setError('');
    try {
      const result = await api.patch(`/course-offerings/${id}`, changes);
      toast.success('Offering saved');
      navigate(back.to, { state: { ...backState, warnings: result.warnings ?? [] } });
    } catch (e) {
      setError(e.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  const steps = [
    { id: 'instructors', title: 'Instructors', done: instructorIds.length > 0 },
    { id: 'groups', title: 'Eligible groups', done: groups.length > 0 },
    { id: 'slots', title: 'Slots', done: Boolean(offering?.slots.length) },
  ];

  // The week: every slot, the chosen one drawn at the time chosen for it (so a move shows before
  // it is saved), a new one drawn where it would go
  const [day, startTime, endTime] = time.split('|');
  const weekSlots = (offering?.slots ?? []).map((s) => ({
    ...s,
    slotId: s._id,
    courseCode: offering.course.code,
    instructor: s.instructor?.name,
    ...(s._id === selectedSlot?._id && time ? { day, startTime, endTime } : {}),
  }));
  if (adding && time) weekSlots.push({ slotId: 'new', courseCode: offering.course.code, type: 'New', groupNumber: 'slot', day, startTime, endTime });
  const freeTimes = editorOpen ? (options ?? []).filter((t) => timeKey(t) !== time) : [];
  // The offering as it will be saved, for the summary next to the save button
  const summary = offering
    ? [
        offering.course.code,
        termName(offering.term),
        instructorIds.length ? `${instructorIds.length} instructor${instructorIds.length === 1 ? '' : 's'}` : 'no instructor yet',
        groups.map((g) => `${g.major} sem ${g.semester}`).join(', ') || 'no group yet',
      ]
    : [];

  return (
    <>
      <PageHeader
        title={offering ? `Edit ${offering.course.code}` : 'Edit offering'}
        subtitle="Instructors and eligible groups. Only what you change is saved; slots are changed on the offering’s page."
        back={back}
      />
      {adjust && (
        <div className="offering-adjust-note">
        <Notice
          tone="info"
          title={`Adding a meeting for ${adjust.preset.type} ${adjust.preset.groupNumber}`}
          action={
            <Button size="sm" onClick={backToAdjust}>
              Back to the hours check
            </Button>
          }
        >
          Pick its time in the Slots step below. Once it’s added you go back to the hours check to finish.
        </Notice>
        </div>
      )}
      <FormStepper steps={steps} idPrefix="offering-edit-step" label="Edit offering steps" />
      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {error && (
            <div className="form-errors">
              <Notice tone="danger" title="The offering couldn’t be saved">
                <ul>
                  {error.split(', ').map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}

          <FormStep
            id="offering-edit-step-instructors"
            number={1}
            title="Instructors"
            hint="At least one. Someone who still teaches a slot can’t be removed until the slot is changed."
            done={steps[0].done}
          >
            <div className="stack-sm">
              {!instructors ? (
                <Skeleton width="60%" />
              ) : (
                <>
                  {/* The chosen ones, always visible whatever the search; click one to remove it */}
                  <div className="instructor-chosen">
                    <span className="field-label">Chosen ({chosenInstructors.length})</span>
                    {chosenInstructors.length ? (
                      <div className="chip-group">
                        {chosenInstructors.map((i) => (
                          <button key={i._id} type="button" className="chip is-on" onClick={() => toggleInstructor(i._id)} aria-label={`Remove ${i.name}`}>
                            {i.name}
                            <Icon name="close" size={14} />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-footnote text-secondary">No instructor yet. Add at least one below.</span>
                    )}
                  </div>

                  {/* Search by name or email; the filter narrows to lecturers or teaching assistants */}
                  <div className="instructor-tools">
                    <div className="instructor-search">
                      <Field label="Add an instructor">
                        <Input
                          type="search"
                          role="combobox"
                          aria-expanded={instructorOpen}
                          aria-controls="instructor-options"
                          aria-autocomplete="list"
                          value={instructorSearch}
                          onChange={(e) => {
                            setInstructorSearch(e.target.value);
                            setInstructorOpen(true);
                            setInstructorActive(0);
                          }}
                          onFocus={() => setInstructorOpen(true)}
                          onBlur={() => setInstructorOpen(false)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setInstructorOpen(true);
                              setInstructorActive((n) => Math.min(n + 1, pickable.length - 1));
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setInstructorActive((n) => Math.max(n - 1, 0));
                            } else if (e.key === 'Enter' && instructorOpen && pickable[instructorActive]) {
                              e.preventDefault(); // pick, don't submit the form
                              pickInstructor(pickable[instructorActive]._id);
                            } else if (e.key === 'Escape') {
                              setInstructorOpen(false);
                            }
                          }}
                          placeholder="Type a name or email, e.g. Amr or ta1@"
                        />
                      </Field>
                      {instructorOpen && (
                        <ul id="instructor-options" role="listbox" className="instructor-options" onMouseDown={(e) => e.preventDefault()}>
                          {pickable.length === 0 ? (
                            <li className="instructor-option-empty">No instructor matches</li>
                          ) : (
                            pickable.map((i, n) => (
                              <li
                                key={i._id}
                                role="option"
                                aria-selected={n === instructorActive}
                                className={`instructor-option${n === instructorActive ? ' is-active' : ''}`}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  pickInstructor(i._id);
                                }}
                                onMouseEnter={() => setInstructorActive(n)}
                              >
                                <span className="instructor-option-name">{i.name}</span>
                                {i.email && <span className="instructor-option-email">{i.email}</span>}
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                    </div>
                    <Field label="Show">
                      <Select value={instructorFilter} onChange={(e) => setInstructorFilter(e.target.value)}>
                        <option value="all">All instructors</option>
                        <option value="lecturers">Lecturers (Dr.)</option>
                        <option value="tas">Teaching assistants (Eng.)</option>
                      </Select>
                    </Field>
                  </div>
                </>
              )}
            </div>
          </FormStep>

          <FormStep
            id="offering-edit-step-groups"
            number={2}
            title="Eligible groups"
            hint="Who may take it. All groups must be in the same semester; another semester needs its own offering."
            done={steps[1].done}
          >
            <div className="stack-sm">
              {!offering ? (
                <Skeleton width="100%" height="2.5rem" />
              ) : (
                <>
                  {groups.map((row) => (
                    <div key={row.key} className="offering-group-row">
                      <Select aria-label="Major" value={row.major} onChange={(e) => setGroup(row.key, { major: e.target.value })}>
                        {MAJORS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </Select>
                      <Select aria-label="Semester" value={row.semester} onChange={(e) => setGroup(row.key, { semester: e.target.value })}>
                        {SEMESTERS.map((n) => (
                          <option key={n} value={n}>
                            Semester {n}
                          </option>
                        ))}
                      </Select>
                      <Button
                        variant="plain"
                        iconOnly
                        icon="close"
                        label={`Remove ${row.major} semester ${row.semester}`}
                        onClick={() => setGroups((rows) => rows.filter((r) => r.key !== row.key))}
                        disabled={groups.length === 1}
                      />
                    </div>
                  ))}
                  <div>
                    <Button
                      size="sm"
                      icon="plus"
                      onClick={() => setGroups((rows) => [...rows, newGroupRow({ major: 'DMET', semester: rows[0]?.semester ?? '1' })])}
                    >
                      Add a group
                    </Button>
                  </div>
                </>
              )}
            </div>
          </FormStep>

          <div className="form-actions">
            {/* The offering as it will be saved */}
            <p className="offering-summary text-footnote" aria-live="polite">
              {summary.map((part, i) => (
                <span key={i} className={i === 0 ? 'offering-summary-code tabular' : undefined}>
                  {part}
                </span>
              ))}
            </p>
            {offering && (nothingChanged || !instructorIds.length) && (
              <span className="form-actions-note text-footnote text-secondary">
                {!instructorIds.length ? 'Add at least one instructor.' : 'No changes yet'}
              </span>
            )}
            <Button variant="secondary" onClick={() => navigate(back.to, { state: backState })}>
              Cancel
            </Button>
            <Button type="submit" variant="success" loading={saving} disabled={!offering || nothingChanged || !instructorIds.length}>
              Save changes
            </Button>
          </div>
        </Panel>
      </form>

      {/* Step 3 sits outside the form above: each slot is saved on its own with Save slot */}
      <Panel padded={false} className="offering-edit-slots">
        <FormStep
          id="offering-edit-step-slots"
          number={3}
          title="Slots"
          hint="Click a class to change it, or add one. Each slot is saved on its own with Save slot, not with Save changes above."
          done={steps[2].done}
        >
          {!offering ? (
            <Skeleton width="100%" height="12rem" />
          ) : (
            <div className="stack-sm">
              {slotWarnings.length > 0 && (
                <Notice tone="warning" title="Saved. Worth checking:">
                  <ul>
                    {slotWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              <div className="offering-edit-slots-bar">
                <span className="text-footnote text-secondary">
                  {editorOpen
                    ? adding
                      ? 'Choose where the new slot goes: a ✓ cell, or the day and time below.'
                      : `Changing ${selectedSlot.type} ${selectedSlot.groupNumber}. Click a ✓ cell to move it there.`
                    : `${offering.slots.length} slot${offering.slots.length === 1 ? '' : 's'}. Click one to change it.`}
                </span>
                <div className="offering-edit-slots-tools">
                  {/* Drop a slot here to delete it (asks first); it lights up while one is dragged */}
                  {offering.slots.length > 0 && (
                    <div
                      className={`slot-bin${dragging ? ' is-armed' : ''}${overBin ? ' is-over' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                      }}
                      onDragEnter={() => setOverBin(true)}
                      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOverBin(false)}
                      onDrop={dropOnBin}
                    >
                      <Icon name="trash" size={16} />
                      {overBin ? 'Let go to delete' : 'Drag a slot here to delete'}
                    </div>
                  )}
                  {!adding && (
                    <Button size="sm" icon="plus" onClick={() => chooseSlot('new')}>
                      Add a slot
                    </Button>
                  )}
                </div>
              </div>
              <WeeklySchedule
                slots={weekSlots}
                emptyText="No slots yet. Add the lecture, tutorial and lab meetings."
                emptyDayText="No class"
                showInstructor
                onSlotClick={(s) => s.slotId !== 'new' && chooseSlot(s.slotId === slotParam ? '' : s.slotId)}
                selected={(s) => (adding ? s.slotId === 'new' : s.slotId === slotParam)}
                freeTimes={freeTimes}
                onFreeClick={(t) => setTime(timeKey(t))}
                freeLabel={adding ? 'Put here' : 'Move here'}
                onSlotDragStart={() => setDragging(true)}
                onSlotDragEnd={() => {
                  setDragging(false);
                  setOverBin(false);
                }}
              />
              {editorOpen && (
                <SlotEditor
                  key={slotParam}
                  offering={offering}
                  slot={selectedSlot}
                  preset={adding && adjust ? adjust.preset : undefined}
                  hours={adjust?.hours}
                  time={time}
                  onTimeChange={setTime}
                  onOptions={setOptions}
                  onSaved={slotSaved}
                  onCancel={() => (adding && adjust ? backToAdjust() : chooseSlot(''))}
                  onDelete={askDelete}
                />
              )}
            </div>
          )}
        </FormStep>
      </Panel>

      <ConfirmDialog
        open={Boolean(toDelete)}
        destructive
        title={toDelete ? `Delete ${slotName(toDelete)}?` : ''}
        confirmLabel="Delete slot"
        loading={deleting}
        onConfirm={deleteSlot}
        onCancel={() => setToDelete(null)}
        message={
          <div className="stack-sm">
            {toDelete && (
              <p>
                {dayLabel(toDelete.day)} {timeText(toDelete)}, room {toDelete.room}. This weekly meeting is removed from the offering.
              </p>
            )}
            {deleteError && <Notice tone="danger">{deleteError}</Notice>}
          </div>
        }
      />
    </>
  );
}

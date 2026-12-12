// Study rooms: a student picks a day and a GUC period, sees which rooms of buildings C and D are empty
// (no lecture, tutorial or lab there and nobody booked them), and books one for themselves or a group
// of classmates by student ID. Everyone in the group gets a confirmation email.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Field, Icon, Input, Notice, Panel, Select, Skeleton, Tabs, useToast } from '../../components/ui';
import { formatDay, STATUS_LABEL, timeRange } from './roomFormat.js';
import { RoomLocation } from './RoomLocation.jsx';
import './rooms.css';

const ID_PATTERN = /^\d{2}-\d{3,5}$/;
// A typed ID that is clearly finished (GUC IDs are like 58-1001), so it can be added without a button
const COMPLETE_ID = /^\d{2}-\d{4,5}$/;

export function BookRoomPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { data: options, error: optionsError } = useLoad(() => api.get('/room-bookings/options').then((r) => r.data), []);

  const [picked, setPicked] = useState({ date: null, period: 1 });
  const date = picked.date ?? options?.days[0]?.date ?? null;
  const [filters, setFilters] = useState({ building: '', part: '', floor: '' });
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(() => new Set()); // the room groups shown expanded

  const query = { date, period: picked.period, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const { data, error, loading, reload } = useLoad(
    () => (date ? api.get('/room-bookings/availability', query).then((r) => r.data) : null),
    [date, picked.period, filters.building, filters.part, filters.floor]
  );

  // The filters offer only what has rooms: the parts of the chosen building, the floors of the chosen
  // building / part (options.buildings: [{ building, parts: [{ part, floors }] }])
  const { parts, floors } = useMemo(() => {
    const all = options?.buildings ?? [];
    const inBuilding = (filters.building ? all.filter((b) => b.building === filters.building) : all).flatMap((b) => b.parts);
    const inPart = filters.part ? inBuilding.filter((p) => p.part === filters.part) : inBuilding;
    return { parts: inBuilding.map((p) => p.part), floors: [...new Set(inPart.flatMap((p) => p.floors))].sort((a, b) => a - b) };
  }, [options, filters.building, filters.part]);

  // Rooms grouped building -> floor (every part of the building on that floor), in order
  const groups = useMemo(() => {
    const buildings = new Map();
    for (const room of data?.rooms ?? []) {
      if (!buildings.has(room.building)) buildings.set(room.building, { key: room.building, building: room.building, floors: new Map() });
      const floors = buildings.get(room.building).floors;
      if (!floors.has(room.floor)) floors.set(room.floor, { key: `${room.building}-${room.floor}`, floor: room.floor, rooms: [] });
      floors.get(room.floor).rooms.push(room);
    }
    return [...buildings.values()].map((b) => {
      const floors = [...b.floors.values()].sort((x, y) => x.floor - y.floor);
      return { ...b, floors, rooms: floors.flatMap((f) => f.rooms) };
    });
  }, [data]);
  const toggle = (key) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  function pick(change) {
    setPicked((p) => ({ ...p, date, ...change }));
    setSelected(null);
  }
  function filter(change) {
    setFilters((f) => ({ ...f, ...change }));
    setSelected(null);
  }

  const period = options?.periods.find((p) => p.number === picked.period);

  return (
    <>
      <PageHeader
        title="Book a study room"
        subtitle="Find an empty room in buildings C and D between your classes, for you or your study group."
        actions={<Button to="/study-rooms/mine" icon="terms">My bookings</Button>}
      />
      {optionsError && <Notice tone="danger">{optionsError.message}</Notice>}

      <Panel title="When" className="room-when">
        {!options ? (
          <Skeleton width="100%" height="5rem" />
        ) : (
          <div className="stack-sm">
            <div className="room-chips" role="radiogroup" aria-label="Day">
              {options.days.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  role="radio"
                  aria-checked={d.date === date}
                  className={`room-chip${d.date === date ? ' is-selected' : ''}`}
                  onClick={() => pick({ date: d.date })}
                >
                  <span className="room-chip-main">{d.date === options.today ? 'Today' : d.day}</span>
                  <span className="room-chip-sub">{formatDay(d.date)}</span>
                </button>
              ))}
            </div>
            <div className="room-chips" role="radiogroup" aria-label="Slot">
              {options.periods.map((p) => (
                <button
                  key={p.number}
                  type="button"
                  role="radio"
                  aria-checked={p.number === picked.period}
                  className={`room-chip${p.number === picked.period ? ' is-selected' : ''}`}
                  onClick={() => pick({ period: p.number })}
                >
                  <span className="room-chip-main">Slot {p.number}</span>
                  <span className="room-chip-sub">{timeRange(p.startTime, p.endTime)}</span>
                </button>
              ))}
            </div>
            <div className="room-filters">
              <Tabs
                variant="segmented"
                label="Building"
                value={filters.building}
                onChange={(building) => filter({ building, part: '', floor: '' })}
                tabs={[{ id: '', label: 'All buildings' }, ...options.buildings.map((b) => ({ id: b.building, label: `Building ${b.building}` }))]}
              />
              <Select aria-label="Part" value={filters.part} onChange={(e) => filter({ part: e.target.value, floor: '' })}>
                <option value="">All parts</option>
                {parts.map((part) => <option key={part} value={part}>{part}</option>)}
              </Select>
              <Select aria-label="Floor" value={filters.floor} onChange={(e) => filter({ floor: e.target.value })}>
                <option value="">All floors</option>
                {floors.map((f) => <option key={f} value={f}>Floor {f}</option>)}
              </Select>
            </div>
          </div>
        )}
      </Panel>

      <div className={`room-layout${selected ? ' has-selection' : ''}`}>
        <Panel
          title="Rooms"
          description={data && period ? `${formatDay(data.date, true)}, slot ${period.number} (${timeRange(period.startTime, period.endTime)})` : undefined}
          actions={data?.summary && (
            <div className="room-legend">
              {['free', 'class', 'booked', 'staff'].map((s) => (
                <span key={s} className={`room-legend-item is-${s}`}>{data.summary[s]} {STATUS_LABEL[s].toLowerCase()}</span>
              ))}
            </div>
          )}
        >
          {error && <Notice tone="danger">{error.message}</Notice>}
          {!data || (loading && !data.rooms.length && !data.blockers.length) ? (
            <Skeleton width="100%" height="14rem" />
          ) : data.myBooking ? (
            <Notice tone="info" title={`You already booked ${data.myBooking} in this slot`} action={<Button size="sm" to="/study-rooms/mine">See my bookings</Button>}>
              You can be in one room per slot. Pick another slot to book again.
            </Notice>
          ) : data.blockers.length ? (
            <Notice tone="warning" title="This slot cannot be booked">
              <ul className="room-blockers">{data.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </Notice>
          ) : !groups.length ? (
            <EmptyState icon="room" title="No rooms match these filters" />
          ) : (
            <div className={`room-groups${loading ? ' is-loading' : ''}`}>
              <div className="room-groups-toolbar">
                <Button variant="plain" size="sm" onClick={() => setOpen(new Set(groups.flatMap((b) => [b.key, ...b.floors.map((f) => f.key)])))}>Expand all</Button>
                <Button variant="plain" size="sm" onClick={() => setOpen(new Set())}>Collapse all</Button>
              </div>
              {groups.map((b) => (
                <RoomGroup key={b.key} title={`Building ${b.building}`} rooms={b.rooms} open={open.has(b.key)} onToggle={() => toggle(b.key)}>
                  <div className="room-subgroups">
                    {b.floors.map((f) => (
                      <RoomGroup key={f.key} title={`Floor ${f.floor}`} rooms={f.rooms} open={open.has(f.key)} onToggle={() => toggle(f.key)} nested>
                        <div className="room-grid">
                          {f.rooms.map((room) => {
                            const free = room.status === 'free';
                            return (
                              <button
                                key={room.code}
                                type="button"
                                disabled={!free}
                                aria-pressed={selected?.code === room.code}
                                title={free ? `Book ${room.code}` : `${room.code}: ${room.reason}`}
                                className={`room-tile is-${room.status}${selected?.code === room.code ? ' is-selected' : ''}`}
                                onClick={() => setSelected(room)}
                              >
                                <span className="room-tile-code">{room.code}</span>
                                <span className="room-tile-reason">{free ? 'Free' : room.reason}</span>
                              </button>
                            );
                          })}
                        </div>
                      </RoomGroup>
                    ))}
                  </div>
                </RoomGroup>
              ))}
            </div>
          )}
        </Panel>

        {selected && data && period && (
          <BookingForm
            onlyBuilding={filters.building}
            room={selected}
            date={data.date}
            period={period}
            maxGroupSize={options.limits.maxGroupSize}
            onCancel={() => setSelected(null)}
            onBooked={({ booking, emailsSent }) => {
              toast.success(`${booking.room} is booked. A confirmation email was sent to ${emailsSent} student${emailsSent === 1 ? '' : 's'}.`);
              navigate('/study-rooms/mine');
            }}
            onTaken={() => {
              setSelected(null);
              reload();
            }}
          />
        )}
      </div>
    </>
  );
}

// A collapsible group of rooms (a building, or a floor inside it); its header shows how many are free
function RoomGroup({ title, rooms, open, onToggle, nested = false, children }) {
  const free = rooms.filter((r) => r.status === 'free').length;
  return (
    <section className={`room-group${nested ? ' is-nested' : ''}${open ? ' is-open' : ''}`}>
      <button type="button" className="room-group-title" aria-expanded={open} onClick={onToggle}>
        <Icon name="chevron-right" size={16} className="room-group-chevron" />
        <span>{title}</span>
        <span className={`room-group-free${free ? '' : ' is-none'}`}>{free} of {rooms.length} free</span>
      </button>
      {open && <div className="room-group-body">{children}</div>}
    </section>
  );
}

// The booking of the chosen room: who comes, then Book
function BookingForm({ room, onlyBuilding, date, period, maxGroupSize, onCancel, onBooked, onTaken }) {
  const [members, setMembers] = useState([]);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState('');
  const [adding, setAdding] = useState(false); // the ID box shows once "Add a classmate" is pressed
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const full = members.length >= maxGroupSize - 1;

  // Adds the typed ID to the group; quiet (no error) when it is not a whole ID yet
  function addMember(quiet = false) {
    const id = draft.trim();
    if (!ID_PATTERN.test(id)) return quiet || !id ? undefined : setDraftError('Enter a student ID such as 58-1001');
    if (members.includes(id)) return setDraftError(`${id} is already in the group`);
    setMembers((m) => [...m, id]);
    setDraft('');
    setDraftError('');
    setAdding(false);
  }

  // No second "Add" press: a whole ID (e.g. 58-1001) is added a moment after the typing stops
  useEffect(() => {
    if (!adding || !COMPLETE_ID.test(draft.trim())) return undefined;
    const timer = setTimeout(() => addMember(true), 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, adding]);

  async function book() {
    setSaving(true);
    setFailure(null);
    try {
      const { data } = await api.post('/room-bookings', { date, period: period.number, room: room.code, memberIds: members });
      onBooked(data);
    } catch (err) {
      setFailure(err);
      if (err.status === 409 && /just booked/.test(err.message)) onTaken();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      className="room-booking-panel"
      title={`Book ${room.code}`}
      description={`${formatDay(date, true)} · slot ${period.number}, ${timeRange(period.startTime, period.endTime)}`}
      actions={<Button variant="plain" size="sm" icon="close" iconOnly label="Close" onClick={onCancel} />}
    >
      <div className="stack-sm">
        <p className="text-callout">
          Building {room.building}, part {room.part}, floor {room.floor}.
        </p>
        {/* Where the room is: the campus mini map and the floors of its wing */}
        <RoomLocation room={room} onlyBuilding={onlyBuilding} />
        {adding ? (
          <form className="room-member-form" onSubmit={(e) => { e.preventDefault(); addMember(); }} noValidate>
            <Field label="Classmate's student ID" hint="Type the ID; it is added by itself. They get the confirmation email too." error={draftError}>
              <div className="room-member-input">
                <Input autoFocus value={draft} placeholder="58-1001" onBlur={() => addMember(true)} onChange={(e) => { setDraft(e.target.value); setDraftError(''); }} />
                <Button variant="plain" icon="close" iconOnly label="Cancel" onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdding(false); setDraft(''); setDraftError(''); }} />
              </div>
            </Field>
          </form>
        ) : (
          <div>
            <Button icon="plus" disabled={full} onClick={() => setAdding(true)}>Add a classmate</Button>
            {full && <p className="text-footnote text-secondary">A group has at most {maxGroupSize} students.</p>}
          </div>
        )}
        <ul className="room-members">
          <li><Badge tone="accent">You</Badge></li>
          {members.map((id) => (
            <li key={id}>
              <span className="room-member">
                {id}
                <button type="button" aria-label={`Remove ${id}`} onClick={() => setMembers((m) => m.filter((x) => x !== id))}>×</button>
              </span>
            </li>
          ))}
        </ul>
        {failure && (
          <Notice tone="danger" title={failure.details.length > 1 ? 'The room could not be booked' : undefined}>
            {failure.details.length > 1 ? <ul className="room-blockers">{failure.details.map((d) => <li key={d}>{d}</li>)}</ul> : failure.message}
          </Notice>
        )}
        <Button variant="primary" icon="check" loading={saving} onClick={book}>
          Book for {members.length + 1} student{members.length ? 's' : ''}
        </Button>
        <p className="text-footnote text-secondary">
          The room is held for your group only. If a class is later scheduled in it, the class comes first and you are emailed.
        </p>
      </div>
    </Panel>
  );
}

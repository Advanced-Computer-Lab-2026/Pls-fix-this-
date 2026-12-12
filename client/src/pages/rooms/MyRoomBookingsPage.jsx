// Study rooms: the student's own bookings (upcoming and past), with cancel (the organizer) and leave
// (a group member). Clicking a booking drops down where its room is (building, wing, floor).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ConfirmDialog, EmptyState, Icon, Notice, Panel, Skeleton, Tabs, useToast } from '../../components/ui';
import { roomFromCode } from './campusMap.js';
import { RoomLocation } from './RoomLocation.jsx';
import { BOOKING_STATUS, formatDay, shownStatus, timeRange } from './roomFormat.js';
import './rooms.css';

export function MyRoomBookingsPage() {
  const toast = useToast();
  const [query, setQuery] = useQueryState({ scope: 'upcoming' });
  const scope = query.scope === 'past' ? 'past' : 'upcoming';
  const { data, error, loading, reload } = useLoad(() => api.get('/room-bookings/mine', { scope }).then((r) => r.data), [scope]);
  const [action, setAction] = useState(null); // { kind: 'cancel' | 'leave', booking }
  const [working, setWorking] = useState(false);
  const [openId, setOpenId] = useState(null); // the booking whose room location is dropped down

  async function confirm() {
    setWorking(true);
    try {
      await api.patch(`/room-bookings/${action.booking.id}/${action.kind}`);
      toast.success(action.kind === 'cancel' ? `${action.booking.room} is free again. Your group was told.` : `You left the booking of ${action.booking.room}.`);
      setAction(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <PageHeader
        title="My room bookings"
        subtitle="The study rooms booked for you, by you or by a classmate."
        actions={<Button variant="primary" icon="plus" to="/study-rooms">Book a room</Button>}
      />
      <Tabs
        tabs={[{ id: 'upcoming', label: 'Upcoming' }, { id: 'past', label: 'Past and cancelled' }]}
        value={scope}
        onChange={(id) => setQuery({ scope: id })}
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {loading && !data ? (
        <Skeleton width="100%" height="10rem" />
      ) : !data?.length ? (
        <Panel>
          <EmptyState
            icon="room"
            title={scope === 'upcoming' ? 'No upcoming bookings' : 'No past bookings'}
            action={scope === 'upcoming' && <Button variant="primary" to="/study-rooms">Book a room</Button>}
          >
            {scope === 'upcoming' ? 'Book an empty room between your classes, alone or with your study group.' : 'Bookings show here once their slot has passed or they are cancelled.'}
          </EmptyState>
        </Panel>
      ) : (
        <ul className="booking-list">
          {data.map((b) => {
            const status = BOOKING_STATUS[shownStatus(b)];
            const room = roomFromCode(b.room);
            const open = openId === b.id;
            const toggle = () => room && setOpenId(open ? null : b.id);
            return (
              <li
                key={b.id}
                className={`booking-card${b.status === 'Cancelled' ? ' is-cancelled' : ''}${room ? ' is-expandable' : ''}${open ? ' is-open' : ''}`}
                onClick={toggle}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    toggle();
                  }
                }}
                tabIndex={room ? 0 : undefined}
                aria-expanded={room ? open : undefined}
                aria-label={room ? `${b.room}, ${formatDay(b.date)}: ${open ? 'hide' : 'show'} where the room is` : undefined}
              >
                <div className="booking-when">
                  <span className="booking-day">{b.day}</span>
                  <span className="booking-date">{formatDay(b.date)}</span>
                </div>
                <div className="booking-main">
                  <div className="booking-head">
                    <span className="booking-room">{b.room}</span>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>
                  <p className="text-callout">
                    Slot {b.period} · {timeRange(b.startTime, b.endTime)}
                  </p>
                  <ul className="room-members">
                    {b.members.map((m) => (
                      <li key={m.id}>
                        <span className={`room-member${m.id === b.organizer.id ? ' is-organizer' : ''}`} title={m.id === b.organizer.id ? 'Booked the room' : undefined}>
                          {m.fullName} <span className="text-secondary">{m.studentId}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {b.status === 'Cancelled' && b.cancelReason && (
                    <p className="text-footnote text-secondary">Cancelled: {b.cancelReason}</p>
                  )}
                </div>
                {/* the buttons act on the booking, they do not open or close it */}
                <div className="booking-actions" onClick={(e) => e.stopPropagation()}>
                  {b.canCancel && (
                    <Button variant="destructive" size="sm" onClick={() => setAction({ kind: 'cancel', booking: b })}>Cancel booking</Button>
                  )}
                  {b.canLeave && (
                    <Button size="sm" onClick={() => setAction({ kind: 'leave', booking: b })}>Leave</Button>
                  )}
                  {room && <Icon name="chevron-down" size={18} className="booking-chevron" />}
                </div>
                {open && (
                  <div className="booking-location" onClick={(e) => e.stopPropagation()}>
                    <RoomLocation room={room} onlyBuilding={room.building} wide />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.kind === 'cancel' ? `Cancel the booking of ${action?.booking.room}?` : `Leave the booking of ${action?.booking.room}?`}
        message={action?.kind === 'cancel'
          ? 'The room becomes free for other students, and everyone in your group gets an email.'
          : 'The room stays booked for the rest of the group; the student who booked it is told.'}
        confirmLabel={action?.kind === 'cancel' ? 'Cancel booking' : 'Leave'}
        cancelLabel="Keep it"
        destructive
        loading={working}
        onConfirm={confirm}
        onCancel={() => setAction(null)}
      />
    </>
  );
}

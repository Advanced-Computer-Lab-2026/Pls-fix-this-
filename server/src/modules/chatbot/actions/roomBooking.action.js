// Action: a study-room booking, through the room-bookings module's service. prepare checks it exactly
// as a booking would, without saving; execute books it (everyone in the group gets the confirmation
// email and notification, as from the Book a room page).
import { checkBooking, createBooking } from '../../room-bookings/room-bookings.service.js';

export const roomBookingAction = {
  kind: 'roomBooking',

  // input: { date, period, room, memberIds }, already checked with room-bookings' createSchema
  // -> { input, details } (details: what the card shows)
  async prepare(user, input, now) {
    const { room, period, day } = await checkBooking(user, input, now);
    return {
      input: { ...input, room: room.code },
      details: {
        room: room.code,
        building: room.building,
        part: room.part,
        floor: room.floor,
        date: input.date,
        day,
        period: period.number,
        startTime: period.startTime,
        endTime: period.endTime,
        classmates: input.memberIds ?? [],
      },
    };
  },

  // Nothing is edited on the card: for another room or slot, the student asks the assistant again
  withEdits: ({ input, details }) => ({ input, details }),

  async execute(user, input, now) {
    const { booking, emailsSent } = await createBooking(user, input, now);
    return {
      result: {
        bookingId: String(booking.id),
        emailsSent,
        members: booking.members.map((member) => member.fullName).filter(Boolean),
      },
    };
  },
};

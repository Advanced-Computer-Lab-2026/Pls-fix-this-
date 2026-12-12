// Tools: study rooms (room-bookings module), for every student. Two only read (the rooms free in a
// slot, the student's bookings). propose_room_booking checks a booking exactly as the Book a room
// page would and shows it as a card under the answer: the assistant never books. Only the student's
// click on the card's button books it (POST /chatbot/actions/:actionId/confirm).
import { getAvailability, getOptions, listMyBookings } from '../../room-bookings/room-bookings.service.js';
import { availabilityQuerySchema, createSchema } from '../../room-bookings/room-bookings.validation.js';
import { BUILDINGS, FLOORS, MAX_GROUP_SIZE, PARTS } from '../../room-bookings/room-bookings.rules.js';
import { actionCard, freeRoomsForModel, myBookingsForModel, proposalForModel, roomOptionsForModel } from '../chatbot.rules.js';
import { proposeAction } from '../actions/index.js';
import { NO_INPUT, checked, withCard } from './common.js';

const DATE = { type: 'string', description: "The day as YYYY-MM-DD, worked out from today's date (e.g. 'tomorrow', 'on Sunday')" };
const SLOT = { type: 'integer', minimum: 1, maximum: 5, description: 'The GUC slot (period) number, 1 to 5 (the times are in bookableDays/slots)' };

export const roomsTools = [
  {
    name: 'find_free_rooms',
    description:
      "Study rooms of buildings C and D. Always returns the days that can be booked (up to a week ahead, no Fridays), the 5 slots with their times, the buildings and the limits. With a date and a slot, also the rooms free then (by part and floor), how many are taken, and why that slot can't be booked if it can't (e.g. the student already booked a room in it). Filters: building, part, floor. Use it before proposing a booking, and for 'is there a free room tomorrow at 10?'.",
    schema: {
      type: 'object',
      properties: {
        date: DATE,
        slot: SLOT,
        building: { type: 'string', enum: Object.keys(BUILDINGS) },
        part: { type: 'string', enum: [...PARTS], description: 'A part of a building' },
        floor: { type: 'integer', minimum: 1, maximum: FLOORS },
      },
      additionalProperties: false,
    },
    async run({ user }, input = {}) {
      const options = roomOptionsForModel(await getOptions());
      if (!input.date || !input.slot) return { options, note: 'Give a date and a slot to see which rooms are free.' };
      const { value, error } = checked(availabilityQuerySchema, {
        date: input.date,
        period: input.slot,
        building: input.building,
        part: input.part,
        floor: input.floor,
      });
      if (error) return { options, error };
      return { options, availability: freeRoomsForModel(await getAvailability(user, value)) };
    },
  },
  {
    name: 'get_my_room_bookings',
    description:
      "The student's upcoming study-room bookings (made by them or by a classmate): room, day and slot, who booked it and the classmates in the group. Use it for 'did I book a room?', and to check after a booking. Cancelling or leaving a booking is done on the My bookings page.",
    schema: NO_INPUT,
    async run({ user }) {
      return myBookingsForModel(await listMyBookings(user, { scope: 'upcoming' }), user.id);
    },
  },
  {
    name: 'propose_room_booking',
    description:
      `Prepares a study-room booking for the student to confirm; it books nothing. Use it only once you know the day, the slot and a free room (from find_free_rooms), and the classmates' student IDs if the student wants a group (up to ${MAX_GROUP_SIZE - 1}, like '58-1001'; never the student's own). It checks everything a booking checks; an error says what to fix. On success a card with a "Book this room" button appears under your answer, and only the student's click books it.`,
    schema: {
      type: 'object',
      properties: {
        date: DATE,
        slot: SLOT,
        room: { type: 'string', description: "A free room's code, like 'C7.203'" },
        classmateIds: {
          type: 'array',
          maxItems: MAX_GROUP_SIZE - 1,
          items: { type: 'string', description: "A classmate's GUC student ID, like '58-1001'" },
          description: 'The classmates to book with, by student ID (leave it out to book for the student alone)',
        },
      },
      required: ['date', 'slot', 'room'],
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(createSchema, {
        date: input.date,
        period: input.slot,
        room: input.room,
        memberIds: input.classmateIds ?? [],
      });
      if (error) return { error };
      const action = await proposeAction(ctx, 'roomBooking', value);
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
];

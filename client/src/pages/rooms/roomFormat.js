// Study rooms: how dates and room states are written on screen

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// "2026-12-13" -> "13 Dec", or with long: "Sunday 13 Dec"
export function formatDay(date, long = false) {
  const [y, m, d] = date.split('-').map(Number);
  const short = `${d} ${MONTHS[m - 1]}`;
  if (!long) return short;
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${short}`;
}

// "13:45" -> "1:45 PM"
export function time12(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

// "10:00", "11:30" -> "10:00 AM – 11:30 AM"
export const timeRange = (start, end) => `${time12(start)} – ${time12(end)}`;

export const STATUS_LABEL = { free: 'Free', class: 'Class', booked: 'Booked', staff: 'Staff' };

export const BOOKING_STATUS = {
  Booked: { label: 'Booked', tone: 'success' },
  Cancelled: { label: 'Cancelled', tone: 'neutral' },
  Ended: { label: 'Ended', tone: 'neutral' },
};

// Booked bookings whose period has started show as ended in lists of past bookings
export const shownStatus = (booking, now = Date.now()) =>
  booking.status === 'Booked' && new Date(booking.startsAt).getTime() <= now ? 'Ended' : booking.status;

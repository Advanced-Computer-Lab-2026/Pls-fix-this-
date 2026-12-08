// Tool: the student's in-app notifications (both student types). The advisor and the schedule
// status need no tool: they are in the facts the assistant gets with every question.
import { getNotifications } from '../../notifications/notifications.service.js';

const MAX_NOTIFICATIONS = 15;

export const accountTools = [
  {
    name: 'get_notifications',
    description:
      "The student's latest in-app notifications (newest first): title, message, type, whether it was read, and when. Input: unreadOnly true to get only the unread ones. Use it for 'what did I miss' or 'why did I get a notification'.",
    schema: {
      type: 'object',
      properties: { unreadOnly: { type: 'boolean', description: 'Only notifications not read yet' } },
      additionalProperties: false,
    },
    async run({ user }, { unreadOnly = false } = {}) {
      const all = await getNotifications(user.id);
      const list = unreadOnly ? all.filter((notification) => !notification.read) : all;
      return {
        unreadCount: all.filter((notification) => !notification.read).length,
        notifications: list.slice(0, MAX_NOTIFICATIONS).map(({ title, message, type, read, createdAt }) => ({
          title,
          message,
          type,
          read,
          createdAt,
        })),
      };
    },
  },
];

// Tool: whole-schedule group swaps (normal students only)
import { getMySwapGroups } from '../../schedules/schedules.service.js';
import { listMySwapRequests, listOpenSwapRequests } from '../../swaps/swaps.service.js';
import { NO_INPUT, settle } from './common.js';

export const swapsTools = [
  {
    name: 'get_swap_options',
    description:
      "The normal student's group swap situation: their current group and the groups with exactly the same courses they could ask for, their own swap requests with statuses (Open, Completed, Withdrawn, Expired), and other students' open requests that want the student's group (anonymous). Use it for 'which groups can I swap to', 'is anyone asking for my group', 'what happened to my swap request'.",
    schema: NO_INPUT,
    async run({ user }) {
      // Each part on its own: without a processed schedule there are no groups, but the requests remain
      const [groups, myRequests, requestsForMyGroup] = await Promise.all([
        settle(getMySwapGroups(user), 'swap groups'),
        settle(listMySwapRequests(user), 'own swap requests'),
        settle(listOpenSwapRequests(user), 'open swap requests'),
      ]);
      return { groups, myRequests, requestsForMyGroup };
    },
  },
];

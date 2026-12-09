// Tool: the academic terms' dates and deadlines (both student types)
import { listTerms } from '../../academicTerms/academicTerms.service.js';
import { cairoCalendarDate } from '../../../core/utils/cairoDate.js';
import { describeTerm, nextTermAfter, pickCurrentTerm } from '../chatbot.rules.js';
import { NO_INPUT } from './common.js';

// The term running now (else the next one), for tools that need a term; null when there is none
export async function currentTerm() {
  return pickCurrentTerm(await listTerms());
}

export const termsTools = [
  {
    name: 'get_terms',
    description:
      "Today's date and the current (or next) academic term plus the term after it: their dates (registration, advising deadline, swap deadline, teaching start and end, term end), where the term is now, its teaching weeks, and which deadline-guarded actions (registration, advising, swap) are still open. Use it for any question about dates, deadlines, the teaching week or 'can I still...'. teaching.week and teaching.totalWeeks are exactly what the home page shows ('Week 12 of 15'): use them for 'what week is it' and 'how many weeks does the term have', and never count weeks from the dates yourself.",
    schema: NO_INPUT,
    async run() {
      const terms = await listTerms();
      const current = pickCurrentTerm(terms);
      return {
        today: cairoCalendarDate(),
        currentTerm: describeTerm(current),
        nextTerm: describeTerm(nextTermAfter(terms, current)),
      };
    },
  },
];

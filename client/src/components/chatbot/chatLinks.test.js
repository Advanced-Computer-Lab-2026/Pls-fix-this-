import { describe, expect, it } from 'vitest';
import { menuFor } from '../../session/menu.js';
import { describeLink } from './chatLinks.js';

const advising = menuFor('student', 'advising');
const normal = menuFor('student', 'normal');

describe('describeLink', () => {
  it('names the menu group a page sits in, with the page’s menu icon', () => {
    expect(describeLink({ to: '/payment-requests', label: 'Payment requests' }, advising)).toEqual({
      trail: 'Finances › Payment requests',
      icon: 'requests',
    });
  });

  it('says a top-level page is in the main menu', () => {
    expect(describeLink({ to: '/schedule', label: 'My schedule' }, normal)).toEqual({
      trail: 'Main menu',
      icon: 'terms',
    });
  });

  it('picks the most specific page, not the first that starts the same', () => {
    expect(describeLink({ to: '/schedule/courses', label: 'My courses' }, normal)).toEqual({
      trail: 'Main menu',
      icon: 'courses',
    });
  });

  it('adds the name of a page under a menu page, with its menu page’s icon', () => {
    expect(describeLink({ to: '/payment-requests/42', label: 'Bill details' }, advising)).toEqual({
      trail: 'Finances › Payment requests › Bill details',
      icon: 'requests',
    });
  });

  it('gives a page outside the menu no trail, and its own icon if it has one', () => {
    expect(describeLink({ to: '/notifications', label: 'Notifications' }, normal)).toEqual({
      trail: null,
      icon: 'notifications',
    });
    expect(describeLink({ to: '/somewhere-else', label: 'Elsewhere' }, normal)).toEqual({
      trail: null,
      icon: 'arrowUpRight',
    });
  });
});

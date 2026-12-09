// Where a page link from the assistant leads, said the way the site's menu says it, and the menu's
// icon for that page. Shown on the link's pill: "Finances › Payment requests" under the page's name.
// Pure: the link and the student's menu (session/menu.js, menuFor) in, { trail, icon } out.
import { iconForPath } from '../../session/menu.js';

// The fallback icon for a page with none of its own
const DEFAULT_ICON = 'arrowUpRight';

// Does a menu page cover this path? The page itself, or a page under it (/payment-requests/42)
const covers = (to, path) => to === path || (to !== '/' && path.startsWith(`${to}/`));

export function describeLink(link, menu = []) {
  const path = (link.to ?? '').split(/[?#]/)[0];
  // Each menu page with the group it sits in, if any
  const pages = menu.flatMap((item) =>
    item.children ? item.children.map((child) => ({ page: child, group: item.label })) : [{ page: item, group: null }]
  );
  // The most specific page wins: /schedule/courses is "My courses", not "My schedule"
  const found = pages
    .filter(({ page }) => page.to && covers(page.to, path))
    .sort((a, b) => b.page.to.length - a.page.to.length)[0];

  // Not in the menu (e.g. Notifications, in the top bar): no trail, the page's own icon if it has one
  if (!found) return { trail: null, icon: iconForPath(path) ?? DEFAULT_ICON };

  const { page, group } = found;
  const trail = [group, page.label];
  // A page under a menu page (a bill, a course) adds its own name
  if (page.to !== path && link.label !== page.label) trail.push(link.label);
  return {
    // A top-level page alone would only repeat its name, so it says where it is: the main menu
    trail: trail.filter(Boolean).length > 1 ? trail.filter(Boolean).join(' › ') : 'Main menu',
    icon: page.icon ?? DEFAULT_ICON,
  };
}

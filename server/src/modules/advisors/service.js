import User from '../users/user.model.js';
import { AdvisorError, parseEmail } from './validation.js';

const FIELDS = 'fullName gucEmail isActive inAdvisingSystem';

const toAdvisor = (u) => ({
  id: u._id,
  fullName: u.fullName,
  gucEmail: u.gucEmail,
  accountStatus: u.isActive ? 'active' : 'inactive',
  inAdvisingSystem: u.inAdvisingSystem === true,
});

// Shows the advisor's full name once a valid email is entered
export async function lookupAdvisor(rawEmail) {
  const gucEmail = parseEmail(rawEmail);
  const user = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!user) throw new AdvisorError(404, 'No advisor account found with this email');
  return toAdvisor(user);
}

export async function addAdvisor(rawEmail) {
  const gucEmail = parseEmail(rawEmail);

  // One atomic update, so two coordinators can't both "add" the same advisor
  const updated = await User.findOneAndUpdate(
    { gucEmail, role: 'advisor', isActive: true, inAdvisingSystem: { $ne: true } },
    { $set: { inAdvisingSystem: true } },
    { new: true }
  ).select(FIELDS).lean();
  if (updated) return toAdvisor(updated);

  // Not updated: find out why, so the message is accurate
  const existing = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!existing) throw new AdvisorError(404, 'No advisor account found with this email');
  if (!existing.isActive) throw new AdvisorError(400, 'This advisor account is deactivated');
  throw new AdvisorError(409, 'This advisor is already in the advising system');
}

export async function removeAdvisor(rawEmail) {
  const gucEmail = parseEmail(rawEmail);

  // Atomic soft-remove: nothing is deleted, history keeps pointing at this user
  const updated = await User.findOneAndUpdate(
    { gucEmail, role: 'advisor', inAdvisingSystem: true },
    { $set: { inAdvisingSystem: false } },
    { new: true }
  ).select(FIELDS).lean();
  if (updated) return toAdvisor(updated);

  const existing = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!existing) throw new AdvisorError(404, 'No advisor account found with this email');
  throw new AdvisorError(409, 'This advisor is not in the advising system');
}
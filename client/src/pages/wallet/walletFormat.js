// Pure helpers for the wallet page: the history (newest first, amounts in piasters) in, what to
// show out.

// Everything credited and everything debited, in piasters: → { credits: 500000, debits: 180000 }
export function walletTotals(history = []) {
  return history.reduce(
    (sum, entry) => {
      if (entry.type === 'credit') sum.credits += entry.amount;
      else sum.debits += entry.amount;
      return sum;
    },
    { credits: 0, debits: 0 }
  );
}

// The history split by month, keeping its order (newest first):
//   → [{ key: '2026-11', label: 'November 2026', entries: [...] }]
export function groupByMonth(history = []) {
  const groups = [];
  for (const entry of history) {
    const date = new Date(entry.createdAt);
    const key = Number.isNaN(date.getTime())
      ? 'unknown'
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    let group = groups.find((g) => g.key === key);
    if (!group) {
      const label = key === 'unknown' ? 'Undated' : new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(date);
      group = { key, label, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

// ---------- Top up ----------
// Whole piasters. The limits are the API's (gateway.rules.js: AMOUNT_LIMITS.wallet_top_up), which
// checks them again.
export const TOP_UP_LIMITS = { min: 10_00, max: 20_000_00 };
export const TOP_UP_PRESETS = [100_00, 250_00, 500_00, 1000_00];

// What was typed as pounds ("250", "250.5", "1,000.75") as piasters:
//   → { amount: 25000, error: null } or { amount: null, error: 'why not' }
export function parseTopUpAmount(text) {
  const clean = String(text ?? '').replace(/[,\s]/g, '');
  if (!clean) return { amount: null, error: 'Enter an amount' };
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return { amount: null, error: 'Enter an amount in pounds, e.g. 250 or 250.50' };
  const amount = Math.round(Number(clean) * 100);
  if (amount < TOP_UP_LIMITS.min) return { amount: null, error: 'The smallest top-up is EGP 10' };
  if (amount > TOP_UP_LIMITS.max) return { amount: null, error: 'The largest top-up is EGP 20,000' };
  return { amount, error: null };
}

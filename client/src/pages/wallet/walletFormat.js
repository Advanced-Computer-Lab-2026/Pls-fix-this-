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

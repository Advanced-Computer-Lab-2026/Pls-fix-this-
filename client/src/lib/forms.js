// Form helpers shared by every create/edit screen. Pure: no React.

// The server answers several broken rules in one message, separated by commas. Each part that
// starts with a field's name ("advisingDeadline must not be after teachingEndDate") is shown next
// to that field (§16: validate inline); the rest go above the form.
export function splitServerErrors(message, fieldKeys) {
  const byField = {};
  const general = [];
  for (const part of String(message ?? '').split(', ').filter(Boolean)) {
    const key = part.match(/^"?([A-Za-z.]+)"?\s/)?.[1]?.split('.')[0];
    if (fieldKeys.includes(key) && !byField[key]) byField[key] = sentence(part.replace(/"/g, ''));
    else general.push(sentence(part.replace(/"/g, '')));
  }
  return { byField, general };
}

// "academicYear must look like 2026/2027" -> "Academic year must look like 2026/2027"
function sentence(text) {
  const human = text.replace(/^([a-z]+[A-Z][A-Za-z]*)/, (key) => key.replace(/([A-Z])/g, ' $1').toLowerCase());
  return human.charAt(0).toUpperCase() + human.slice(1);
}

// Only the values that differ from the original (for PATCH)
export function changedValues(values, original, keys = Object.keys(values)) {
  return Object.fromEntries(
    keys.filter((key) => JSON.stringify(values[key]) !== JSON.stringify(original[key])).map((key) => [key, values[key]])
  );
}

// A stored date as the yyyy-mm-dd text a date input holds
export const toDateInput = (value) => (value ? String(value).slice(0, 10) : '');

export const NO_ERRORS = { byField: {}, general: [] };

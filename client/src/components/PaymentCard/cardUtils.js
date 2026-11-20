// Pure helpers for the card form: brand detection, masks, formatting, Luhn and expiry checks.
// Values in, answers out: nothing here stores, logs or sends card data.

// The first match wins, so the narrower patterns come first. Meeza (the Egyptian national scheme)
// is left out on purpose: its BIN ranges could not be confirmed, and a wrong range would mislabel
// other cards.
const BRAND_PATTERNS = [
  ['amex', /^3[47]/],
  ['dinersclub', /^3(0[0-5]|[68])/],
  ['jcb', /^35(2[89]|[3-8])/],
  ['visa', /^4/],
  // 51-55, and the 2-series 2221-2720
  ['mastercard', /^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/],
  ['discover', /^(6011|65|64[4-9])/],
  ['unionpay', /^62/],
  ['troy', /^9792/],
];

export const BRAND_NAMES = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  unionpay: 'UnionPay',
  dinersclub: 'Diners Club',
  jcb: 'JCB',
  troy: 'Troy',
  unknown: 'Card',
};

const DEFAULT_MASK = '#### #### #### ####';
const MASKS = {
  amex: '#### ###### #####',
  dinersclub: '#### ###### ####',
};

export const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');

// 'visa' | 'mastercard' | 'amex' | ... | 'unknown', from as many digits as have been typed
export function detectBrand(number) {
  const digits = onlyDigits(number);
  for (const [brand, pattern] of BRAND_PATTERNS) {
    if (pattern.test(digits)) return brand;
  }
  return 'unknown';
}

// Where the digits and the spaces go: '#### #### #### ####', or the Amex and Diners groupings
export function getMask(brand) {
  return MASKS[brand] ?? DEFAULT_MASK;
}

// How many digits a full number of this brand has
export function getNumberLength(brand) {
  return getMask(brand).replace(/ /g, '').length;
}

export function getCvvLength(brand) {
  return brand === 'amex' ? 4 : 3;
}

// The digits laid out on the brand's mask, for the input: '4111111111111111' → '4111 1111 1111 1111'
export function formatCardNumber(digits, brand = detectBrand(digits)) {
  const clean = onlyDigits(digits);
  let out = '';
  let used = 0;
  for (const slot of getMask(brand)) {
    if (used >= clean.length) break;
    if (slot === '#') {
      out += clean[used];
      used += 1;
    } else {
      out += slot;
    }
  }
  return out;
}

// What the card graphic shows, one character per mask position: '#' until a digit is typed, the
// real digit in the first four and last four positions, and '*' for every digit between them
// (so the full number is never on screen at once).
//   '41111111' on a Visa → ['4','1','1','1',' ','*','*','*','*',' ','#',...]
export function cardDisplayChars(digits, brand = detectBrand(digits)) {
  const clean = onlyDigits(digits);
  const total = getNumberLength(brand);
  let position = 0;
  return [...getMask(brand)].map((slot) => {
    if (slot !== '#') return slot;
    const index = position;
    position += 1;
    if (index >= clean.length) return '#';
    return index >= 4 && index < total - 4 ? '*' : clean[index];
  });
}

// The checksum every card number carries
export function luhnCheck(number) {
  const digits = onlyDigits(number);
  if (digits.length < 2) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

// A card is good through the last day of its expiry month. month '01'..'12', year '2026'
export function isExpiryValid(month, year, now = new Date()) {
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(m) || !Number.isInteger(y) || m < 1 || m > 12 || String(year).length !== 4) return false;
  if (y !== now.getFullYear()) return y > now.getFullYear();
  return m >= now.getMonth() + 1;
}

export const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

// This year and the twelve after it
export function expiryYears(now = new Date()) {
  return Array.from({ length: 13 }, (_, i) => String(now.getFullYear() + i));
}

// In the current year, the months that have already passed cannot be picked
export function isMonthPast(month, year, now = new Date()) {
  return Number(year) === now.getFullYear() && Number(month) < now.getMonth() + 1;
}

// Letters (of any alphabet), spaces and the marks that appear in names
export function cleanName(value) {
  return String(value ?? '')
    .replace(/[^\p{L}\p{M} '.-]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s+/, '');
}

// One message per field that is wrong, or null: → { number, name, expiry, cvv }
export function validateCard({ number, name, month, year, cvv }, now = new Date()) {
  const brand = detectBrand(number);
  const digits = onlyDigits(number);
  const cvvLength = getCvvLength(brand);

  let numberError = null;
  if (!digits) numberError = 'Enter the card number';
  else if (digits.length < getNumberLength(brand)) numberError = 'The card number is incomplete';
  else if (!luhnCheck(digits)) numberError = 'This card number is not valid';

  let expiryError = null;
  if (!month || !year) expiryError = 'Choose the expiry month and year';
  else if (!isExpiryValid(month, year, now)) expiryError = 'This card has expired';

  return {
    number: numberError,
    name: name.trim() ? null : 'Enter the name on the card',
    expiry: expiryError,
    cvv: onlyDigits(cvv).length === cvvLength ? null : `Enter the ${cvvLength}-digit security code`,
  };
}

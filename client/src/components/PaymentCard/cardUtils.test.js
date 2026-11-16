import { describe, expect, it } from 'vitest';
import {
  cardDisplayChars,
  cleanName,
  detectBrand,
  expiryYears,
  formatCardNumber,
  getCvvLength,
  getMask,
  getNumberLength,
  isExpiryValid,
  isMonthPast,
  luhnCheck,
  validateCard,
} from './cardUtils.js';
import { SANDBOX_CARDS, sandboxOutcome } from './sandboxCards.js';

describe('detectBrand', () => {
  it.each([
    ['4111111111111111', 'visa'],
    ['4', 'visa'],
    ['5555555555554444', 'mastercard'],
    ['2221000000000009', 'mastercard'],
    ['2720990000000000', 'mastercard'],
    ['378282246310005', 'amex'],
    ['34', 'amex'],
    ['30569309025904', 'dinersclub'],
    ['3530111333300000', 'jcb'],
    ['6011111111111117', 'discover'],
    ['6221260000000000', 'unionpay'],
    ['9792030000000000', 'troy'],
  ])('%s is %s', (number, brand) => {
    expect(detectBrand(number)).toBe(brand);
  });

  it('is unknown until the digits say otherwise, and ignores spaces', () => {
    expect(detectBrand('')).toBe('unknown');
    expect(detectBrand('2')).toBe('unknown');
    expect(detectBrand('2220')).toBe('unknown');
    expect(detectBrand('9')).toBe('unknown');
    expect(detectBrand('3782 822463 10005')).toBe('amex');
  });
});

describe('masks and lengths', () => {
  it('uses 4-4-4-4 by default, 4-6-5 for Amex and 4-6-4 for Diners', () => {
    expect(getMask('visa')).toBe('#### #### #### ####');
    expect(getMask('unknown')).toBe('#### #### #### ####');
    expect(getMask('amex')).toBe('#### ###### #####');
    expect(getMask('dinersclub')).toBe('#### ###### ####');
    expect(getNumberLength('visa')).toBe(16);
    expect(getNumberLength('amex')).toBe(15);
    expect(getNumberLength('dinersclub')).toBe(14);
  });

  it('asks for a 4-digit CVV on Amex and 3 digits elsewhere', () => {
    expect(getCvvLength('amex')).toBe(4);
    expect(getCvvLength('visa')).toBe(3);
    expect(getCvvLength('unknown')).toBe(3);
  });
});

describe('formatCardNumber', () => {
  it('groups the digits on the brand mask', () => {
    expect(formatCardNumber('4111111111111111')).toBe('4111 1111 1111 1111');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(formatCardNumber('30569309025904')).toBe('3056 930902 5904');
  });

  it('formats a number that is still being typed, with no trailing space', () => {
    expect(formatCardNumber('')).toBe('');
    expect(formatCardNumber('4111')).toBe('4111');
    expect(formatCardNumber('41111')).toBe('4111 1');
    expect(formatCardNumber('4111 11')).toBe('4111 11');
  });

  it('drops anything that is not a digit and anything past the mask', () => {
    expect(formatCardNumber('4111-1111 1111x1111')).toBe('4111 1111 1111 1111');
    expect(formatCardNumber('41111111111111119999')).toBe('4111 1111 1111 1111');
  });
});

describe('cardDisplayChars (what the card graphic shows)', () => {
  const shown = (number) => cardDisplayChars(number).join('');

  it('shows # for every digit not typed yet', () => {
    expect(shown('')).toBe('#### #### #### ####');
    expect(shown('41')).toBe('41## #### #### ####');
  });

  it('shows only the first four and last four digits; the rest become *', () => {
    expect(shown('4111111111111111')).toBe('4111 **** **** 1111');
    expect(shown('411111111')).toBe('4111 **** *### ####');
    expect(shown('378282246310005')).toBe('3782 ****** *0005');
  });
});

describe('luhnCheck', () => {
  it('accepts valid numbers', () => {
    for (const number of ['4111111111111111', '378282246310005', '5555 5555 5555 4444', '30569309025904']) {
      expect(luhnCheck(number)).toBe(true);
    }
  });

  it('rejects a wrong check digit, a swapped pair and an empty value', () => {
    expect(luhnCheck('4111111111111112')).toBe(false);
    expect(luhnCheck('4111111111111191')).toBe(false);
    expect(luhnCheck('')).toBe(false);
    expect(luhnCheck('0')).toBe(false);
  });
});

describe('expiry', () => {
  const now = new Date(2026, 10, 16); // 16 November 2026

  it('is valid through the end of the expiry month', () => {
    expect(isExpiryValid('11', '2026', now)).toBe(true);
    expect(isExpiryValid('12', '2026', now)).toBe(true);
    expect(isExpiryValid('01', '2027', now)).toBe(true);
  });

  it('rejects a month or year that has passed, and values that are not a date', () => {
    expect(isExpiryValid('10', '2026', now)).toBe(false);
    expect(isExpiryValid('12', '2025', now)).toBe(false);
    expect(isExpiryValid('', '2027', now)).toBe(false);
    expect(isExpiryValid('13', '2027', now)).toBe(false);
    expect(isExpiryValid('05', '27', now)).toBe(false);
  });

  it('offers this year and the next twelve, and marks passed months of this year', () => {
    const years = expiryYears(now);
    expect(years).toHaveLength(13);
    expect(years[0]).toBe('2026');
    expect(years.at(-1)).toBe('2038');
    expect(isMonthPast('10', '2026', now)).toBe(true);
    expect(isMonthPast('11', '2026', now)).toBe(false);
    expect(isMonthPast('01', '2027', now)).toBe(false);
    expect(isMonthPast('01', '', now)).toBe(false);
  });
});

describe('cleanName', () => {
  it('keeps letters, spaces and the marks names use', () => {
    expect(cleanName("Mary-Jane O'Neil Jr.")).toBe("Mary-Jane O'Neil Jr.");
    expect(cleanName('يوسف أحمد')).toBe('يوسف أحمد');
  });

  it('drops digits and symbols, and extra spaces', () => {
    expect(cleanName('J0hn  D@e!')).toBe('Jhn De');
    expect(cleanName('  Sara')).toBe('Sara');
  });
});

describe('validateCard', () => {
  const now = new Date(2026, 10, 16);
  const good = { number: '4111111111111111', name: 'Sara Ali', month: '12', year: '2027', cvv: '123' };

  it('has no message for a valid card', () => {
    expect(validateCard(good, now)).toEqual({ number: null, name: null, expiry: null, cvv: null });
    expect(validateCard({ ...good, number: '378282246310005', cvv: '1234' }, now).cvv).toBe(null);
  });

  it('names what is wrong with each field', () => {
    expect(validateCard({ ...good, number: '' }, now).number).toBe('Enter the card number');
    expect(validateCard({ ...good, number: '41111111' }, now).number).toBe('The card number is incomplete');
    expect(validateCard({ ...good, number: '4111111111111112' }, now).number).toBe('This card number is not valid');
    expect(validateCard({ ...good, name: '   ' }, now).name).toBe('Enter the name on the card');
    expect(validateCard({ ...good, month: '' }, now).expiry).toBe('Choose the expiry month and year');
    expect(validateCard({ ...good, month: '10', year: '2026' }, now).expiry).toBe('This card has expired');
    expect(validateCard({ ...good, cvv: '12' }, now).cvv).toBe('Enter the 3-digit security code');
    expect(validateCard({ ...good, number: '378282246310005' }, now).cvv).toBe('Enter the 4-digit security code');
  });
});

describe('sandbox test cards', () => {
  it('are all valid card numbers of the brand they claim', () => {
    for (const card of SANDBOX_CARDS) {
      expect(luhnCheck(card.number), card.number).toBe(true);
      expect(card.number).toHaveLength(getNumberLength(detectBrand(card.number)));
    }
  });

  it('answer as listed; any other card is approved', () => {
    expect(sandboxOutcome('4242 4242 4242 4242')).toBe('approved');
    expect(sandboxOutcome('4000000000000002')).toBe('declined');
    expect(sandboxOutcome('4000 0000 0000 9995')).toBe('insufficient_funds');
    expect(sandboxOutcome('4000000000000069')).toBe('expired_card');
    expect(sandboxOutcome('4111111111111111')).toBe('approved');
  });
});

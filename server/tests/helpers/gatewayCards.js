// Test helper: the sandbox bank's cards saved to a student, and the card body the checkout's
// complete step takes. Slots match STARTER_CARDS in gateway.rules.js.
import assert from 'node:assert/strict';
import { SANDBOX_CVV } from '../../src/modules/gateway/gateway.rules.js';

export const SLOT = { good: 1, endsThisMonth: 2, lowBalance: 3, expired: 4, blocked: 5 };

// get(path) → a supertest response, e.g. (path) => http.get(path)
export async function savedCards(get) {
  const res = await get('/api/gateway/cards');
  assert.equal(res.status, 200, res.text);
  return res.body.cards;
}

// What the card form sends for a saved card, with the right security code unless overridden
export function cardBody(saved, overrides = {}) {
  return {
    number: saved.number,
    name: saved.holderName,
    month: saved.expMonth,
    year: saved.expYear,
    cvv: SANDBOX_CVV,
    ...overrides,
  };
}

// The card body for one of the student's starter cards
export async function starterCard(get, slot = SLOT.good, overrides = {}) {
  const cards = await savedCards(get);
  return cardBody(cards[slot - 1], overrides);
}

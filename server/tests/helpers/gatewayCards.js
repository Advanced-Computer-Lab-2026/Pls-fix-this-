// Test helper: the Stripe test cards saved to a student. Slots match STARTER_CARDS in gateway.rules.js.
import assert from 'node:assert/strict';

export const SLOT = { visa: 1, endsThisMonth: 2, insufficientFunds: 3, expired: 4, declined: 5 };

// get(path) → a supertest response, e.g. (path) => http.get(path)
export async function savedCards(get) {
  const res = await get('/api/gateway/cards');
  assert.equal(res.status, 200, res.text);
  return res.body.cards;
}

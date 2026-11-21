import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findForbiddenKey } from '../src/kernel/payment-guard.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/connection.js';

test('payment guard flags payment-related keys at any depth', () => {
  assert.equal(findForbiddenKey({ paymentMethod: 'x' }), 'paymentMethod');
  assert.equal(findForbiddenKey({ card_number: '4111' }), 'card_number');
  assert.equal(findForbiddenKey({ registration: { checkout_token: 'x' } }), 'registration.checkout_token');
  assert.equal(findForbiddenKey({ items: [{ amount: 5 }] }), 'items[0].amount');
  assert.equal(findForbiddenKey({ wallet_id: 'w' }), 'wallet_id');
});

test('payment guard allows ordinary Phase 1 fields', () => {
  assert.equal(findForbiddenKey({
    displayName: 'A', email: 'a@example.test', registration: { regionCode: 'R', cityCode: 'C', landmark: 'Near the church' },
    consents: [{ purpose: 'notifications', decision: 'granted' }],
  }), null);
});

test('no Phase 1 endpoint path refers to payments or transactions', () => {
  const { routes } = createApp({ db: openDatabase(':memory:') });
  for (const r of routes) {
    assert.doesNotMatch(r.path, /pay|wallet|checkout|transaction|booking|ticket|invoice/i, r.path);
  }
});

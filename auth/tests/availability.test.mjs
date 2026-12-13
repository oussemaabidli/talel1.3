import assert from 'node:assert/strict';
import test from 'node:test';
import { getAuthActionAvailability } from '../src/availability.ts';

const configured = { smsConfigured: true, emailConfigured: true };

test('sign-in stays disabled while delivery capability is loading or unavailable', () => {
  assert.equal(getAuthActionAvailability('login', 'loading', null).available, false);
  assert.equal(getAuthActionAvailability('login', 'unavailable', null).available, false);
});

test('sign-in requires an available authentication service but not an SMS provider', () => {
  assert.equal(getAuthActionAvailability('login', 'ready', { ...configured, smsConfigured: false }).available, true);
  assert.equal(getAuthActionAvailability('login', 'ready', configured).available, true);
});

test('registration can create a pending account before email or SMS delivery is configured', () => {
  assert.equal(getAuthActionAvailability('registration', 'ready', { ...configured, emailConfigured: false, smsConfigured: false }).available, true);
  assert.equal(getAuthActionAvailability('registration', 'ready', { ...configured, smsConfigured: false }).available, true);
  assert.equal(getAuthActionAvailability('registration', 'ready', configured).available, true);
});

test('password recovery requires email delivery but not SMS delivery', () => {
  assert.equal(getAuthActionAvailability('password-recovery', 'ready', { smsConfigured: false, emailConfigured: true }).available, true);
  assert.equal(getAuthActionAvailability('password-recovery', 'ready', { smsConfigured: true, emailConfigured: false }).available, false);
});

test('an invalid capability response disables all delivery-dependent actions', () => {
  assert.equal(getAuthActionAvailability('registration', 'unavailable', configured).available, false);
  assert.equal(getAuthActionAvailability('password-recovery', 'unavailable', configured).available, false);
});

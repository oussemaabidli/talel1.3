import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingVerificationMessage } from '../src/verification-flow.ts';

test('email activates the account while phone verification remains optional', () => {
  assert.equal(pendingVerificationMessage(true, true), 'Check your email to activate your account. Phone verification is optional and can be skipped.');
  assert.equal(pendingVerificationMessage(false, true), 'Check your email to activate your account. You can sign in without verifying your phone.');
  assert.equal(pendingVerificationMessage(false, false), 'Your account is active. Sign in now; phone verification can be completed later.');
});

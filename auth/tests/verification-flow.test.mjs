import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingVerificationMessage } from '../src/verification-flow.ts';

test('email is the only activation step for a client or seller account', () => {
  assert.equal(pendingVerificationMessage(true), 'Consultez votre boîte e-mail et saisissez le code de vérification pour activer votre compte.');
  assert.equal(pendingVerificationMessage(false), 'Votre compte attend une activation par e-mail. L’envoi d’e-mails n’est pas encore configuré. Réessayez une fois le service disponible.');
});

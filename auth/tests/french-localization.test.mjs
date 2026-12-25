import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogValue, frenchCatalogText, frenchLabel } from '../../shared/frenchLabels.ts';
import { frenchApiMessage, frenchNotificationText } from '../../shared/frenchMessages.ts';

test('French labels preserve API values and round-trip known catalog entries', () => {
  assert.equal(frenchLabel('PENDING_REVIEW'), 'En attente d’examen');
  assert.equal(frenchLabel('USED'), 'Occasion');
  assert.equal(frenchLabel('custom value'), 'custom value');
  assert.equal(frenchCatalogText('Brake System'), 'Système de freinage');
  assert.equal(catalogValue('Système de freinage'), 'Brake System');
  assert.equal(catalogValue('Catégorie personnalisée'), 'Catégorie personnalisée');
});

test('system messages and historical notifications are localized without altering custom text', () => {
  assert.equal(frenchApiMessage('Your session is no longer valid.'), 'Votre session n’est plus valide.');
  assert.equal(frenchApiMessage('Unknown server error'), 'Une erreur est survenue. Réessayez.');
  assert.equal(frenchNotificationText('A seller made an offer for Bosch 123.'), 'Un vendeur a proposé une offre pour Bosch 123.');
  assert.equal(frenchNotificationText('New Peugeot request'), 'Nouvelle demande pour Peugeot');
  assert.equal(frenchNotificationText('Message personnalisé'), 'Message personnalisé');
});

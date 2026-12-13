import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceForRoles } from '../src/workspace-routing.mjs';

test('routes each permanent role to its own workspace', () => {
  assert.equal(workspaceForRoles(['CLIENT']), '/client/');
  assert.equal(workspaceForRoles(['SELLER']), '/seller/');
  assert.equal(workspaceForRoles(['HOST']), '/admin/');
});

test('rejects missing, multiple, and unknown roles instead of guessing a workspace', () => {
  assert.equal(workspaceForRoles(undefined), null);
  assert.equal(workspaceForRoles([]), null);
  assert.equal(workspaceForRoles(['CLIENT', 'SELLER']), null);
  assert.equal(workspaceForRoles(['UNKNOWN']), null);
});

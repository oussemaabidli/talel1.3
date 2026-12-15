import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequestPhotoLifecycle } from '../src/utils/requestPhotoLifecycle.ts';

test('abandoning the wizard deletes only tracked unattached photos', async () => {
  const deleted = [];
  const lifecycle = createRequestPhotoLifecycle(async (id) => deleted.push(id));
  lifecycle.activate();
  lifecycle.track('keep-attached');
  lifecycle.track('remove-manually');
  lifecycle.track('remove-on-abandon');
  lifecycle.remove('remove-manually');
  lifecycle.markAttached(['keep-attached']);

  await lifecycle.cleanup();

  assert.deepEqual(deleted, ['remove-on-abandon']);
});

test('late upload results after unmount are deleted and cleanup tolerates API failures', async () => {
  const deleted = [];
  const lifecycle = createRequestPhotoLifecycle(async (id) => {
    deleted.push(id);
    if (id === 'late-failure') throw new Error('network unavailable');
  });
  lifecycle.activate();
  await lifecycle.cleanup();

  assert.equal(lifecycle.track('late-result'), false);
  assert.equal(lifecycle.track('late-failure'), false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(deleted.sort(), ['late-failure', 'late-result']);
});

test('an in-flight request submission defers abandoned-image cleanup until its outcome is known', async () => {
  const deleted = [];
  const lifecycle = createRequestPhotoLifecycle(async (id) => deleted.push(id));
  lifecycle.activate();
  lifecycle.track('attached-on-submit');
  lifecycle.beginSubmission();
  await lifecycle.cleanup();
  assert.deepEqual(deleted, []);
  lifecycle.markAttached(['attached-on-submit']);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(deleted, []);

  lifecycle.activate();
  lifecycle.track('failed-submit');
  lifecycle.beginSubmission();
  await lifecycle.cleanup();
  lifecycle.submissionFailed();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(deleted, ['failed-submit']);
});

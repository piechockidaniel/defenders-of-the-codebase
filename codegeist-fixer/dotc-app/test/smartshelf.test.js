import assert from 'node:assert/strict';
import test from 'node:test';
import { onSmartShelfUpdate } from '../src/index.js';

const cloudId = '013253bc-e7f1-4cd3-af95-cea10aebc9a8';
const context = { installContext: 'ari:cloud:jira::site/' + cloudId };
const event = {
  eventType: 'avi:jira:updated:issue',
  atlassianId: 'demo-reporter',
  issue: { key: 'SECOPS-166', id: '66401' },
  changelog: { id: '101', items: [{ field: 'labels', fromString: 'demo', toString: 'demo defenders-run' }] },
};

test('only a new run label on the authorized demo ticket starts a job', async () => {
  for (const change of [
    { issue: { key: 'SECOPS-167', id: '66402' } },
    { atlassianId: '' }, { selfGenerated: true },
    { changelog: { items: [{ field: 'labels', from: 'defenders-run', to: 'defenders-run x' }] } },
    { changelog: { items: [{ field: 'description', toString: 'defenders-run' }] } },
  ]) assert.equal(await onSmartShelfUpdate({ ...event, ...change }, context), undefined);
  assert.equal(await onSmartShelfUpdate(event, { cloudId: 'different-site' }), undefined);
});

test('Forge pins the source and passes only the Jira actor, with stable retry identity', async (t) => {
  const calls = [];
  const previous = [process.env.N8N_WEBHOOK_URL, process.env.N8N_WEBHOOK_SECRET];
  process.env.N8N_WEBHOOK_URL = 'https://test.invalid/start';
  process.env.N8N_WEBHOOK_SECRET = 'test-secret';
  t.after(() => {
    for (const [i, key] of ['N8N_WEBHOOK_URL', 'N8N_WEBHOOK_SECRET'].entries()) {
      if (previous[i] === undefined) delete process.env[key];
      else process.env[key] = previous[i];
    }
  });
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json({ jobId: body.requestId, status: 'queued' }, { status: 202 });
  });
  await onSmartShelfUpdate(event, context);
  await onSmartShelfUpdate({ ...event, repository: 'wrong', accountId: 'wrong' }, context);
  await onSmartShelfUpdate({ ...event, changelog: { ...event.changelog, id: '102' } }, context);
  assert.equal(calls[0].cloudId, cloudId);
  assert.equal(calls[0].accountId, event.atlassianId);
  assert.equal(calls[0].repository, 'https://bitbucket.org/one-atlas-ovkw/smart-shelf-project.git');
  assert.equal(calls[0].commitSha, '3035438e1449ae340047dec1526fd4276b5dbdbe');
  assert.equal(calls[0].requestId, calls[1].requestId);
  assert.notEqual(calls[0].requestId, calls[2].requestId);
});

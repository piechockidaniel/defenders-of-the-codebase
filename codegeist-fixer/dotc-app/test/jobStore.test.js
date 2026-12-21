import assert from 'node:assert/strict';
import test from 'node:test';
import { startResolveJob } from '../src/index.js';
import { saveJob, setJobStoreForTests } from '../src/jobStore.js';

test('an accepted job is saved per issue for the panel, and storage failures are swallowed', async (t) => {
  const saved = new Map();
  setJobStoreForTests({ get: async (k) => saved.get(k), set: async (k, v) => { saved.set(k, v); } });
  process.env.N8N_WEBHOOK_URL = 'https://test.invalid/start';
  process.env.N8N_WEBHOOK_SECRET = 'test-secret';
  t.after(() => { delete process.env.N8N_WEBHOOK_URL; delete process.env.N8N_WEBHOOK_SECRET; });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ jobId: 'job-1', status: 'queued' }, { status: 202 }));

  const message = await startResolveJob({
    issueKey: 'sec-9', repository: 'https://example.test/r.git', commitSha: 'abcdef1', finding: 'unsafe query construction',
  }, { cloudId: 'c', accountId: 'a' });
  assert.match(message, /job job-1 accepted with status queued/);
  const job = saved.get('job:SEC-9');
  assert.equal(job.jobId, 'job-1');
  assert.equal(job.status, 'queued');
  assert.equal(job.commitSha, 'abcdef1');

  setJobStoreForTests({ set: async () => { throw new Error('kvs down'); } });
  assert.equal(await saveJob('SEC-9', {}), false);
});

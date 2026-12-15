import assert from 'node:assert/strict';
import test from 'node:test';

import {
  approveResolveJob,
  getResolveJob,
  messageLogger,
  startResolveJob,
} from '../src/index.js';

const validPayload = {
  issueKey: 'SEC-1',
  repository: 'https://example.test/org/repo.git',
  commitSha: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  finding: 'unsafe query construction',
  severity: 'high',
  filePath: 'src/query.js',
  line: '4',
  context: {
    // This value must never override the trusted Forge invocation context.
    cloudId: 'attacker-cloud',
  },
};

const forgeContext = {
  cloudId: 'cloud-1',
  principal: { accountId: 'account-1' },
};

test('Forge action contract uses trusted context and validates orchestration responses', async () => {
  const previousFetch = globalThis.fetch;
  const previousVariables = {
    webhook: process.env.N8N_WEBHOOK_URL,
    status: process.env.N8N_STATUS_URL,
    approval: process.env.N8N_APPROVAL_URL,
    secret: process.env.N8N_WEBHOOK_SECRET,
  };
  const calls = [];

  process.env.N8N_WEBHOOK_URL = 'https://n8n.example.test/resolve';
  process.env.N8N_STATUS_URL = 'https://n8n.example.test/status';
  process.env.N8N_APPROVAL_URL = 'https://n8n.example.test/approve';
  process.env.N8N_WEBHOOK_SECRET = 'test-only-secret';
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });

    if (url.endsWith('/resolve')) {
      return new Response(JSON.stringify({
        jobId: 'job-1',
        requestId: body.requestId,
        status: 'queued',
      }), { status: 202 });
    }
    if (url.endsWith('/status')) {
      return new Response(JSON.stringify({
        jobId: body.jobId,
        status: 'awaiting_approval',
        resultSummary: 'verified patch ready',
        patchSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        patchBytes: 128,
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      jobId: body.jobId,
      status: body.decision === 'approve' ? 'approved' : 'rejected',
    }), { status: 202 });
  };

  try {
    const accepted = await startResolveJob(validPayload, forgeContext);
    const status = await getResolveJob({ jobId: 'job-1' }, forgeContext);
    const approval = await approveResolveJob({ jobId: 'job-1', decision: 'approve' }, forgeContext);

    assert.match(accepted, /job job-/);
    assert.match(status, /awaiting_approval/);
    assert.match(status, /Patch SHA-256/);
    assert.match(approval, /approved/);
    assert.equal(calls.length, 3);
    assert.ok(calls.every(({ body }) => (
      body.cloudId === 'cloud-1' && body.accountId === 'account-1'
    )));
    await assert.rejects(
      () => startResolveJob(validPayload, {}),
      /cloudId is required/,
    );
  } finally {
    globalThis.fetch = previousFetch;
    for (const [name, value] of Object.entries({
      N8N_WEBHOOK_URL: previousVariables.webhook,
      N8N_STATUS_URL: previousVariables.status,
      N8N_APPROVAL_URL: previousVariables.approval,
      N8N_WEBHOOK_SECRET: previousVariables.secret,
    })) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
});

test('logger bounds and validates its message', () => {
  const previousLog = console.log;
  let loggedMessage = '';
  console.log = (message) => {
    loggedMessage = message;
  };

  try {
    messageLogger({ message: 'bounded test message' });
    assert.match(loggedMessage, /bounded test message/);
    assert.throws(() => messageLogger({ message: '' }), /message is required/);
  } finally {
    console.log = previousLog;
  }
});

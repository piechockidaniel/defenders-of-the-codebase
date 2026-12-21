import { createHash } from 'node:crypto';
import { assertLicensed } from './license.js';
import { saveJob } from './jobStore.js';

export function messageLogger(payload){
  const message = requiredString(payload?.message, 'message', 500);
  console.log(`Logging message: ${message}`);
}

/**
 * Validate and submit a Defenders of The Codebase job without moving source code through
 * the Forge action itself. The job contains a repository reference and an
 * immutable commit SHA; the n8n workflow is responsible for retrieving the
 * code and starting the isolated Daytona sandbox.
 *
 * Runtime configuration is deliberately read from Forge encrypted variables:
 * - N8N_WEBHOOK_URL: the HTTPS endpoint for the n8n production webhook.
 * - N8N_WEBHOOK_SECRET: a bearer token accepted by that webhook.
 * - N8N_STATUS_URL: the HTTPS endpoint for tenant-scoped job status.
 * - N8N_APPROVAL_URL: the HTTPS endpoint for explicit human approval.
 *
 * Daytona credentials never belong in Forge. They stay in the n8n runtime.
 */
export async function startResolveJob(payload, context = {}) {
  const { jobId, status, input } = await submitJob(payload, context);
  return `Defenders of The Codebase job ${jobId} accepted with status ${status}. The repository will be processed at ${input.commitSha ? `commit ${input.commitSha}` : `the head of ${input.branch}`}.`;
}

// When true, n8n resolves the branch head itself, so Forge may send a job
// without a commit. Until n8n supports that, Forge resolves the head first.
export function orchestratorResolvesHead() {
  return process.env.N8N_RESOLVES_HEAD === 'true';
}

export async function submitJob(payload, context = {}) {
  assertLicensed(context);
  const input = normalizeResolveInput(payload, context);
  const webhookUrl = requireRuntimeVariable('N8N_WEBHOOK_URL');
  const webhookSecret = requireRuntimeVariable('N8N_WEBHOOK_SECRET');

  const { response, responseBody } = await postOrchestrator(
    webhookUrl,
    webhookSecret,
    input.requestId,
    input,
  );

  if (response.status !== 202) {
    throw new Error(`Defenders of The Codebase orchestrator rejected the job (${response.status}).`);
  }

  const jobId = isRecord(responseBody) ? optionalString(responseBody.jobId, 128) : '';
  const status = isRecord(responseBody) ? optionalString(responseBody.status, 64) : '';
  const acceptedStatuses = new Set(['queued', 'accepted', 'awaiting_provider_config']);

  if (!jobId || !acceptedStatuses.has(status)) {
    throw new Error('Defenders of The Codebase orchestrator returned an invalid job response.');
  }

  await saveJob(input.issueKey, {
    jobId,
    status,
    commitSha: input.commitSha,
    repository: input.repository,
    branch: input.branch,
    startedAt: new Date().toISOString(),
  });

  return { jobId, status, input };
}

/**
 * Retrieve a bounded status/evidence summary for a job that belongs to the
 * current Forge tenant and user. The n8n status workflow performs the second
 * tenant check against its durable job record; this action also sends the
 * trusted context so a model cannot choose another tenant's job by changing
 * ordinary action input.
 */
export async function getResolveJob(payload, context = {}) {
  return (await lookupJob(payload, context)).text;
}

export async function lookupJob(payload, context = {}) {
  assertLicensed(context);
  const { request, cloudId, accountId } = getTrustedContext(payload, context);
  const jobId = requiredString(request.jobId, 'jobId', 128);
  const statusUrl = requireRuntimeVariable('N8N_STATUS_URL');
  const webhookSecret = requireRuntimeVariable('N8N_WEBHOOK_SECRET');

  const { response, responseBody } = await postOrchestrator(
    statusUrl,
    webhookSecret,
    jobId,
    { jobId, cloudId, accountId },
  );

  if (response.status !== 200) {
    throw new Error(`Defenders of The Codebase status lookup failed (${response.status}).`);
  }

  const returnedJobId = isRecord(responseBody) ? optionalString(responseBody.jobId, 128) : '';
  const status = isRecord(responseBody) ? optionalString(responseBody.status, 64) : '';
  const allowedStatuses = new Set([
    'queued',
    'accepted',
    'awaiting_provider_config',
    'running',
    'awaiting_approval',
    'approved',
    'rejected',
    'failed',
    'not_found',
  ]);

  if (!returnedJobId || returnedJobId !== jobId || !allowedStatuses.has(status)) {
    throw new Error('Defenders of The Codebase returned an invalid status response.');
  }

  // The workflow also stores detailed diagnostic output. Keep that in n8n
  // and give the agent only the bounded summary, never source file bodies.
  const summary = typeof responseBody.resultSummary === 'string'
    ? responseBody.resultSummary.split('; stdout=')[0].slice(0, 500) : '';
  const evidenceUrl = isRecord(responseBody) ? optionalString(responseBody.evidenceUrl, 512) : '';
  const patchSha256 = isRecord(responseBody) ? optionalString(responseBody.patchSha256, 64) : '';
  const patchBytes = optionalString(String(responseBody.patchBytes ?? ''), 32);
  if (patchSha256 && !/^[0-9a-f]{64}$/i.test(patchSha256)) {
    throw new Error('Defenders of The Codebase returned an invalid patch checksum.');
  }
  if (patchBytes && !/^\d+$/.test(patchBytes)) {
    throw new Error('Defenders of The Codebase returned an invalid patch size.');
  }
  const details = [
    status === 'failed' && typeof responseBody.errorMessage === 'string'
      && responseBody.errorMessage.slice(0, 200),
    /^[a-f0-9]{40}$/i.test(responseBody.bitbucketCommitHash || '')
      && 'Bitbucket commit ' + responseBody.bitbucketCommitHash,
    summary && `Summary: ${summary}`,
    evidenceUrl && `Evidence: ${evidenceUrl}`,
    patchSha256 && `Patch SHA-256: ${patchSha256}`,
    patchBytes && `Patch bytes: ${patchBytes}`,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    jobId: returnedJobId,
    status,
    evidence: parseEvidence(responseBody, { evidenceUrl, patchSha256, patchBytes }),
    text: `Defenders of The Codebase job ${returnedJobId} is ${status}.${details ? ` ${details}` : ''}`,
  };
}

/**
 * Record only an explicit approve/reject decision. Approval changes the
 * durable workflow state; it never merges, deploys, or grants repository
 * access automatically.
 */
export async function approveResolveJob(payload, context = {}) {
  assertLicensed(context);
  const { request, cloudId, accountId } = getTrustedContext(payload, context);
  const jobId = requiredString(request.jobId, 'jobId', 128);
  const decision = requiredString(request.decision, 'decision', 16).toLowerCase();
  if (decision !== 'approve' && decision !== 'reject') {
    throw new Error('decision must be approve or reject.');
  }

  const approvalUrl = requireRuntimeVariable('N8N_APPROVAL_URL');
  const webhookSecret = requireRuntimeVariable('N8N_WEBHOOK_SECRET');
  const { response, responseBody } = await postOrchestrator(
    approvalUrl,
    webhookSecret,
    jobId,
    { jobId, cloudId, accountId, decision },
  );

  if (response.status !== 202) {
    throw new Error(`Defenders of The Codebase approval was not accepted (${response.status}).`);
  }

  const returnedJobId = isRecord(responseBody) ? optionalString(responseBody.jobId, 128) : '';
  const status = isRecord(responseBody) ? optionalString(responseBody.status, 64) : '';
  const expectedStatus = decision === 'approve' ? 'approved' : 'rejected';
  if (!returnedJobId || returnedJobId !== jobId || status !== expectedStatus) {
    throw new Error('Defenders of The Codebase returned an invalid approval response.');
  }

  return `Defenders of The Codebase job ${returnedJobId} was ${status}. No merge or deployment was performed.`;
}

function normalizeResolveInput(payload = {}, context = {}) {
  const { request, jiraContext, cloudId, accountId } = getTrustedContext(payload, context);

  const requestedIssueKey = requiredString(request.issueKey, 'issueKey', 64);
  const contextIssueKey = optionalString(jiraContext.issueKey, 64);
  if (contextIssueKey && contextIssueKey.toUpperCase() !== requestedIssueKey.toUpperCase()) {
    throw new Error('The Jira issue does not match the trusted Forge issue context.');
  }

  const input = {
    issueKey: contextIssueKey || requestedIssueKey,
    repository: requiredString(request.repository, 'repository', 512),
    commitSha: orchestratorResolvesHead()
      ? optionalString(request.commitSha, 64)
      : requiredString(request.commitSha, 'commitSha', 64),
    branch: optionalString(request.branch, 255),
    finding: requiredString(request.finding, 'finding', 2000),
    severity: optionalString(request.severity, 32) || 'unknown',
    filePath: optionalString(request.filePath, 512),
    line: optionalString(request.line, 32),
    cloudId,
    accountId,
    issueContext: {
      issueKey: contextIssueKey || requestedIssueKey,
      issueId: optionalString(jiraContext.issueId, 128),
      projectKey: optionalString(jiraContext.projectKey, 128),
      projectId: optionalString(jiraContext.projectId, 128),
      siteUrl: optionalString(jiraContext.url, 512),
    },
    source: context.jiraChange ? 'forge-jira-event' : 'forge-rovo-agent',
    ...(context.jiraChange && { jiraChange: context.jiraChange }),
    ...(typeof context.rerun === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(context.rerun) && { rerun: context.rerun }),
  };

  if (input.branch && (!/^[A-Za-z0-9._/-]{1,255}$/.test(input.branch) || input.branch.includes('..'))) {
    throw new Error('branch is not a valid branch name.');
  }
  if (!input.branch) delete input.branch;
  if (!input.commitSha && !input.branch) {
    throw new Error('commitSha or branch is required.');
  }
  if (input.commitSha && !/^[0-9a-f]{7,64}$/i.test(input.commitSha)) {
    throw new Error('commitSha must be a hexadecimal commit identifier.');
  }

  input.idempotencyKey = buildIdempotencyKey(input);
  input.requestId = `defenders-${input.idempotencyKey.slice(0, 32)}`;

  return input;
}

/**
 * Resolve the tenant and user from Forge's invocation context. The request's
 * issue context is retained for validation and audit metadata, but both tenant
 * and account identity come only from the Forge context supplied to the action.
 */
function getTrustedContext(payload = {}, context = {}) {
  const request = isRecord(payload) ? payload : {};
  const forgeContext = isRecord(context) ? context : {};
  const actionContext = isRecord(request.context) ? request.context : {};
  const jiraContext = isRecord(actionContext.jira) ? actionContext.jira : {};
  const installationContexts = Array.isArray(forgeContext.installation?.contexts)
    ? forgeContext.installation.contexts
    : [];
  const cloudId = requiredString(firstString(
    forgeContext.cloudId,
    installationContexts.find((entry) => entry?.cloudId)?.cloudId,
  ), 'cloudId', 256);
  const accountId = requiredString(firstString(
    forgeContext.principal?.accountId,
    forgeContext.accountId,
  ), 'accountId', 256);

  return { request, actionContext, jiraContext, cloudId, accountId };
}

function requiredString(value, name, maxLength) {
  const normalized = optionalString(value, maxLength);
  if (!normalized) {
    throw new Error(`${name} is required.`);
  }
  return normalized;
}

function optionalString(value, maxLength) {
  if (typeof value !== 'string') {
    return '';
  }

  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`Input exceeds the ${maxLength}-character limit.`);
  }
  return normalized;
}

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() || '';
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Send a small JSON request to n8n and parse only JSON responses. Error bodies
 * are intentionally not returned to the Forge user because they may contain
 * provider details or untrusted source-controlled text.
 */
async function postOrchestrator(url, secret, requestId, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${secret}`,
      'x-defenders-codebase-request-id': requestId,
    },
    body: JSON.stringify(body),
  });

  const responseText = await response.text();
  let responseBody = {};
  try {
    responseBody = responseText ? JSON.parse(responseText) : {};
  } catch {
    responseBody = {};
  }

  return { response, responseBody };
}

function buildIdempotencyKey(input) {
  const stableParts = [
    input.cloudId,
    input.accountId,
    input.issueKey,
    input.repository,
    input.commitSha,
    input.finding,
    input.severity,
    input.filePath,
    input.line,
  ];

  if (input.branch) stableParts.push(`branch:${input.branch}`);
  if (input.jiraChange) stableParts.push(input.jiraChange);
  // An explicit "Run again" gets its own key, so it never reuses an old job record.
  if (input.rerun) stableParts.push(`rerun:${input.rerun}`);
  return createHash('sha256').update(stableParts.join('\u001f')).digest('hex');
}

function requireRuntimeVariable(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name} is not configured for this Forge environment.`);
  }

  const normalized = value.trim();
  if (name.endsWith('_URL')) {
    let parsedUrl;
    try {
      parsedUrl = new URL(normalized);
    } catch {
      throw new Error(`${name} must be a valid HTTPS URL.`);
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new Error(`${name} must use HTTPS.`);
    }
  }

  return normalized;
}

/**
 * Turn the orchestrator's status record into labelled, bounded evidence for
 * the issue panel. Only known fields are read; nothing else is passed on.
 */
export function parseEvidence(body = {}, known = {}) {
  const raw = typeof body.resultSummary === 'string' ? body.resultSummary.split('; stdout=')[0] : '';
  const fields = {};
  for (const part of raw.split('; ')) {
    const at = part.indexOf('=');
    if (at > 0) fields[part.slice(0, at)] = part.slice(at + 1);
  }
  const stat = String(fields.patchStat || '');
  const statMatch = stat.match(/(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/);
  const files = [...stat.matchAll(/(?:^|\s)([A-Za-z0-9._\/-]+) \|\s+\d+/g)].map((m) => m[1]).slice(0, 10);
  const commit = /^[a-f0-9]{40}$/i.test(body.bitbucketCommitHash || '') ? body.bitbucketCommitHash : '';
  const yesNo = (value) => (value === 'true' ? true : value === 'false' ? false : null);
  const evidenceUrl = /^https:\/\//.test(known.evidenceUrl || '') ? known.evidenceUrl : '';
  return {
    fixer: fields.fixer === 'claude' ? 'Claude AI' : fields.fixer === 'script' ? 'Repository script (.defenders/fix.sh)' : '',
    bugReproduced: fields.baselineTest === 'failed' ? true : fields.baselineTest === 'passed' ? false : null,
    testsAfterFix: yesNo(fields.verificationOk),
    files,
    insertions: statMatch ? Number(statMatch[2] || 0) : null,
    deletions: statMatch ? Number(statMatch[3] || 0) : null,
    patchSha256: known.patchSha256 || '',
    patchBytes: known.patchBytes || '',
    commit,
    branch: typeof body.bitbucketSourceBranch === 'string' ? body.bitbucketSourceBranch.slice(0, 255) : '',
    pullRequestUrl: /^https:\/\/bitbucket\.org\//.test(body.pullRequestUrl || '') ? body.pullRequestUrl : '',
    evidenceUrl,
    error: typeof body.errorMessage === 'string' ? body.errorMessage.slice(0, 300) : '',
    raw: raw.split('; ').filter((part) => !/^loom/i.test(part) && part).join('; ').slice(0, 1500),
  };
}

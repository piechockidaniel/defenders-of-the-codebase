import { createHash } from 'node:crypto';
import { saveJob } from './jobStore.js';
import { findRule } from './rules.js';

// A label added to a Jira issue can start a job only when a Jira admin has
// configured a rule for that issue's project. The rule alone chooses the
// repository and commit; issue text is passed only as the finding (plain
// data) and can never choose a repository, revision, command or destination.
// The event never grants approval.
export async function onIssueLabelAdded(event, context = {}) {
  const cloudId = context.cloudId || context.installation?.contexts?.[0]?.cloudId
    || context.installContext?.split('/').pop();
  const issue = event?.issue;
  if (!cloudId || event?.eventType !== 'avi:jira:updated:issue'
    || event.selfGenerated || !issue?.key || !event.atlassianId) return;

  const projectKey = issue.fields?.project?.key || String(issue.key).split('-')[0];
  const rule = await findRule(projectKey);
  if (!rule) return;

  const containsLabel = (labels) => String(labels ?? '').split(/[\s,]+/).includes(rule.triggerLabel);
  const added = event.changelog?.items?.some((change) =>
    (change.fieldId === 'labels' || change.field === 'labels')
    && !containsLabel(change.from ?? change.fromString)
    && containsLabel(change.to ?? change.toString));
  if (!added) return;

  const summary = typeof issue.fields?.summary === 'string' ? issue.fields.summary.slice(0, 500) : '';
  const result = await startResolveJob({
    issueKey: issue.key,
    repository: rule.repository,
    commitSha: rule.commitSha,
    finding: rule.defaultFinding || summary || `Jira issue ${issue.key}`,
    context: { jira: { issueKey: issue.key, issueId: String(issue.id ?? ''), projectKey } },
  }, { cloudId, accountId: event.atlassianId, jiraChange: String(event.changelog.id || event.timestamp) });
  console.log(issue.key, result);
  return result;
}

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
    startedAt: new Date().toISOString(),
  });

  return `Defenders of The Codebase job ${jobId} accepted with status ${status}. The repository will be processed at commit ${input.commitSha}.`;
}

/**
 * Retrieve a bounded status/evidence summary for a job that belongs to the
 * current Forge tenant and user. The n8n status workflow performs the second
 * tenant check against its durable job record; this action also sends the
 * trusted context so a model cannot choose another tenant's job by changing
 * ordinary action input.
 */
export async function getResolveJob(payload, context = {}) {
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

  return `Defenders of The Codebase job ${returnedJobId} is ${status}.${details ? ` ${details}` : ''}`;
}

/**
 * Record only an explicit approve/reject decision. Approval changes the
 * durable workflow state; it never merges, deploys, or grants repository
 * access automatically.
 */
export async function approveResolveJob(payload, context = {}) {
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
    commitSha: requiredString(request.commitSha, 'commitSha', 64),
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
  };

  if (!/^[0-9a-f]{7,64}$/i.test(input.commitSha)) {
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

  if (input.jiraChange) stableParts.push(input.jiraChange);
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

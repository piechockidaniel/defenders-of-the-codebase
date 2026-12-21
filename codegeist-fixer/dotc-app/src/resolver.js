import ResolverModule from '@forge/resolver';
import { approveResolveJob } from './index.js';
import { loadJob, saveJob } from './jobStore.js';
import { findRule } from './rules.js';
import { loadTriage, readIssue, refreshJob, startFromRule } from './flow.js';

// Works both under the Forge bundler and in plain Node ESM.
const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

// Tenant and user come from the Forge invocation context, never from the UI.
function issueFrom(context) {
  const issue = context?.extension?.issue ?? {};
  const key = typeof issue.key === 'string' ? issue.key : '';
  if (!key) throw new Error('Open this panel on a Jira issue.');
  return { key, projectKey: context?.extension?.project?.key || key.split('-')[0] };
}

async function run(fn) {
  try {
    return await fn();
  } catch (error) {
    return { error: error?.message || 'Something went wrong.' };
  }
}

export async function getJob({ context }) {
  return run(async () => {
    const issue = issueFrom(context);
    const [rule, triage] = await Promise.all([
      findRule(issue.projectKey).catch(() => null),
      loadTriage(issue.key),
    ]);
    const { job, statusText } = await refreshJob(issue.key, context);
    return {
      issueKey: issue.key,
      repository: rule ? `${rule.repository}@${rule.branch}` : null,
      triage,
      job,
      statusText,
    };
  });
}

export async function fixNow({ payload, context }) {
  return run(async () => {
    const { key } = issueFrom(context);
    const existing = await loadJob(key);
    if (existing?.jobId && payload?.confirm !== true) {
      return { needsConfirm: true, message: `Job ${existing.jobId} already exists for ${key}. Run again?` };
    }
    const issue = await readIssue(key, true);
    const result = await startFromRule({
      issue,
      finding: issue.summary || `Jira issue ${key}`,
      context,
      source: 'started from the issue panel',
    });
    return { message: result.message };
  });
}

export async function decide({ payload, context }) {
  return run(async () => {
    const { key } = issueFrom(context);
    const job = await loadJob(key);
    if (!job?.jobId) throw new Error('No job is stored for this issue.');
    const decision = payload?.decision === 'approve' ? 'approve' : 'reject';
    const message = await approveResolveJob({ jobId: job.jobId, decision }, context);
    await saveJob(key, { ...job, decidedAt: new Date().toISOString() });
    return { message };
  });
}

resolver.define('getJob', getJob);
resolver.define('fixNow', fixNow);
resolver.define('decide', decide);

export const handler = resolver.getDefinitions();

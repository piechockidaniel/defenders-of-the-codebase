import ResolverModule from '@forge/resolver';
import { approveResolveJob, getResolveJob, startResolveJob } from './index.js';
import { loadJob, saveJob } from './jobStore.js';

// Works both under the Forge bundler and in plain Node ESM.
const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

// Tenant and user come from the Forge invocation context, never from the UI.
function issueFrom(context) {
  const issue = context?.extension?.issue ?? {};
  const key = typeof issue.key === 'string' ? issue.key : '';
  if (!key) throw new Error('Open this panel on a Jira issue.');
  return {
    key,
    id: issue.id == null ? '' : String(issue.id),
    projectKey: context?.extension?.project?.key ?? '',
  };
}

async function run(fn) {
  try {
    return await fn();
  } catch (error) {
    return { error: error?.message || 'Something went wrong.' };
  }
}

resolver.define('getJob', ({ context }) => run(async () => {
  const issue = issueFrom(context);
  const job = await loadJob(issue.key);
  if (!job?.jobId) return { issueKey: issue.key, job: null };
  const statusText = await getResolveJob({ jobId: job.jobId }, context);
  return { issueKey: issue.key, job, statusText };
}));

resolver.define('startJob', ({ payload, context }) => run(async () => {
  const issue = issueFrom(context);
  const message = await startResolveJob({
    issueKey: issue.key,
    repository: payload?.repository,
    commitSha: payload?.commitSha,
    finding: payload?.finding,
    context: { jira: { issueKey: issue.key, issueId: issue.id, projectKey: issue.projectKey } },
  }, context);
  return { message };
}));

resolver.define('decide', ({ payload, context }) => run(async () => {
  const issue = issueFrom(context);
  const job = await loadJob(issue.key);
  if (!job?.jobId) throw new Error('No job is stored for this issue.');
  const decision = payload?.decision === 'approve' ? 'approve' : 'reject';
  const message = await approveResolveJob({ jobId: job.jobId, decision }, context);
  await saveJob(issue.key, { ...job, status: decision === 'approve' ? 'approved' : 'rejected' });
  return { message };
}));

export const handler = resolver.getDefinitions();

import { kvGet, kvSet } from './jobStore.js';

// Per-project rules set by a Jira admin. A rule is the only thing that can
// choose a repository or commit for a label-triggered job: issue text never can.
export const RULES_KEY = 'config:rules';
const MAX_RULES = 50;

export function validateRule(input) {
  const rule = isRecord(input) ? input : {};
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const errors = [];

  const projectKey = text(rule.projectKey).toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey)) errors.push('Project key must be a Jira project key such as SECOPS.');

  const triggerLabel = text(rule.triggerLabel) || 'defenders-run';
  if (!/^[^\s,]{1,255}$/.test(triggerLabel)) errors.push('Trigger label must be one Jira label with no spaces or commas.');

  const repository = text(rule.repository);
  let repoOk = false;
  try { repoOk = repository.length <= 512 && new URL(repository).protocol === 'https:'; } catch { repoOk = false; }
  if (!repoOk) errors.push('Repository must be an HTTPS URL of at most 512 characters.');

  const commitSha = text(rule.commitSha).toLowerCase();
  if (!/^[0-9a-f]{7,64}$/.test(commitSha)) errors.push('Commit SHA must be 7 to 64 hexadecimal characters.');

  const destinationBranch = text(rule.destinationBranch) || 'main';
  if (!/^[A-Za-z0-9._/-]{1,255}$/.test(destinationBranch) || destinationBranch.includes('..')) {
    errors.push('Destination branch is not a valid branch name.');
  }

  const defaultFinding = text(rule.defaultFinding);
  if (defaultFinding.length > 2000) errors.push('Default finding must be at most 2000 characters.');

  if (errors.length) {
    const error = new Error(errors.join(' '));
    error.validation = errors;
    throw error;
  }
  return { projectKey, triggerLabel, repository, commitSha, destinationBranch, defaultFinding };
}

export async function loadRules() {
  const rules = await kvGet(RULES_KEY);
  return Array.isArray(rules) ? rules : [];
}

export async function findRule(projectKey) {
  const key = String(projectKey || '').toUpperCase();
  if (!key) return null;
  return (await loadRules()).find((rule) => rule.projectKey === key) || null;
}

export async function upsertRule(input) {
  const rule = validateRule(input);
  const rules = (await loadRules()).filter((existing) => existing.projectKey !== rule.projectKey);
  if (rules.length >= MAX_RULES) throw new Error(`At most ${MAX_RULES} project rules are supported.`);
  rules.push(rule);
  rules.sort((a, b) => a.projectKey.localeCompare(b.projectKey));
  await kvSet(RULES_KEY, rules);
  return rules;
}

export async function deleteRule(projectKey) {
  const key = String(projectKey || '').toUpperCase();
  const rules = (await loadRules()).filter((rule) => rule.projectKey !== key);
  await kvSet(RULES_KEY, rules);
  return rules;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

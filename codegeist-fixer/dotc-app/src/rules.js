import { kvGet, kvSet } from './jobStore.js';

// Per-project rules set by a Jira admin: which repository and branch belong
// to a project. Gates (issue type, created, transitioned) live in Jira
// Automation, which asks the Rovo agent to triage. Issue text and agent
// output can never choose a repository, branch, commit or command.
export const RULES_KEY = 'config:rules';
const MAX_RULES = 50;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

export function validateRule(input) {
  const rule = isRecord(input) ? input : {};
  const errors = [];

  const projectKey = text(rule.projectKey).toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey)) errors.push('Project key must be a Jira project key such as SECOPS.');

  const repository = text(rule.repository);
  let repoOk = false;
  try { repoOk = repository.length <= 512 && new URL(repository).protocol === 'https:'; } catch { repoOk = false; }
  if (!repoOk) errors.push('Repository must be an HTTPS URL of at most 512 characters.');

  const branch = text(rule.branch) || 'main';
  if (!/^[A-Za-z0-9._/-]{1,255}$/.test(branch) || branch.includes('..')) errors.push('Branch is not a valid branch name.');

  if (errors.length) {
    const error = new Error(errors.join(' '));
    error.validation = errors;
    throw error;
  }
  return { projectKey, repository, branch };
}

// Older rules had a trigger label, a pinned commit and a destination branch.
// Read them as project + repository + branch; the old commit is ignored.
export function normalizeStoredRule(rule) {
  if (!isRecord(rule)) return null;
  try {
    return validateRule({ ...rule, branch: rule.branch || rule.destinationBranch || 'main' });
  } catch {
    return null;
  }
}

export async function loadRules() {
  const rules = await kvGet(RULES_KEY);
  return Array.isArray(rules) ? rules.map(normalizeStoredRule).filter(Boolean) : [];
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

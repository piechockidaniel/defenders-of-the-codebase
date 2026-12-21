import ResolverModule from '@forge/resolver';
import { deleteRule, loadRules, upsertRule } from './rules.js';
import { licenseProblem } from './license.js';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

// Every read and write re-checks on the server that the caller is a Jira admin.
let adminCheck = async () => {
  const apiModule = await import('@forge/api');
  const api = apiModule.default ?? apiModule;
  const response = await api.asUser().requestJira(
    apiModule.route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) return false;
  const body = await response.json();
  return body?.permissions?.ADMINISTER?.havePermission === true;
};

export function setAdminCheckForTests(replacement) {
  adminCheck = replacement;
}

async function asAdmin(fn) {
  try {
    if (!(await adminCheck())) return { error: 'Only Jira administrators can change these settings.' };
    return await fn();
  } catch (error) {
    return { error: error?.message || 'Something went wrong.' };
  }
}

export const getRules = ({ context } = {}) => asAdmin(async () => ({
  rules: await loadRules(),
  licenseMessage: licenseProblem(context),
}));
export const saveRule = ({ payload }) => asAdmin(async () => ({ rules: await upsertRule(payload?.rule) }));
export const removeRule = ({ payload }) => asAdmin(async () => ({ rules: await deleteRule(payload?.projectKey) }));

resolver.define('getRules', getRules);
resolver.define('saveRule', saveRule);
resolver.define('removeRule', removeRule);

export const handler = resolver.getDefinitions();

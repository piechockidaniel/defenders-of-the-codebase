import assert from 'node:assert/strict';
import test from 'node:test';
import { setJobStoreForTests } from '../src/jobStore.js';
import { getRules, removeRule, saveRule, setAdminCheckForTests } from '../src/adminResolver.js';
import { validateRule } from '../src/rules.js';

const good = { projectKey: 'secops', repository: 'https://bitbucket.org/w/r.git', commitSha: 'ABCDEF1' };

test('rule validation normalizes and applies defaults', () => {
  assert.deepEqual(validateRule(good), {
    projectKey: 'SECOPS', repository: 'https://bitbucket.org/w/r.git', branch: 'main',
  });
});

test('rule validation rejects bad values', () => {
  for (const bad of [
    { ...good, projectKey: '' }, { ...good, projectKey: 'sec ops' },
    { ...good, repository: 'http://insecure.test/r.git' }, { ...good, repository: 'not a url' },
    { ...good, branch: '../main' }, { ...good, branch: 'has space' },
  ]) assert.throws(() => validateRule(bad));
});

test('only Jira admins can read or change rules', async () => {
  const data = new Map();
  setJobStoreForTests({ get: async (k) => data.get(k), set: async (k, v) => { data.set(k, v); } });

  setAdminCheckForTests(async () => false);
  assert.match((await saveRule({ payload: { rule: good } })).error, /administrators/);
  assert.match((await getRules()).error, /administrators/);
  assert.equal(data.size, 0);

  setAdminCheckForTests(async () => true);
  assert.equal((await saveRule({ payload: { rule: good } })).rules[0].projectKey, 'SECOPS');
  assert.equal((await saveRule({ payload: { rule: { ...good, branch: 'develop' } } })).rules.length, 1);
  assert.match((await saveRule({ payload: { rule: { ...good, repository: 'ftp://x' } } })).error, /HTTPS/);
  assert.equal((await getRules()).rules[0].branch, 'develop');
  assert.equal((await removeRule({ payload: { projectKey: 'secops' } })).rules.length, 0);
});

test('old rules with a pinned commit and trigger label are read as repo + branch', async () => {
  const data = new Map([['config:rules', [{ projectKey: 'SECOPS', triggerLabel: 'defenders-run', repository: 'https://bitbucket.org/w/r.git', commitSha: 'abcdef1', destinationBranch: 'release' }]]]);
  setJobStoreForTests({ get: async (k) => data.get(k), set: async (k, v) => { data.set(k, v); } });
  setAdminCheckForTests(async () => true);
  assert.deepEqual((await getRules()).rules, [{ projectKey: 'SECOPS', repository: 'https://bitbucket.org/w/r.git', branch: 'release' }]);
});

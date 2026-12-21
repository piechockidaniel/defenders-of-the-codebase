import assert from 'node:assert/strict';
import test from 'node:test';
import { setJobStoreForTests } from '../src/jobStore.js';
import { getRules, removeRule, saveRule, setAdminCheckForTests } from '../src/adminResolver.js';
import { validateRule } from '../src/rules.js';

const good = { projectKey: 'secops', repository: 'https://bitbucket.org/w/r.git', commitSha: 'ABCDEF1' };

test('rule validation normalizes and applies defaults', () => {
  assert.deepEqual(validateRule(good), {
    projectKey: 'SECOPS', triggerLabel: 'defenders-run', repository: 'https://bitbucket.org/w/r.git',
    commitSha: 'abcdef1', destinationBranch: 'main', defaultFinding: '',
  });
});

test('rule validation rejects bad values', () => {
  for (const bad of [
    { ...good, projectKey: '' }, { ...good, projectKey: 'sec ops' },
    { ...good, repository: 'http://insecure.test/r.git' }, { ...good, repository: 'not a url' },
    { ...good, commitSha: 'xyz1234' }, { ...good, commitSha: 'abc' },
    { ...good, triggerLabel: 'two words' }, { ...good, destinationBranch: '../main' },
    { ...good, defaultFinding: 'x'.repeat(2001) },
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
  assert.equal((await saveRule({ payload: { rule: { ...good, commitSha: '1234567' } } })).rules.length, 1);
  assert.match((await saveRule({ payload: { rule: { ...good, commitSha: 'no' } } })).error, /Commit SHA/);
  assert.equal((await getRules()).rules[0].commitSha, '1234567');
  assert.equal((await removeRule({ payload: { projectKey: 'secops' } })).rules.length, 0);
});

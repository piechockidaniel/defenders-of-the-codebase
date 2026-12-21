import assert from 'node:assert/strict';
import test from 'node:test';
import { LICENSE_MESSAGE, assertLicensed, licenseProblem } from '../src/license.js';
import { submitJob } from '../src/index.js';
import { getJob } from '../src/resolver.js';

const cases = {
  active: { license: { active: true } },
  activeDeprecatedName: { license: { isActive: true } },
  inactive: { license: { active: false } },
  missing: {},
};

function withFlag(t, value) {
  if (value === undefined) delete process.env.ENFORCE_LICENSE;
  else process.env.ENFORCE_LICENSE = value;
  t.after(() => { delete process.env.ENFORCE_LICENSE; });
}

test('enforcement off (default) never blocks', (t) => {
  withFlag(t, undefined);
  for (const ctx of Object.values(cases)) assert.equal(licenseProblem(ctx), '');
  withFlag(t, 'false');
  for (const ctx of Object.values(cases)) assert.doesNotThrow(() => assertLicensed(ctx));
});

test('enforcement on allows only an active license', (t) => {
  withFlag(t, 'true');
  assert.equal(licenseProblem(cases.active), '');
  assert.equal(licenseProblem(cases.activeDeprecatedName), '');
  assert.equal(licenseProblem(cases.inactive), LICENSE_MESSAGE);
  assert.equal(licenseProblem(cases.missing), LICENSE_MESSAGE);
});

test('an unlicensed install cannot start a job and the panel shows why', async (t) => {
  withFlag(t, 'true');
  await assert.rejects(
    submitJob({ issueKey: 'SEC-1', repository: 'https://bitbucket.org/w/r.git', commitSha: 'a'.repeat(40), finding: 'x' },
      { cloudId: 'c', accountId: 'u' }),
    /active subscription/,
  );
  const panel = await getJob({ context: { cloudId: 'c', accountId: 'u', extension: { issue: { key: 'SEC-1' } } } });
  assert.equal(panel.licenseMessage, LICENSE_MESSAGE);
  assert.equal(panel.job, null);
});

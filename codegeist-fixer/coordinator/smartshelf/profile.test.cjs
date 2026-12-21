const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSmartShelf, verifySmartShelf, prepareSmartShelfCommit, buildSmartShelf, runner } = require('./profile.cjs');

const job = {
  cloudId: '013253bc-e7f1-4cd3-af95-cea10aebc9a8',
  issueKey: 'SECOPS-166', filePath: 'SmartShelfAI.slnx',
  bitbucketWorkspace: 'one-atlas-ovkw', bitbucketRepoSlug: 'smart-shelf-project',
  commitSha: '3035438e1449ae340047dec1526fd4276b5dbdbe',
  requestId: 'defenders-' + '1'.repeat(32), idempotencyKey: '1'.repeat(64),
  valid: true, errors: [],
};

test('only the pinned example gets the reviewed command', () => {
  for (const change of [{ commitSha: '1234567' }, { cloudId: 'unknown' },
    { requestedSourceBranch: 'main' }, { requestedDestinationBranch: 'other' },
    { issueKey: 'SECOPS-165' }, { requestId: 'not-derived' }]) {
    const attempt = { ...job, ...change, errors: [] };
    validateSmartShelf(attempt);
    assert.equal(attempt.valid, false);
  }
  const valid = { ...job, finding: 'untrusted finding' };
  validateSmartShelf(valid);
  assert.equal(valid.smartShelf, true);
  assert.ok(!buildSmartShelf(valid, runner)[0].json.checkoutCommand.includes(valid.finding));
  const other = { ...job, bitbucketRepoSlug: 'dotc-repo' };
  validateSmartShelf(other);
  assert.equal(other.smartShelf, undefined);
});

const evidence = [
  'DEFENDERS_COMPOSE_FAILURE_REPRODUCED=1', 'DEFENDERS_COMPOSE_VALIDATED=3',
  'DEFENDERS_UNIT_PASSED=9', 'DEFENDERS_INTEGRATION_PASSED=9',
  'DEFENDERS_PATCH_BYTES=42', 'DEFENDERS_PATCH_SHA256=' + 'a'.repeat(64),
  ...['README.md', 'SmartShelfAI.slnx', 'scripts/compose.ps1'].map(name =>
    'DEFENDERS_FILE_BEGIN\nDEFENDERS_FILE_PATH=' + name +
    '\nDEFENDERS_FILE_CONTENT_B64=YQ==\nDEFENDERS_FILE_END'),
  'DEFENDERS_PATCH_READY=1',
].join('\n');

test('only a complete verification can reach Bitbucket', () => {
  const verify = (result, exitCode) => verifySmartShelf(job, { result, exitCode }, '123')[0].json;
  for (const output of [evidence.replace('README.md', '../escape'),
    evidence.replace('README.md', 'SmartShelfAI.slnx'), evidence.replace('UNIT_PASSED=9', 'UNIT_PASSED=0'),
    evidence.replace('VALIDATED=3', 'VALIDATED=0'), evidence.replace('REPRODUCED=1', 'REPRODUCED=0'),
    evidence.replace('YQ==', '!!!!'), evidence.slice(0, -4)]) {
    assert.equal(verify(output, 0).verificationOk, false);
  }
  for (const code of [1, null, undefined]) assert.equal(verify(evidence, code).verificationOk, false);
  const review = verify(evidence, 0);
  assert.equal(review.verificationOk, true);
  const form = new URLSearchParams(prepareSmartShelfCommit(review)[0].json.bitbucketFormBody);
  assert.equal(form.get('branch'), 'defenders/' + job.requestId);
  assert.equal(form.get('parents'), job.commitSha);
  assert.equal(form.get('/scripts/compose.ps1'), 'a');
});

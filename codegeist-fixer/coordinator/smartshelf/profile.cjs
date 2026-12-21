// Source for the SmartShelf sections of the existing n8n ingress Code nodes.
// Never run a shell command or accept a branch name supplied by the Jira issue.
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8').replaceAll('\r', '').trimEnd();
const runner = read('run.sh').replace('# DEFENDERS_INPUT', () =>
  "cat > repair.py <<'REPAIR'\n" + read('repair.py') +
  "\nREPAIR\ncat > compose.ps1 <<'LAUNCHER'\n" + read('compose.ps1') + "\nLAUNCHER");

function validateSmartShelf(job) {
  if (job.bitbucketWorkspace.toLowerCase() !== 'one-atlas-ovkw' ||
      job.bitbucketRepoSlug.toLowerCase() !== 'smart-shelf-project') return;
  if (job.cloudId !== '013253bc-e7f1-4cd3-af95-cea10aebc9a8' ||
      job.issueKey !== 'SECOPS-166' || job.filePath !== 'SmartShelfAI.slnx' ||
      job.commitSha !== '3035438e1449ae340047dec1526fd4276b5dbdbe' ||
      job.requestId !== 'defenders-' + job.idempotencyKey.slice(0, 32) ||
      job.requestedSourceBranch || job.requestedDestinationBranch) {
    job.errors.push('SmartShelf requires the approved Jira demo, full pinned commit and generated review branch.');
    job.valid = false;
    job.status = 'rejected';
    return;
  }
  job.smartShelf = true;
}

function buildSmartShelf(job, script) {
  const archivePath = '/tmp/defenders-' + job.requestId + '/repo.zip';
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const checkoutCommand = 'archive=' + quote(archivePath) + ' bash -c ' + quote(script);
  return [{ json: { ...job, archivePath, checkoutCommand } }];
}

function verifySmartShelf(job, response, executionId) {
  const body = response.body ?? response;
  const output = String(body.result ?? body.stdout ?? '').replaceAll('\r', '');
  const lines = output.split('\n');
  const value = key => lines.find(line => line.startsWith(key + '='))?.slice(key.length + 1) || '';
  const patchSha256 = value('DEFENDERS_PATCH_SHA256');
  const patchBytes = value('DEFENDERS_PATCH_BYTES');
  const unit = value('DEFENDERS_UNIT_PASSED');
  const integration = value('DEFENDERS_INTEGRATION_PASSED');
  const reproduced = lines.includes('DEFENDERS_COMPOSE_FAILURE_REPRODUCED=1');
  const composed = lines.includes('DEFENDERS_COMPOSE_VALIDATED=3');
  const allowed = ['README.md', 'SmartShelfAI.slnx', 'scripts/compose.ps1'];
  const changedFiles = [];
  const file = /^DEFENDERS_FILE_BEGIN\nDEFENDERS_FILE_PATH=([^\n]+)\nDEFENDERS_FILE_CONTENT_B64=([A-Za-z0-9+/=]+)\nDEFENDERS_FILE_END$/gm;
  for (const [, name, data] of output.matchAll(file)) {
    if (data.length > 180000 || !allowed.includes(name)) continue;
    const content = Buffer.from(data, 'base64').toString('utf8');
    if (content && Buffer.from(content).toString('base64') === data) changedFiles.push({ path: name, content });
  }
  const verified = body.exitCode === 0 && !response.error && reproduced && composed &&
    /^[1-9]\d*$/.test(unit) && /^[1-9]\d*$/.test(integration) &&
    /^[0-9a-f]{64}$/.test(patchSha256) && /^[1-9]\d*$/.test(patchBytes) &&
    output.trimEnd().endsWith('\nDEFENDERS_PATCH_READY=1') &&
    lines.filter(line => line === 'DEFENDERS_FILE_BEGIN').length === allowed.length &&
    !output.includes('DEFENDERS_DELETE_PATH=') && changedFiles.length === allowed.length &&
    allowed.every(name => changedFiles.some(f => f.path === name));
  const resultSummary = verified
    ? 'Daytona reproduced the missing Docker Compose plugin. Standalone fallback validated 3 services and propagated an invalid config error. Release build passed. Unit tests ' + unit + ', integration tests ' + integration + '.'
    : 'SmartShelf check failed. Compose failure reproduced=' + reproduced + ', fallback validated=' + composed + ', exit=' + (body.exitCode ?? 'unknown') + '.';
  return [{ json: { ...job, verificationOk: verified, changedFiles: verified ? changedFiles : [], deletedFiles: [],
    patchSha256: verified ? patchSha256 : '', patchBytes: verified ? patchBytes : '',
    resultSummary, errorMessage: verified ? '' : resultSummary,
    evidenceUrl: 'https://interklub.biz:5678/workflow/7HOojjFsJ0LqLb7a/executions/' + executionId } }];
}

function prepareSmartShelfCommit(job) {
  // Specify the commit parent explicitly. The destination branch may have
  // advanced while tests were running. Never start from its new tip.
  const entries = [
    ['branch', 'defenders/' + job.requestId], ['parents', job.commitSha],
    ['message', 'SECOPS-166 Support standalone Docker Compose and include both test suites'],
    ...job.changedFiles.map(file => ['/' + file.path, file.content]),
  ];
  const bitbucketFormBody = entries.map(pair => pair.map(encodeURIComponent).join('=')).join('&');
  return [{ json: { ...job, bitbucketFormBody } }];
}

// Keep the existing reviewed repository-runner path unchanged for other jobs.
// Generate the four inserts from these functions so tests and n8n use the same code.
function sections() {
  return {
    validate: 'const checkedJob = validateOriginal()[0].json;\n(' + validateSmartShelf + ')(checkedJob);\nreturn [{ json: checkedJob }];\n',
    build: 'if ($input.first().json.smartShelf) return (' + buildSmartShelf + ')($input.first().json, ' + JSON.stringify(runner) + ');\n',
    verify: "if ($('Build Sandbox Job Command').first().json.smartShelf) return (" + verifySmartShelf + ")($('Build Sandbox Job Command').first().json, $json, $execution.id);\n",
    commit: 'if ($input.first().json.smartShelf) return (' + prepareSmartShelfCommit + ')($input.first().json);\n',
  };
}

module.exports = { validateSmartShelf, buildSmartShelf, verifySmartShelf, prepareSmartShelfCommit, runner, sections };
if (require.main === module) process.stdout.write(JSON.stringify(sections()));

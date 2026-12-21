import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Button, ButtonGroup, Code, Heading, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, User,
} from '@forge/react';

// Statuses that will still change on their own. The panel polls while a job is in one.
const RUNNING = new Set(['queued', 'accepted', 'awaiting_provider_config', 'running']);
const FINISHED = new Set(['approved', 'rejected', 'failed']);
const POLL_MS = 10000;
const POLL_LIMIT_MS = 15 * 60 * 1000;

const STATUS_LOOK = {
  awaiting_approval: 'inprogress', approved: 'success', rejected: 'removed', failed: 'removed',
};

function yesNo(value, yes, no) {
  if (value === true) return yes;
  if (value === false) return no;
  return 'unknown';
}

function Row({ label, children }) {
  return (
    <Inline space="space.100">
      <Text><Strong>{label}:</Strong></Text>
      {children}
    </Inline>
  );
}

function Evidence({ evidence, showDetails, onToggle }) {
  if (!evidence) return null;
  const sha = evidence.patchSha256;
  const change = evidence.files?.length
    ? `${evidence.files.join(', ')}${evidence.insertions != null ? ` (+${evidence.insertions} −${evidence.deletions ?? 0})` : ''}`
    : '';
  return (
    <Stack space="space.050">
      {evidence.fixer && <Row label="Fixer"><Text>{evidence.fixer}</Text></Row>}
      {evidence.bugReproduced !== null && (
        <Row label="Bug reproduced"><Text>{yesNo(evidence.bugReproduced, 'yes (tests failed before the fix)', 'no (tests passed before the fix)')}</Text></Row>
      )}
      {evidence.testsAfterFix !== null && (
        <Row label="Tests after fix">
          <Lozenge appearance={evidence.testsAfterFix ? 'success' : 'removed'}>{yesNo(evidence.testsAfterFix, 'passed', 'failed')}</Lozenge>
        </Row>
      )}
      {change && <Row label="Files changed"><Text>{change}</Text></Row>}
      {sha && <Row label="Patch SHA-256"><Code>{showDetails ? sha : sha.slice(0, 12)}</Code></Row>}
      {evidence.patchBytes && <Row label="Patch size"><Text>{evidence.patchBytes} bytes</Text></Row>}
      {evidence.commit && <Row label="Bitbucket commit"><Code>{evidence.commit.slice(0, 12)}</Code><Text>on {evidence.branch}</Text></Row>}
      {evidence.pullRequestUrl && <Row label="Pull request"><Link href={evidence.pullRequestUrl} openNewTab>Open pull request</Link></Row>}
      {evidence.error && <SectionMessage appearance="error"><Text>{evidence.error}</Text></SectionMessage>}
      <Inline space="space.100">
        {evidence.evidenceUrl && <Link href={evidence.evidenceUrl} openNewTab>Evidence (n8n execution)</Link>}
        <Button appearance="subtle" onClick={onToggle}>{showDetails ? 'Hide details' : 'Details'}</Button>
      </Inline>
      {showDetails && evidence.raw && <Code>{evidence.raw}</Code>}
    </Stack>
  );
}
import { invoke } from '@forge/bridge';

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const pollStart = useRef(0);

  async function call(name, payload) {
    setBusy(true);
    setError('');
    try {
      const result = await invoke(name, payload);
      if (result?.error) setError(result.error);
      return result;
    } catch (e) {
      setError(e?.message || String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    const result = await call('getJob');
    if (result && !result.error) setData(result);
  }

  async function fixNow(confirmed = false) {
    setNotice('');
    setConfirm('');
    const result = await call('fixNow', { confirm: confirmed });
    if (result?.needsConfirm) setConfirm(result.message);
    else if (result?.message) {
      setNotice(result.message);
      await refresh();
    }
  }

  async function decide(decision) {
    setNotice('');
    const result = await call('decide', { decision });
    if (result?.message) {
      setNotice(result.message);
      await refresh();
    }
  }

  useEffect(() => { refresh(); }, []);

  const status = data?.job?.status;
  const polling = RUNNING.has(status) && (!pollStart.current || Date.now() - pollStart.current < POLL_LIMIT_MS);
  useEffect(() => {
    if (!RUNNING.has(status)) { pollStart.current = 0; return undefined; }
    if (!pollStart.current) pollStart.current = Date.now();
    if (Date.now() - pollStart.current >= POLL_LIMIT_MS) return undefined;
    const timer = setTimeout(async () => {
      const result = await invoke('getJob').catch(() => null);
      if (result && !result.error) setData(result);
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [data]);

  const triage = data?.triage;
  const awaiting = data?.job?.status === 'awaiting_approval';

  return (
    <Stack space="space.200">
      <Heading size="small">Defenders of the Codebase</Heading>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {data?.licenseMessage && <SectionMessage appearance="warning"><Text>{data.licenseMessage}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage>}

      <Stack space="space.050">
        <Heading size="xsmall">Rovo triage</Heading>
        {triage ? (
          <Stack space="space.050">
            <Inline space="space.100">
              <Lozenge appearance={triage.fixable ? 'success' : 'default'}>{triage.fixable ? 'fixable' : 'not fixable'}</Lozenge>
              <Lozenge>{triage.category}</Lozenge>
              <Text>confidence {Number(triage.confidence).toFixed(2)}</Text>
            </Inline>
            {triage.reason && <Text>{triage.reason}</Text>}
            {triage.finding && <Text>Finding: {triage.finding}</Text>}
          </Stack>
        ) : (
          <Text>Not triaged yet. Ask Rovo: "Triage and fix this issue", or let your Jira Automation rule do it.</Text>
        )}
      </Stack>

      <Stack space="space.050">
        <Heading size="xsmall">Job</Heading>
        {data?.job ? (
          <Stack space="space.050">
            <Inline space="space.100">
              <Text>{data.job.jobId}</Text>
              <Lozenge appearance={STATUS_LOOK[data.job.status] || 'default'}>{data.job.status}</Lozenge>
              {polling && <Spinner size="small" label="Updating" />}
              {polling && <Text>Updating automatically…</Text>}
            </Inline>
            {data.evidence
              ? <Evidence evidence={data.evidence} showDetails={showDetails} onToggle={() => setShowDetails(!showDetails)} />
              : data.statusText && <Text>{data.statusText}</Text>}
          </Stack>
        ) : (
          <Text>{data ? 'No job yet for this issue.' : 'Loading…'}</Text>
        )}
        <Text>Repository: {data?.repository || 'not configured for this project'}</Text>
      </Stack>

      {data?.job?.decision && data.job.decidedAt && (
        <Inline space="space.050">
          <Text>{data.job.decision === 'approved' ? 'Approved' : 'Rejected'} by</Text>
          {data.job.decidedBy ? <User accountId={data.job.decidedBy} /> : <Text>a Jira user</Text>}
          <Text>at {new Date(data.job.decidedAt).toLocaleString()}. Nothing merged or deployed.</Text>
        </Inline>
      )}

      <ButtonGroup>
        <Button onClick={refresh} isDisabled={busy}>Refresh</Button>
        {awaiting && <Button appearance="primary" onClick={() => decide('approve')} isDisabled={busy}>Approve</Button>}
        {awaiting && <Button appearance="warning" onClick={() => decide('reject')} isDisabled={busy}>Reject</Button>}
        {!data?.job && !data?.licenseMessage && <Button appearance="primary" onClick={() => fixNow(false)} isDisabled={busy || !data?.repository}>Fix now</Button>}
        {FINISHED.has(status) && <Button appearance="subtle" onClick={() => fixNow(false)} isDisabled={busy || !data?.repository}>Run again</Button>}
      </ButtonGroup>
      {awaiting && <Text>Approval opens a pull request. Nothing is merged or deployed.</Text>}
      {confirm && (
        <SectionMessage appearance="warning">
          <Text>{confirm}</Text>
          <ButtonGroup>
            <Button appearance="warning" onClick={() => fixNow(true)} isDisabled={busy}>Run again</Button>
            <Button appearance="subtle" onClick={() => setConfirm('')} isDisabled={busy}>Cancel</Button>
          </ButtonGroup>
        </SectionMessage>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);

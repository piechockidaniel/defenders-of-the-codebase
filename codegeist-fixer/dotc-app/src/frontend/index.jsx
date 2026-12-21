import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, ButtonGroup, Heading, Inline, Lozenge, SectionMessage, Stack, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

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

  const triage = data?.triage;
  const awaiting = data?.job?.status === 'awaiting_approval';

  return (
    <Stack space="space.200">
      <Heading size="small">Defenders of the Codebase</Heading>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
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
              <Lozenge appearance={awaiting ? 'inprogress' : 'default'}>{data.job.status}</Lozenge>
            </Inline>
            {data.statusText && <Text>{data.statusText}</Text>}
          </Stack>
        ) : (
          <Text>{data ? 'No job yet for this issue.' : 'Loading…'}</Text>
        )}
        <Text>Repository: {data?.repository || 'not configured for this project'}</Text>
      </Stack>

      <ButtonGroup>
        <Button onClick={refresh} isDisabled={busy}>Refresh</Button>
        {awaiting && <Button appearance="primary" onClick={() => decide('approve')} isDisabled={busy}>Approve</Button>}
        {awaiting && <Button appearance="warning" onClick={() => decide('reject')} isDisabled={busy}>Reject</Button>}
        {!awaiting && <Button onClick={() => fixNow(false)} isDisabled={busy || !data?.repository}>Fix now</Button>}
      </ButtonGroup>
      {awaiting && <Text>Approval opens a pull request. Nothing is merged or deployed.</Text>}
      {confirm && (
        <SectionMessage appearance="warning">
          <Text>{confirm}</Text>
          <Button appearance="warning" onClick={() => fixNow(true)} isDisabled={busy}>Run again</Button>
        </SectionMessage>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);

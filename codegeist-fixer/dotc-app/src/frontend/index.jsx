import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, ButtonGroup, Heading, Label, SectionMessage, Stack, Text, TextArea, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const DEFAULTS = {
  repository: 'https://bitbucket.org/one-atlas-ovkw/defenders-demo-public',
  commitSha: '032e76864c4b8ba444e95ffa436935a92679fb1d',
  finding: 'User-controlled value concatenated into SQL in src/query.js (unsafe query construction)',
};

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(DEFAULTS);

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

  async function refresh(prefill = false) {
    const result = await call('getJob');
    if (result && !result.error) {
      setData(result);
      if (prefill && result.defaults) {
        setForm({ ...DEFAULTS, ...result.defaults, finding: result.defaults.finding || DEFAULTS.finding });
      }
    }
  }

  async function start() {
    setNotice('');
    const result = await call('startJob', form);
    if (result?.message) {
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

  useEffect(() => { refresh(true); }, []);

  const field = (name) => ({
    name,
    id: name,
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });
  const awaiting = (data?.statusText || '').includes('awaiting_approval');

  return (
    <Stack space="space.200">
      <Heading size="small">Defenders of the Codebase</Heading>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage>}

      {data?.job ? (
        <Stack space="space.100">
          <Text>Job: {data.job.jobId}</Text>
          <Text>{data.statusText}</Text>
        </Stack>
      ) : (
        <Text>{data ? 'No job yet for this issue.' : 'Loading…'}</Text>
      )}

      <ButtonGroup>
        <Button onClick={() => refresh()} isDisabled={busy}>Refresh</Button>
        {awaiting && <Button appearance="primary" onClick={() => decide('approve')} isDisabled={busy}>Approve</Button>}
        {awaiting && <Button appearance="warning" onClick={() => decide('reject')} isDisabled={busy}>Reject</Button>}
      </ButtonGroup>
      {awaiting && <Text>Approval opens a pull request. Nothing is merged or deployed.</Text>}

      <Heading size="xsmall">Start a repair job</Heading>
      <Label labelFor="repository">Repository</Label>
      <Textfield {...field('repository')} />
      <Label labelFor="commitSha">Commit SHA</Label>
      <Textfield {...field('commitSha')} />
      <Label labelFor="finding">Finding</Label>
      <TextArea {...field('finding')} />
      <Button appearance="primary" onClick={start} isDisabled={busy}>Start job</Button>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);

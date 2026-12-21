import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Heading, Label, SectionMessage, Stack, Text, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const EMPTY = { projectKey: '', repository: '', branch: 'main' };

function App() {
  const [rules, setRules] = useState(null);
  const [licenseMessage, setLicenseMessage] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(name, payload, done) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await invoke(name, payload);
      if (result?.error) setError(result.error);
      else {
        setRules(result.rules);
        if (typeof result.licenseMessage === 'string') setLicenseMessage(result.licenseMessage);
        if (done) setNotice(done);
      }
      return result;
    } catch (e) {
      setError(e?.message || String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { call('getRules'); }, []);

  const field = (name) => ({
    name, id: name, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });

  async function save() {
    const result = await call('saveRule', { rule: form }, `Saved the rule for ${form.projectKey.toUpperCase()}.`);
    if (result && !result.error) setForm(EMPTY);
  }

  const rows = (rules || []).map((rule) => ({
    key: rule.projectKey,
    cells: [
      { key: 'p', content: rule.projectKey },
      { key: 'r', content: rule.repository },
      { key: 'b', content: rule.branch },
      {
        key: 'a',
        content: (
          <Stack space="space.050">
            <Button spacing="compact" onClick={() => setForm({ ...EMPTY, ...rule })} isDisabled={busy}>Edit</Button>
            <Button spacing="compact" appearance="danger" isDisabled={busy}
              onClick={() => call('removeRule', { projectKey: rule.projectKey }, `Deleted the rule for ${rule.projectKey}.`)}>
              Delete
            </Button>
          </Stack>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Heading size="medium">Defenders of the Codebase settings</Heading>
      <Text>
        Each rule links a Jira project to one repository and branch. When the Rovo agent triages an issue in that
        project as fixable, a sandboxed repair job runs on the latest commit of that branch, and a person approves
        before any pull request opens. Issue text and Rovo output can never choose the repository, branch or commands.
        To triage new issues automatically, add a Jira Automation rule that asks the Defenders of The Codebase agent
        to triage them.
      </Text>
      {licenseMessage && <SectionMessage appearance="warning"><Text>{licenseMessage}</Text></SectionMessage>}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="success"><Text>{notice}</Text></SectionMessage>}

      <DynamicTable
        head={{ cells: ['Project', 'Repository', 'Branch', ''].map((content, i) => ({ key: String(i), content })) }}
        rows={rows}
        isLoading={rules === null}
        emptyView="No project rules yet."
      />

      <Heading size="small">Add or edit a project rule</Heading>
      <Text>Saving a rule for a project that already has one replaces it.</Text>
      <Label labelFor="projectKey">Project key (required)</Label>
      <Textfield {...field('projectKey')} placeholder="SECOPS" />
      <Label labelFor="repository">Repository HTTPS URL (required)</Label>
      <Textfield {...field('repository')} placeholder="https://bitbucket.org/workspace/repo.git" />
      <Label labelFor="branch">Branch</Label>
      <Textfield {...field('branch')} />
      <Stack space="space.100">
        <Button appearance="primary" onClick={save} isDisabled={busy}>Save rule</Button>
        <Button onClick={() => setForm(EMPTY)} isDisabled={busy}>Clear form</Button>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);

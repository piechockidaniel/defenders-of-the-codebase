import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Heading, Label, SectionMessage, Stack, Text, TextArea, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const EMPTY = {
  projectKey: '', triggerLabel: 'defenders-run', repository: '', commitSha: '', destinationBranch: 'main', defaultFinding: '',
};

function App() {
  const [rules, setRules] = useState(null);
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
      { key: 'l', content: rule.triggerLabel },
      { key: 'r', content: rule.repository },
      { key: 'c', content: rule.commitSha.slice(0, 12) },
      { key: 'b', content: rule.destinationBranch },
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
        Each rule links a Jira project to one repository and commit. Adding the trigger label to an issue in that
        project starts a sandboxed repair job. Issue text is used only as the finding and can never choose the
        repository, commit or commands. Projects without a rule are ignored.
      </Text>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="success"><Text>{notice}</Text></SectionMessage>}

      <DynamicTable
        head={{ cells: ['Project', 'Trigger label', 'Repository', 'Commit', 'Destination branch', ''].map((content, i) => ({ key: String(i), content })) }}
        rows={rows}
        isLoading={rules === null}
        emptyView="No project rules yet."
      />

      <Heading size="small">Add or edit a project rule</Heading>
      <Text>Saving a rule for a project that already has one replaces it.</Text>
      <Label labelFor="projectKey">Project key (required)</Label>
      <Textfield {...field('projectKey')} placeholder="SECOPS" />
      <Label labelFor="triggerLabel">Trigger label</Label>
      <Textfield {...field('triggerLabel')} />
      <Label labelFor="repository">Repository HTTPS URL (required)</Label>
      <Textfield {...field('repository')} placeholder="https://bitbucket.org/workspace/repo.git" />
      <Label labelFor="commitSha">Commit SHA (required)</Label>
      <Textfield {...field('commitSha')} />
      <Label labelFor="destinationBranch">Destination branch</Label>
      <Textfield {...field('destinationBranch')} />
      <Label labelFor="defaultFinding">Default finding (optional; the issue summary is used when empty)</Label>
      <TextArea {...field('defaultFinding')} />
      <Stack space="space.100">
        <Button appearance="primary" onClick={save} isDisabled={busy}>Save rule</Button>
        <Button onClick={() => setForm(EMPTY)} isDisabled={busy}>Clear form</Button>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);

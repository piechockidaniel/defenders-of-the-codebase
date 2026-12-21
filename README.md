# Defenders of the Codebase

A Forge app for Jira and Rovo that takes a Jira issue, reproduces the bug in a throwaway Daytona sandbox, proves the fix with tests and opens a Bitbucket pull request only after a person approves it. Nothing is ever merged or deployed automatically.

Built for Atlassian Codegeist 2026 (Apps for Software Teams, Best Agents bonus).

## How it works

```
Jira Automation (gate) → Rovo agent triage ─┐
Issue panel "Fix now" / "Run again" ────────┤  issue key + finding only
                                            ▼
Forge app (dotc-app): project rule → repository + branch
        │  Forge remote, HTTPS, bearer secret
        ▼
n8n orchestrator (n8n.interklub.biz)
        ├─ resolve the branch head commit (Bitbucket credential stays in n8n)
        ├─ Daytona sandbox: download that commit, reproduce with the repo's tests
        ├─ fixer: the repo's reviewed .defenders/fix.sh, or Claude AI when there is none
        ├─ gates: diff check, non-empty patch + SHA-256, tests pass, sandbox deleted
        ├─ commit the verified change to defenders/<requestId>
        └─ human Approve → open the pull request (never merged, never deployed)
```

- Tenant and user come only from the Forge invocation context, never from model or UI input.
- Each job has a deterministic idempotency key, so retries and duplicate events don't start a second run.
- The Rovo agent triages; Forge validates its answer. Repository and branch come only from project rules set by a Jira admin. Issue text and agent output are passed only as the finding.
- Nobody types a commit: n8n resolves the head of the rule's branch and records the exact commit it tested.
- The AI fixer cannot edit tests, `.defenders/`, CI files, lock files or `package.json`, and its fix must pass the repository's own tests. The Anthropic key stays in n8n.

## Forge modules

| Module | Purpose |
| --- | --- |
| `rovo:agent` + 6 `action` modules | Read issue context, record triage and start a fix, start a fix by issue key, get status and evidence, approve or reject, log |
| `jira:issuePanel` (UI Kit) | Rovo triage; job status that refreshes itself while running; evidence (fixer, bug reproduced, tests after fix, files changed, patch SHA-256, commit, PR link, n8n run); Approve/Reject; Fix now, or Run again under a finished job |
| `jira:adminPage` (UI Kit) | Per-project rules: repository and branch |

Scopes: `read:jira-work`, `write:jira-work` (progress comments), `storage:app`. Egress: one Forge remote to the orchestrator, and `api.bitbucket.org`, used only when `N8N_RESOLVES_HEAD` is not set.

Gates (which issues get triaged) live in Jira Automation: "Work item created → issue type is Bug → Use agent: Defenders of The Codebase".

## Verified runs (21 December 2026)

- **AI path, end to end.** Jira issue SECOPS-167, project rule pointing at
  `defenders-demo-public` branch `ai-fixer-test` (the fixture without
  `fix.sh`). "Fix now" in the issue panel → n8n resolved the branch head →
  Daytona reproduced the failing test → Claude rewrote `src/query.js` as a
  parameterized query (+6 −3) → fixture tests passed → review branch
  `defenders/<requestId>` committed → `awaiting_approval` (n8n execution 292).
  Approve in the panel opened pull request #1 on `defenders-demo-public`
  (approval execution 295). Nothing was merged.
- **Script path.** The SmartShelf repair profile on `smart-shelf-project`
  reproduced the missing Docker Compose plugin, validated the standalone
  fallback, built the solution and passed 9 unit and 9 integration tests
  before reaching `awaiting_approval`.

## Repository layout

- `codegeist-fixer/dotc-app/`: the Forge app (`manifest.yml`, `src/`, `test/`)
- `codegeist-fixer/coordinator/`: repair profiles run inside the sandbox
- `codegeist-fixer/fixtures/defenders-demo/`: a small SQL-injection fixture with `.defenders/fix.sh` and `.defenders/test.sh`

## Setup

See [DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md](codegeist-fixer/dotc-app/DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md) for the orchestrator contract, the Forge variables (`N8N_WEBHOOK_URL`, `N8N_STATUS_URL`, `N8N_APPROVAL_URL`, encrypted `N8N_WEBHOOK_SECRET`, and `N8N_RESOLVES_HEAD=true`), the fixers and the project rules. [CODEGEIST_SANDBOX_SETUP_MANUAL.md](CODEGEIST_SANDBOX_SETUP_MANUAL.md) covers the n8n and Daytona side.

```
cd codegeist-fixer/dotc-app
npm install
npm test
forge deploy -e development
forge install -e development
```

Then open **Jira settings → Apps → Defenders of the Codebase settings** and add a rule for your project: project key, repository URL and branch. Nothing else is needed: no commit, no label.

To let Rovo decide which new issues to fix, add a Jira Automation rule: **Work item created** → condition (for example issue type is Bug) → **Use Rovo agent: Defenders of The Codebase** with the prompt `Triage {{issue.key}} and start a fix if it is fixable.` Rovo comments its verdict; fixable issues with confidence of at least 0.6 start one job. A person still approves every pull request.

To start a fix by hand, open an issue, add the **Defenders of the Codebase** panel from the issue's **Apps** button and press **Fix now**.

## License

MIT, see [LICENSE](LICENSE).

# Defenders of the Codebase

A Forge app for Jira and Rovo that takes a Jira issue, reproduces the bug in a throwaway Daytona sandbox, proves the fix with tests and opens a Bitbucket pull request only after a person approves it. Nothing is ever merged or deployed automatically.

Built for Atlassian Codegeist 2026 (Apps for Software Teams, Best Agents bonus).

## How it works

```
Jira Automation → Rovo agent triage / issue panel Fix now
        │  repository + branch head commit + finding (no code, no commands, no secrets)
        ▼
Forge app (dotc-app) ──Forge remote, HTTPS──▶ n8n orchestrator
                                               │
                                               ├─ Daytona sandbox: check out commit, reproduce,
                                               │  run the repo's pinned repair runner, build, test,
                                               │  record patch SHA-256, delete sandbox
                                               ├─ push verified change to defenders/<requestId>
                                               └─ wait for approve/reject → open PR on approve only
```

- Tenant and user come only from the Forge invocation context, never from model or UI input.
- Each job has a deterministic idempotency key, so retries and duplicate events don't start a second run.
- The Rovo agent triages; Forge validates its answer. Repository and branch come only from project rules set by a Jira admin. Issue text and agent output are passed only as the finding.

## Forge modules

| Module | Purpose |
| --- | --- |
| `rovo:agent` + 6 `action` modules | Read issue context, record triage and start a fix, start a fix by issue key, get status and evidence, approve or reject, log |
| `jira:issuePanel` (UI Kit) | Rovo triage, job status and evidence, Approve/Reject, Fix now |
| `jira:adminPage` (UI Kit) | Per-project rules: repository and branch |

Scopes: `read:jira-work`, `write:jira-work` (progress comments), `storage:app`. Egress: one Forge remote to the orchestrator and `api.bitbucket.org` to resolve branch heads.

Gates (which issues get triaged) live in Jira Automation: "Work item created → issue type is Bug → Use agent: Defenders of The Codebase".

## Repository layout

- `codegeist-fixer/dotc-app/`: the Forge app (`manifest.yml`, `src/`, `test/`)
- `codegeist-fixer/coordinator/`: repair profiles run inside the sandbox
- `codegeist-fixer/fixtures/defenders-demo/`: a small SQL-injection fixture with `.defenders/fix.sh` and `.defenders/test.sh`

## Setup

See [DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md](codegeist-fixer/dotc-app/DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md) for the orchestrator contract, the Forge variables (`N8N_WEBHOOK_URL`, `N8N_STATUS_URL`, `N8N_APPROVAL_URL`, encrypted `N8N_WEBHOOK_SECRET`) and the project rules. [CODEGEIST_SANDBOX_SETUP_MANUAL.md](CODEGEIST_SANDBOX_SETUP_MANUAL.md) covers the n8n and Daytona side.

```
cd codegeist-fixer/dotc-app
npm install
npm test
forge deploy -e development
forge install -e development
```

Then open **Jira settings → Apps → Defenders of the Codebase settings** and add a rule for your project.

## License

MIT, see [LICENSE](LICENSE).

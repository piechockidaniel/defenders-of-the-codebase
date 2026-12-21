# Defenders of the Codebase

A Forge app for Jira and Rovo that takes a Jira issue, reproduces the bug in a throwaway Daytona sandbox, proves the fix with tests and opens a Bitbucket pull request only after a person approves it. Nothing is ever merged or deployed automatically.

Built for Atlassian Codegeist 2026 (Apps for Software Teams, Best Agents bonus).

## How it works

```
Jira label / Rovo agent / issue panel
        │  repository + pinned commit + finding (no code, no commands, no secrets)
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
- Repository, commit and trigger label come only from project rules set by a Jira admin. Issue text is passed only as the finding.

## Forge modules

| Module | Purpose |
| --- | --- |
| `rovo:agent` + 4 `action` modules | Start a job, get status and evidence, approve or reject, log |
| `trigger` on `avi:jira:updated:issue` | Starts a job when a project's configured label is newly added |
| `jira:issuePanel` (UI Kit) | Latest job status, Approve/Reject, Start job form |
| `jira:adminPage` (UI Kit) | Per-project rules: trigger label, repository, commit, branch, default finding |

Scopes: `read:jira-work`, `storage:app`. One Forge remote for egress to the orchestrator.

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

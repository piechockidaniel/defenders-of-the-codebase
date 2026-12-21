# Defenders of The Codebase — Sandbox Setup Manual

This manual prepares Defenders of The Codebase: a Forge app that receives a Jira bug or vulnerability, submits an isolated reproduce-and-fix job, verifies the patch, and waits for human approval before creating a pull request.

The recommended architecture is:

```text
Jira / Rovo
    |
    v
Forge app  ------>  n8n HTTPS ingress  ------>  E2B or Daytona sandbox
    |                         |                         |
    |                         +--> job status          +--> clone exact commit
    |                         +--> patch/evidence      +--> reproduce / patch / test
    |
    +--> human approval  --> Bitbucket pull request
```

The sandbox provider is deliberately replaceable. Do not put sandbox API calls or model-specific logic directly in the Forge UI.

## 1. Scope and safety boundary

For the first demo:

- Use a synthetic repository created for the hackathon.
- Use one known bug or deliberately vulnerable dependency.
- Clone an exact commit into a disposable sandbox.
- Disable network access by default; allow only the package registries or APIs needed by the fixture.
- Never send production secrets, customer code, database credentials, SSH keys, or personal access tokens into the sandbox.
- Return a diff, test output, vulnerability evidence, and a run identifier.
- Use the repository's reviewed `.defenders/fix.sh` when it has one; otherwise
  let the Claude fixer propose file changes that are checked by guards (no
  edits to tests, `.defenders/`, CI files, lock files or manifests) and by the
  repository's own tests. Never accept an arbitrary command from the model or
  the Forge payload.
- Require a named human approval before creating or merging a pull request.
- Destroy the sandbox after the result is collected.

This is a demo safety boundary, not a claim that arbitrary untrusted code is automatically safe.

## 2. Accounts and tools to obtain

Create or obtain the following before implementation:

| Item | Purpose |
|---|---|
| Atlassian account | Forge login and developer site |
| Jira Cloud development site | Install and test the Forge app |
| Bitbucket Cloud repository | Store the fixture repository and generated pull request |
| n8n instance | Authenticated ingress, orchestration, and job state |
| Forge CLI | Scaffold, lint, deploy, install, and inspect the app |
| Node.js 22.x or 24.x LTS | Forge CLI and coordinator |
| Git | Repository checkout and diff generation |
| Python 3.x | Optional helper scripts and local test fixtures |
| E2B account/API key **or** Daytona account/API key | Isolated code execution |
| Model access | Rovo, or a separately configured model provider for the coordinator |
| Public HTTPS URL | Forge-to-coordinator callback during the demo |

Official starting points:

- [Forge getting started](https://developer.atlassian.com/platform/forge/getting-started/)
- [Forge modules](https://developer.atlassian.com/platform/forge/modules/)
- [Forge Rovo Agent](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-agent/)
- [E2B](https://e2b.dev/)
- [E2B security](https://e2b.dev/security)
- [Daytona documentation](https://www.daytona.io/docs/en/)

## 3. Prepare the Windows workstation

Run these checks in PowerShell. Do not paste credentials into chat or commit them to the repository.

```powershell
node --version
npm --version
git --version
python --version
```

Forge currently requires a supported Node.js LTS release. Install the latest supported version if Node is missing or unsupported.

Install the Forge CLI:

```powershell
npm install -g @forge/cli
forge --version
forge login
forge whoami
```

`forge login` opens the Atlassian authentication flow. Complete it in the user-owned terminal.

Create a working layout:

```powershell
$root = "L:\Defenders of the Codebase"
$forgeProject = "$root\codegeist-fixer"
New-Item -ItemType Directory -Force $forgeProject | Out-Null
New-Item -ItemType Directory -Force "$forgeProject\coordinator" | Out-Null
New-Item -ItemType Directory -Force "$root\fixtures" | Out-Null
Set-Location $forgeProject
```

Add a `.gitignore` before adding code:

```text
.env
.env.*
!.env.example
node_modules/
dist/
coverage/
*.log
```

## 4. Prepare Jira and Bitbucket

1. Open the Jira development site.
2. Use a project with a short key (the demo uses `SECOPS`).
3. Create a Bitbucket repository for the fixture (the demo uses
   `defenders-demo-public`) with only synthetic code and test data.
4. Optionally add a reviewed `.defenders/fix.sh` repair runner. It must read
   the finding-file argument, edit only the worktree and leave a normal Git
   diff. Without it, the Claude fixer writes the change.
5. In **Jira settings → Apps → Defenders of the Codebase settings**, add a rule:
   project key, repository URL and branch. No commit is entered; n8n resolves
   the branch head.
6. Create an issue that describes the bug, for example
   `SQL injection: user id concatenated into the query in src/query.js`.
7. Confirm that the n8n Bitbucket credential can read the repository.

n8n downloads the commit archive with its own Bitbucket credential, so private repositories work. The sandbox receives only the archive; it never receives a Bitbucket or Anthropic token.

## 5. Use the existing Forge template

The current template is already at:

```text
L:\Defenders of the Codebase\codegeist-fixer\dotc-app
```

A concrete synthetic fixture is included at:

```text
L:\Defenders of the Codebase\fixtures\defenders-demo
```

Publish that directory as a separate repository before using it from the
remote n8n workflow; submit its immutable commit SHA, not a mutable branch.

Its generated contents are intentionally small:

```text
dotc-app/
├── AGENTS.md
├── DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md
├── manifest.yml
├── package.json
├── package-lock.json
└── src/
    └── index.js
```

The app currently provides one Defenders of The Codebase Rovo Agent,
`hello-world-logger`, `resolve-vulnerability`,
`get-vulnerability-job-status`, and `approve-vulnerability-job`. The actions
validate trusted Forge context and call the n8n ingress, status, and approval
webhooks. The integration-specific secret and credential instructions are in
`DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md`.

Use the existing app; do not run `forge create` again and do not replace its generated `app.id`:

```powershell
$forgeApp = "$forgeProject\dotc-app"
Set-Location $forgeApp
```

If the template is not available in a future checkout, create a new app from the project parent instead:

```powershell
Set-Location $root
forge create
```

Choose the Rovo Agent starter/template, select the intended Developer Space, and preserve the generated `app.id`. Do not recreate an app if scaffolding partially succeeds.

The app should eventually contain:

- a `rovo:agent` module for the conversational workflow;
- an `action` module such as `start-safe-fix`;
- a Jira UI module such as an issue panel or issue action;
- a backend function that validates the Jira context and starts a coordinator job;
- optional status and evidence UI;
- minimum Jira/Bitbucket scopes only.

Install dependencies and validate the generated app:

```powershell
Set-Location $forgeApp
npm install
npm test
forge lint
```

The app's contract tests and `forge lint` must both pass. Use a Forge-supported
Node.js 22.x or 24.x LTS version before relying on deploy or install results.

Do not deploy until `forge lint` passes without unresolved errors.

### Current activation boundary

The app is deployed to `development` (installed on the demo site) and to
`production`. The full path, from the Jira issue panel through Forge, n8n,
Daytona, the Claude fixer and the Bitbucket review branch to an
approval-gated pull request, has run end to end on 21 December 2026 (see
"Verified runs" at the end of this manual). Remaining care points:

- keep the shared Header Auth credential on the three webhook nodes and the
  matching encrypted `N8N_WEBHOOK_SECRET` in both Forge environments;
- keep the encrypted `Daytona account` and Anthropic credentials attached only
  to their nodes and re-test after every credential rotation;
- back up the workflows before editing them.

Loom/ClickHouse remains optional and is not a prerequisite for the evidence
path.

## 6. Configure the n8n coordinator

The current coordinator is a set of published and active n8n workflows named
`Defenders of The Codebase Job Ingress`, `Defenders of The Codebase Job Status`,
and `Defenders of The Codebase Job Approval`. They keep the Forge action short,
persist job state, gate Daytona dispatch behind an explicit provider switch,
and enforce a separate human approval step.

Current development workflow:

```text
https://n8n.interklub.biz/workflow/7HOojjFsJ0LqLb7a
POST https://n8n.interklub.biz/webhook/defenders-codebase/resolve
POST https://n8n.interklub.biz/webhook/defenders-codebase/status
POST https://n8n.interklub.biz/webhook/defenders-codebase/approve
```

The current development workflows perform these stages:

1. Header-authenticated webhook receives the request.
2. Code validation requires `cloudId`, `accountId`, Jira issue, repository,
   a commit SHA or a branch, finding, deterministic `idempotencyKey`, and
   `requestId`. When only a branch is sent, n8n resolves its head commit with
   the Bitbucket credential and rejects the job if that fails.
3. Valid requests are upserted into the n8n Data Table
   `Defenders of The Codebase Jobs` and return HTTP 202 with status
   `awaiting_provider_config`.
4. Daytona dispatch is enabled for the authorized development environment and
   remains guarded by the `Daytona Provider Switch` node.
5. Status lookup is tenant-scoped and approval accepts only a job in
   `awaiting_approval`; approval creates a Bitbucket pull request but never
   merges or deploys code.
6. The Daytona branch runs `.defenders/fix.sh` when present, otherwise the
   Claude fixer, and requires a non-empty checksummed patch, post-patch tests
   and successful cleanup before it returns `awaiting_approval`.
7. For a Bitbucket repository, verified changed files are committed to a
   deterministic `defenders/<requestId>` source branch before approval; the
   destination defaults to `main` and can be overridden by the request.
8. Invalid requests return HTTP 400 with validation errors.

### Development smoke-test matrix

Run these checks as manual n8n executions before activation. Use synthetic
values and a disposable request ID; do not use production source or secrets.

| Check | Expected result |
| --- | --- |
| Valid ingress with the provider switch false | HTTP 202 and `awaiting_provider_config`; no Daytona request |
| Status lookup with the same `cloudId` and `accountId` | HTTP 200 with the stored tenant-scoped status |
| Approval before a verified patch exists | HTTP 409; no state transition |
| Status or approval with a different tenant identity | HTTP 404; no record disclosure |
| Provider gate configuration | Uses the trusted `providerConfigured` field; never reads `$env.DAYTONA_API_KEY` |

The current implementation has been exercised against this matrix after the
restart. Repeat it after changing any webhook authentication, Data Table
filter, provider credential, or approval connection.

Follow the exact secret setup in
`L:\Defenders of the Codebase\codegeist-fixer\dotc-app\DEFENDERS_OF_THE_CODEBASE_INTEGRATION.md`.
The three workflows are published and active for development. Optional
Loom/ClickHouse pattern retrieval remains separate from the core path. Jira
status/approval is present. The n8n ingress also contains the optional Loom
advisory stage, disabled until a reachable endpoint is configured. The n8n HTTP
Request nodes **Create Bitbucket Commit** and **Create Bitbucket Pull Request** use the verified encrypted
Bitbucket Basic credential; neither workflow merges automatically. Before
enabling write-back, verify it against `GET
https://api.bitbucket.org/2.0/user`. A failed or unauthenticated probe means
the Bitbucket token must be replaced; do not proceed to branch or pull-request
creation.

## 7. Configure E2B — alternative path

E2B is an alternative provider design; the current n8n workflow is wired to
Daytona. Keep this section for a future provider adapter, but do not add E2B
credentials to the current Forge app.

Create an E2B account and API key from the E2B console. Set the key only in the coordinator environment:

```powershell
$env:E2B_API_KEY = "<set-in-your-own-terminal>"
```

Install the SDK:

```powershell
Set-Location "$forgeProject\coordinator"
npm install e2b
```

Use the SDK from the coordinator, never from browser code or Forge UI code. The first sandbox smoke test should:

1. Create a short-lived sandbox from a minimal Node/Python template.
2. Run `git --version`.
3. Clone the fixture repository at the exact requested commit.
4. Run a harmless test command.
5. Read the exit code and stdout/stderr.
6. Destroy the sandbox in a `finally` block.

Conceptual TypeScript shape:

```ts
import { Sandbox } from "e2b";

export async function smokeTest() {
  const sandbox = await Sandbox.create({ timeoutMs: 10 * 60_000 });
  try {
    const result = await sandbox.commands.run("git --version");
    return { exitCode: result.exitCode, output: result.stdout };
  } finally {
    await sandbox.kill();
  }
}
```

Before using a real repository, configure E2B network rules and resource limits from the current E2B documentation. Prefer secret injection at the network boundary when supported; do not put a raw provider key into the repository or model prompt.

## 8. Configure Daytona — current n8n path

Create a Daytona account and API key, then store it in n8n's encrypted
credential named **Daytona account**. The current workflow uses the installed
Daytona community node for all four operations: create, sandbox get,
`code.runCommand`, and delete. Do not add a raw `Authorization` header or put
the key in Forge, the repository, a Code node, or `$env` expressions.

The command runs in a disposable `node:20-slim` sandbox and bootstraps the
minimal `git`, `python3`, and CA-certificate packages before unpacking the
archive of the resolved commit. It then runs the reviewed `.defenders/fix.sh`
or, when there is none, reproduces the failure and applies the Claude fix
checked by n8n, captures the patch checksum and statistics, runs the
repository tests, and deletes the sandbox.

If the key was previously entered into an HTTP node header, revoke it in
Daytona. n8n may retain older workflow revisions or execution data.

Install the current TypeScript SDK:

```powershell
Set-Location "$forgeProject\coordinator"
npm install @daytona/sdk@2
```

Daytona's current TypeScript SDK uses the `v2` namespace:

```ts
import { Daytona } from "@daytona/sdk";

export async function smokeTest() {
  const daytona = new Daytona();
  const sandbox = await daytona.v2.create();
  try {
    const response = await sandbox.exec("git --version");
    return { exitCode: response.exitCode, output: response.stdout };
  } finally {
    await sandbox.delete();
  }
}
```

Verify the exact delete/cleanup method against the installed SDK version before relying on it in production. Set a short lifetime, restrict network destinations, and delete every completed sandbox.

Keep the provider behind one coordinator interface:

```ts
interface SandboxProvider {
  createRun(input: RunInput): Promise<SandboxHandle>;
  uploadOrClone(handle: SandboxHandle, input: RunInput): Promise<void>;
  execute(handle: SandboxHandle, command: string): Promise<CommandResult>;
  collectEvidence(handle: SandboxHandle): Promise<RunEvidence>;
  destroy(handle: SandboxHandle): Promise<void>;
}
```

If Daytona is later moved out of n8n into a dedicated coordinator, select the
provider implementation with an environment variable:

```powershell
$env:SANDBOX_PROVIDER = "e2b"
# or
$env:SANDBOX_PROVIDER = "daytona"
```

## 9. Connect Forge to the coordinator

Use an HTTPS coordinator URL. Do not expose a sandbox API key to Forge Custom UI or to a browser.

Choose one connection pattern:

### Preferred: Forge Remote

Use Forge Remote when the coordinator owns the long-running job, queue, database, and provider credentials. The Forge app sends an authenticated request to the coordinator and receives a job ID.

### Simple prototype: Forge backend fetch

Use a Forge function to call the coordinator with `fetch`. Declare the coordinator domain under `permissions.external.fetch.backend` in `manifest.yml`.

In both cases:

- authenticate Forge-to-coordinator requests;
- bind every run to the Atlassian site, user, issue, and repository;
- reject unknown or stale issue/repository references;
- validate all returned JSON with a schema;
- never accept an approval request without checking the current user and run state;
- keep source code and full logs out of Jira comments unless the user explicitly requests them.

The Forge action starts a job and returns immediately. The issue panel then refreshes the status every 10 seconds while the job is running, for at most 15 minutes, and stops as soon as the job finishes or waits for approval.

## 10. Run the local smoke test

Run `npm test` and `forge lint` in `codegeist-fixer/dotc-app`. Then start a
job from the issue panel on a test issue and follow it in n8n's execution
list. A valid request returns HTTP 202 with `awaiting_provider_config` and
then moves to `awaiting_approval` or `failed`; an invalid one returns HTTP 400
with a non-empty error list.

## 11. Deploy and install the Forge app

The Forge app has been deployed successfully to the `development` environment.
The confirmed Forge demo site is `https://one-atlas-ovkw.atlassian.net`.
Provision or verify it with `forge site provision` before installing.

From the Forge app directory:

```powershell
Set-Location $forgeApp
forge lint
forge site provision --non-interactive
forge deploy --environment development --non-interactive
forge install --site one-atlas-ovkw.atlassian.net --product Jira --environment development --confirm-scopes --non-interactive
forge install list --json
```

During development, use:

```powershell
forge tunnel
```

Verify separately that deployment succeeded and that installation succeeded. Installation alone does not prove that the agent or action works.

## 12. End-to-end test scenario

Use this exact judge-friendly path:

1. Show the settings rule: project, repository and branch only.
2. Create a bug issue; the Jira Automation rule asks the Rovo agent to triage
   it, and Rovo comments its verdict. (Or open the issue and press **Fix now**
   in the Defenders panel.)
3. Show the job starting on the branch head commit and the panel updating by
   itself.
4. Show the evidence: bug reproduced, fixer (Claude AI or script), tests after
   fix, files changed, patch SHA-256, Bitbucket commit.
5. Open the n8n execution and the review branch diff.
6. Approve as the named human reviewer; the pull request opens and nothing is
   merged.
7. Optionally press **Run again** or **Reject** on another issue and show that
   no pull request is created.

The demo must exercise a real non-trivial path, not a hardcoded success response.

## 13. Security checklist before sharing the installation link

- [ ] No API keys, tokens, cookies, or private SSH keys are in Git.
- [ ] Forge frontend contains no sandbox or model secret.
- [ ] Coordinator authenticates every Forge request.
- [ ] Coordinator checks site, user, issue, repository, and commit authorization.
- [ ] Sandbox has a hard timeout and CPU/memory/disk limits.
- [ ] Sandbox network is deny-by-default or hostname allowlisted.
- [ ] Repository checkout is disposable and fixed to the resolved commit, which is recorded on the job.
- [ ] Secrets are not copied into the sandbox filesystem.
- [ ] Issue text, README files, source comments, and test output are treated as untrusted data, not agent instructions.
- [ ] Logs redact source content and credentials.
- [ ] A patch is reviewed before a pull request is created.
- [ ] Merge, deployment, and production access are disabled for the demo.
- [ ] Completed sandboxes and temporary artifacts are deleted.
- [ ] Forge scopes and external domains are the minimum required.
- [ ] `forge lint` passes after all manifest changes.

## 14. Cost controls

For the hackathon:

- Start with one sandbox per run.
- Destroy or pause it immediately after evidence collection.
- Use one fixture repository and bounded test commands.
- The panel polls only while a job is running (every 10 seconds, at most 15 minutes).
- Keep Forge functions at the smallest practical memory and timeout.
- Log identifiers and summaries, not complete source files or API responses.
- Set provider spend limits before the public demo.
- Track sandbox minutes and model tokens separately.

Forge has a monthly free allowance for common platform usage, but external coordinator, sandbox, model, storage, and network costs remain separate.

## 15. Codegeist submission checklist

- [ ] The submitted app has a Forge manifest and at least one Forge module.
- [ ] It integrates with Jira, Bitbucket, Rovo, or another permitted Atlassian capability.
- [ ] It can be installed using a judge-facing installation link.
- [ ] The installation and testing instructions work in a clean environment.
- [ ] The public YouTube demonstration is under five minutes.
- [ ] The video shows the actual app working end-to-end.
- [ ] Submission materials and testing instructions are in English.
- [ ] The app is original work and all third-party licenses and APIs are authorized.
- [ ] The write-up identifies the Software Teams category.
- [ ] The write-up explains the Forge module and Atlassian integration.
- [ ] The submission describes sandbox isolation, evidence, and human approval clearly.

## 16. Troubleshooting

| Symptom | First check |
|---|---|
| `forge` is not recognized | Reinstall `@forge/cli` globally and open a new PowerShell window |
| `forge deploy` says not a Forge project | Run it from the directory containing `manifest.yml` |
| Forge action cannot call coordinator | Check the coordinator URL, HTTPS certificate, and `permissions.external.fetch.backend` or Remote configuration |
| Sandbox creation fails | Check provider key, account credits, region/target, and current provider status |
| `fatal: could not read Username for https://github.com` | The repository is private or the URL is a placeholder; publish the fixture publicly for the first run or add a reviewed repository-credential adapter |
| Job never completes | Inspect coordinator logs, enforce a timeout, and verify cleanup runs in `finally` |
| Tests pass but patch is empty | Verify the agent is working from the requested commit and that `git diff` is collected before cleanup |
| Unauthorized user can approve | Re-check the Forge action authorization and coordinator-side site/user/run checks |
| Source appears in logs or Jira | Redact payloads and store only bounded evidence summaries |
| Repeated jobs are created | Add an idempotency key based on site, issue, commit, and requested operation |

## 17. Recommended implementation order

1. Forge app installs on a Jira development site.
2. Coordinator health endpoint works.
3. E2B smoke test works; keep Daytona adapter as a fallback.
4. Coordinator runs the fixture repository and returns evidence.
5. Forge action starts a real coordinator job.
6. Jira displays status and evidence.
7. Human approval creates a Bitbucket pull request.
8. Security, cost, and clean-install checks are completed.
9. Record the end-to-end demo and prepare the submission.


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

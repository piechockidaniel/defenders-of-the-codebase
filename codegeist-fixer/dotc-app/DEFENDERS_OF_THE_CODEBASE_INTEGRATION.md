# Defenders of The Codebase integration setup

This app submits vulnerability-resolution jobs to an n8n webhook. Forge only
holds the n8n endpoint and webhook bearer secret. It never holds the Daytona
API key and never executes repository code.

## Forge demo site

Use the provisioned Forge demo site for all development and test activity:

```text
https://one-atlas-ovkw.atlassian.net
```

Provision or verify the site with `forge site provision`, then deploy and
install the development app there:

```powershell
forge site provision --non-interactive
forge deploy --environment development --non-interactive
forge install --site one-atlas-ovkw.atlassian.net --product Jira --environment development --confirm-scopes --non-interactive
```

Do not install this development app back onto the former personal Jira site.

## Forge runtime variables

Set these in the Forge `development` environment after the n8n webhook exists:

```text
N8N_WEBHOOK_URL=https://n8n.interklub.biz/webhook/defenders-codebase/resolve
N8N_STATUS_URL=https://n8n.interklub.biz/webhook/defenders-codebase/status
N8N_APPROVAL_URL=https://n8n.interklub.biz/webhook/defenders-codebase/approve
N8N_WEBHOOK_SECRET=<the same secret configured on the n8n webhook>
```

Use the Forge CLI variable mechanism for these values. Do not put them in
`manifest.yml`, `src/index.js`, `.env` files committed to Git, or chat.

For example, from the Forge app directory:

```powershell
forge variables set --environment development N8N_WEBHOOK_URL "https://n8n.interklub.biz/webhook/defenders-codebase/resolve"
forge variables set --environment development N8N_STATUS_URL "https://n8n.interklub.biz/webhook/defenders-codebase/status"
forge variables set --environment development N8N_APPROVAL_URL "https://n8n.interklub.biz/webhook/defenders-codebase/approve"
$secret = Read-Host "Webhook secret" -AsSecureString
# Use the CLI's encrypted stdin mode; do not echo the secret in the command line.
$secretText = [System.Net.NetworkCredential]::new('', $secret).Password
$secretText | forge variables set --environment development --encrypt --read-secret-value N8N_WEBHOOK_SECRET
Remove-Variable secret,secretText
```

This is the current development webhook created for Defenders of The Codebase.
If the n8n instance changes, replace the URL and update the matching
`permissions.external.fetch.backend` entry in `manifest.yml` before deploying.

The three n8n workflows are now published and active for development:

- **Defenders of The Codebase Job Ingress** — `7HOojjFsJ0LqLb7a`
- **Defenders of The Codebase Job Status** — `tFOQLaRhnFEhUuIT`
- **Defenders of The Codebase Job Approval** — `kaysHpNW8aRflYq9`

The provider switch is enabled for the authorized development run. The status
and approval actions use the same bearer secret and the same Forge tenant/account
context as the ingress action. Keep production traffic disabled until the live
Forge action test and Bitbucket write-back review are complete.

## n8n webhook authentication

Each active development workflow uses header authentication on its webhook.
Before testing it through Forge:

1. In n8n, open **Credentials → Create new → Header Auth**.
2. Name it `Defenders of The Codebase Webhook - development`.
3. Set the header name to `authorization`.
4. Set the header value to `Bearer <a long random secret>`.
5. Attach the credential to **Defenders Job Webhook** and save the workflow.
6. Put the same secret, without the `Bearer ` prefix, into the encrypted Forge
   variable `N8N_WEBHOOK_SECRET`.

Keep this credential in n8n's encrypted credential store. Do not put the value
in a Code node, workflow JSON, Git, Jira, Loom, or Daytona.

Attach this credential to the ingress, status, and approval webhook nodes.

## Daytona credential

The current workflow uses the installed Daytona community node, not raw HTTP
Request nodes and not manually entered `Authorization` headers.

1. In n8n, keep the encrypted credential named **Daytona account**.
2. In **Defenders of The Codebase Job Ingress**, confirm that all four Daytona
   nodes use that credential:
   **Create a sandbox**, **Wait for Daytona Running**, **Execute Sandbox Job**,
   and **Delete Daytona Sandbox**.
3. Do not add a manual `Authorization` header to these nodes and do not export
   the credential into workflow JSON, Git, Jira, Loom, or Daytona.
4. The authorized development workflow currently has
   `providerConfigured = true`. Set it back to `false` before any maintenance
   window or credential rotation that has not been smoke-tested.

The execution node runs a shell `command` in the selected sandbox. The command
bootstraps the disposable `node:20-slim` image with `git`, `python3`, and CA
certificates, then checks out the pinned commit, runs `.defenders/fix.sh`, runs
the repository test command, records patch evidence, and deletes the sandbox.

## Bitbucket branch and pull-request write-back

The n8n workflows use the encrypted **HTTP Basic Auth** credential currently
shown as **Unnamed credential** in this n8n project. It is attached only to
these HTTP Request nodes:

- **Create Bitbucket Commit** in **Defenders of The Codebase Job Ingress**;
- **Create Bitbucket Pull Request** in **Defenders of The Codebase Job
  Approval**.

Configure the credential with the Atlassian email as the username and the
Bitbucket/Atlassian API token as the password. n8n generates the Basic
`Authorization` header for the HTTP Request nodes. Verify it against
`GET https://api.bitbucket.org/2.0/user` before enabling write-back.
The current `Bitbucket account` credential is a native Bitbucket trigger
credential and is not used by these HTTP Request nodes. Do not copy the token
into workflow JSON, Code nodes, expressions, Jira, Loom, or Daytona.

A `401` response or Bitbucket's `unauthenticated_identity` response means the
stored credential is not valid; replace it before testing branch creation.

Current verification state (14 December 2026): the workflow graph, Daytona
verification, Bitbucket branch commit, approval gate, and pull-request
write-back have passed a controlled manual smoke test. The live Forge-to-n8n
HTTP path remains a separate verification gate. The workflow never merges the
pull request.

The ingress normalizes a Bitbucket `/src/<branch>` URL to its `.git` clone URL.
After the sandbox verifies a patch, it uploads changed text files and
deletions to a deterministic source branch named `defenders/<requestId>` (or
the explicitly supplied `sourceBranch`). The destination branch defaults to
`main`. The approval webhook creates the pull request only for a valid
`approve` decision and a persisted Bitbucket commit hash. It never calls the
merge endpoint.

The [Bitbucket REST authentication guidance](https://developer.atlassian.com/cloud/bitbucket/rest/)
documents the API-token Basic and OAuth Bearer forms. The [Bitbucket Source
API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source)
accepts the URL-encoded commit body used by the workflow, and the [Pull
Requests API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/)
receives JSON with the source and destination branches. Keep the token inside
the n8n credential; do not inject it into Daytona, Code nodes, expressions, or
repository URLs.

Rotate any older Daytona key that was previously stored in a removed HTTP node.
Use a short-lived development key with only sandbox creation, execution, and
cleanup permissions.

## Atlassian Jira credential for n8n

Create this credential only if an n8n workflow must update Jira or create a
review record. The current Forge ingress workflow does not need it yet.

1. Sign in to the Atlassian account or service account that n8n should use.
2. Open `https://id.atlassian.com/manage-profile/security/api-tokens`.
3. Create a token named `defenders-codebase-n8n-development` with an expiry date.
4. Prefer a service account with access only to the required Jira project.
5. Copy the token immediately; Atlassian does not show it again.
6. In n8n, open **Credentials → Create new → Jira SW Cloud account**.
7. Enter:

   ```text
   Host: https://one-atlas-ovkw.atlassian.net
   Email: <service-account-email>
   API token: <copied-token>
   ```

8. Test and save the credential as `Defenders of The Codebase Jira - development`.
9. Attach it only to the Jira comment/status node or the human-approved PR
   workflow. Do not attach it to the ingress, Loom search, or Daytona workflow.

The credential is stored in n8n's encrypted credential store on the n8n
instance. Do not save it in this repository, Forge variables, Loom, Daytona,
workflow JSON, or Jira issues. Revoke and replace it when it expires or is no
longer needed.

## Optional Loom / ClickHouse knowledge base

Loom is a good fit for a synchronized catalogue of vulnerability signatures,
reviewed fixes, and risky code patterns. Keep it advisory: a Loom hit can add
bounded context to the sandbox job, but it must not override the pinned commit,
the sandbox boundary, tests, or human approval.

The current local Loom service is a WSL deployment bound to
`127.0.0.1:7777`. Its readiness endpoint is:

```text
http://127.0.0.1:7777/v1/health/ready
```

The service is currently healthy, but a live `knowledge.search` probe returns
HTTP 500 because Loom's configured OpenAI embedding backend returns
`429 credit_balance_exhausted`. Treat the KB lookup as disabled until an
embedding provider with available quota is configured; do not make sandbox
execution depend on that provider.

The remote n8n host cannot reach that loopback address. The lookup is wired in
the ingress but remains disabled until Loom is exposed through a separate
authenticated HTTPS endpoint or deployed where the n8n host can reach it.
Never open ClickHouse directly to the Internet.

The n8n ingress now contains an optional Loom stage:

- **Prepare Loom Context** holds a blank `loomEndpoint` configuration value and
  builds the bounded search query;
- **Loom Context Configured?** bypasses the lookup when that value is blank;
- **Lookup Loom Patterns** calls the endpoint with a five-second timeout;
- **Normalize Loom Context** keeps at most five bounded hits and adds them to
  the sandbox finding as advisory context.

To enable it, expose Loom through an authenticated HTTPS endpoint reachable by
the remote n8n host. In **Defenders of The Codebase Job Ingress**, edit the
**Prepare Loom Context** Code node and replace the blank `loomEndpoint` value
with that HTTPS base URL, then publish the workflow. Do not use
`127.0.0.1:7777` there: that address is local to the WSL machine, not the n8n
host. Do not expose ClickHouse directly or put credentials in the node code.

The lookup contract is a POST to `/v1/knowledge.search` with a body like:

```json
{
  "org": "cloud-test",
  "namespace": "defenders-codebase",
  "query": "unsafe query construction",
  "top_k": 5,
  "search_mode": "hybrid",
  "collapse_sections": true
}
```

Only store normalized pattern metadata, remediation guidance, provenance, and
bounded excerpts. Do not sync full private repositories or credentials into
the knowledge base. The lookup is already placed after sandbox readiness and
before sandbox command construction. HTTP errors, network errors, an empty
result, and a blank endpoint all fall through without blocking patch execution
or cleanup. Loom content is treated as untrusted advisory data and cannot
change the pinned commit, the reviewed `.defenders/fix.sh`, tests, Bitbucket
write-back, or human approval decision.

## Job contract

The Forge action sends JSON similar to:

```json
{
  "cloudId": "trusted-from-forge-context",
  "accountId": "trusted-from-forge-context",
  "issueKey": "SEC-123",
  "repository": "https://github.com/example/project",
  "commitSha": "0123456789abcdef0123456789abcdef01234567",
  "finding": "User-controlled SQL is concatenated into a query.",
  "severity": "high",
  "filePath": "src/db.js",
  "line": "42",
  "idempotencyKey": "sha256-derived-key",
  "requestId": "defenders-derived-request-id",
  "issueContext": {
    "issueKey": "SEC-123",
    "issueId": "10001",
    "projectKey": "SEC"
  },
  "source": "forge-rovo-agent"
}
```

n8n should use `idempotencyKey` for deduplication and treat `cloudId`,
`accountId`, and `issueContext` as authorization inputs—not as values supplied
by the language model. The action derives `requestId` deterministically so a
retry does not create a second job.

n8n should return:

```json
{
  "jobId": "job-uuid",
  "status": "queued"
}
```

The n8n workflow must pass only the repository reference and commit to the
sandbox. It should not accept arbitrary source archives from the Forge action.

## Sandboxed patch-runner contract

The Daytona branch is intentionally conservative: a successful checkout or a
passing baseline test is not treated as a fix. The pinned repository must carry
a reviewed repair runner at:

```text
.defenders/fix.sh
```

n8n invokes it through `bash` with one argument: the path to a temporary
`finding.txt` file.
The runner may edit only the checked-out worktree and must leave the proposed
change as a normal Git diff. The workflow then:

1. rejects repositories without the reviewed runner;
2. runs `git diff --check`;
3. creates a non-empty binary-safe patch and records its SHA-256 and byte size;
4. runs the repository's reviewed `.defenders/test.sh`, `npm test`, or
   `python -m pytest` command;
5. moves the job to `awaiting_approval` only when the patch exists, the
   checksum is present, tests pass, and sandbox cleanup succeeds.

The `patch_sha256` and `patch_bytes` fields are stored with the durable job
record. The patch runner is not a license to run arbitrary commands supplied by
the language model: it is a reviewed, repository-pinned fixture entry point
executed inside the disposable sandbox. A missing runner produces a failed job
with an explicit configuration message.

## Project rules and Rovo triage

Nothing about a customer's repositories is hardcoded in the app. A Jira
administrator opens **Jira settings → Apps → Defenders of the Codebase
settings** and adds one rule per project: project key, repository (HTTPS) and
branch (default `main`). Rules are kept in Forge storage under `config:rules`,
and every read and write re-checks the Jira `ADMINISTER` permission.

Gates live in Jira Automation: a rule such as "Work item created, issue type
is Bug → Use agent: Defenders of The Codebase → Triage {{issue.key}} and start
a fix if it is fixable" asks the Rovo agent to triage. The agent reads the
issue with `get-issue-context` and calls `triage-and-fix` with its
classification. Forge validates it, comments the verdict on the issue and, if
the issue is fixable with confidence of at least 0.6, starts one job per issue
on the head of the configured branch. Agent input can only set the
classification and the finding; the repository and branch always come from
the rule.

Until the orchestrator resolves branch heads itself (Forge variable
`N8N_RESOLVES_HEAD=true`), Forge resolves the head through the public
Bitbucket API, which works only for public repositories. Otherwise it
comments that the head could not be resolved and starts nothing.

The issue panel shows the triage, the job status and evidence, Approve and
Reject while the job awaits approval, and Fix now for a person to start a job
directly. The app comments on the issue at each step and once per status
change seen by the panel.

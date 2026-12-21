# Selling Defenders of the Codebase on the Atlassian Marketplace

Status: prepared, not active. The app shared with Codegeist judges stays free
and unlicensed until judging ends, because a Forge app with licensing in its
manifest, or one submitted to the Marketplace, can no longer be shared by
installation link.

## What is already in the code (branch `licensing`)

- `src/license.js`: one license check used by every path that starts, reads
  or approves a job (`submitJob`, `lookupJob`, `approveResolveJob`, the Rovo
  actions `triage-and-fix` and `resolve-vulnerability`).
- Enforcement is controlled by the Forge variable `ENFORCE_LICENSE`:
  - not set or `false` (default): never blocks;
  - `true`: only an active Marketplace license is accepted (`license.active`,
    or the deprecated `license.isActive`). A missing license counts as
    unlicensed. Forge sends a license object only for paid apps in
    production.
- Unlicensed users see "Defenders of the Codebase needs an active
  subscription. Ask your Jira admin to subscribe in Admin Hub." in the issue
  panel and on the settings page, and the Rovo actions refuse with the same
  text. Fix now is hidden.
- Tests: `test/license.test.js` (active, inactive, missing license, with the
  switch on and off).

## Turning it on (after judging)

1. Decide between two app IDs:
   - **Same app:** add to `manifest.yml` under `app:`

     ```yaml
     licensing:
       enabled: true
     ```

     Installation links stop working for this app.
   - **Separate paid app (recommended while a free demo is still needed):**
     `forge register` a copy named "Defenders of the Codebase", add
     `licensing.enabled: true` there, and keep this app for demos.
2. `forge variables set -e production ENFORCE_LICENSE true`
3. Test before listing, on development:
   `forge variables set -e development ENFORCE_LICENSE true`, deploy, then
   `forge install --upgrade --site <site> --product Jira -e development --license inactive`
   (panel shows the subscription message) and `--license active` (works
   normally). Set the variable back to `false` afterwards.
4. `forge deploy -e production`.

## Marketplace listing checklist

- **Partner account:** create a Marketplace partner (vendor) profile at
  https://marketplace.atlassian.com/manage, with payment and tax details.
- **Distribution:** set the app to "Sharing" in the developer console, then
  submit it for listing from the console.
- **Pricing:** paid via Atlassian, per-user tiers following Jira's user tiers,
  with a free trial (default 30 days). Atlassian bills customers and pays the
  partner after its revenue share.
- **Listing content:** name, tagline, highlights with screenshots (panel with
  evidence, settings page, Rovo triage comment, pull request), a demo video,
  documentation link (GitHub README), support contact, EULA and privacy
  policy URLs.
- **Security and privacy questionnaire:** answer for the data flow below.
- **Runs on Atlassian:** the app is not eligible (it calls a remote
  orchestrator and sends data out). That is allowed; the listing simply
  does not carry the badge.

## Data flow to declare

| Destination | What is sent | Why |
| --- | --- | --- |
| n8n orchestrator (`n8n.interklub.biz`, operated by the vendor) | Jira site ID and account ID of the requester, issue key, issue summary (as the finding), project rule (repository URL, branch), job IDs, approve/reject decisions | Run and track jobs |
| Bitbucket Cloud (via the orchestrator's credential) | Reads the repository archive at the tested commit; writes a review branch `defenders/<requestId>` and, on approval, a pull request | Reproduce and deliver the fix |
| Daytona (sandbox provider) | The repository archive and the finding, inside a throwaway sandbox that is deleted after each run | Reproduce, fix and test in isolation |
| Anthropic API (only when the repo has no `.defenders/fix.sh`) | The finding, the failing test log and up to about 120 KB of repository source files | Write the fix |

Not sent anywhere: Jira issue descriptions and comments (only the summary is
used as the finding), user emails, attachments. Stored in Forge storage:
project rules, the last job per issue (job ID, status, commit, approver
account ID and time), the Rovo triage result. Personal data: Atlassian
account IDs only (job owner, approver), so the app declares that it stores
personal data and must handle the Personal Data Reporting API.

## DPA and policies

- Publish a privacy policy and EULA that name the subprocessors: the
  orchestrator host, Daytona, Anthropic and Atlassian (Bitbucket).
- Offer a data processing addendum (DPA) to customers; list the same
  subprocessors and their regions, retention (sandboxes deleted after each
  run; orchestrator job records kept for audit, with a stated retention
  period), and breach notification terms.
- Check each subprocessor's own DPA terms (Daytona, Anthropic commercial
  terms) before listing.

## Scope justifications

| Scope or egress | Justification |
| --- | --- |
| `read:jira-work` | Read the issue summary and type to triage and to use as the finding |
| `write:jira-work` | Post progress comments (job started, awaiting approval, approved, rejected, failed) |
| `storage:app` | Store project rules, job records and triage results |
| Remote `n8n.interklub.biz` | The orchestrator that runs sandboxes and talks to Bitbucket |
| `api.bitbucket.org` | Fallback to resolve a branch head when the orchestrator does not; can be removed once `N8N_RESOLVES_HEAD=true` is permanent |

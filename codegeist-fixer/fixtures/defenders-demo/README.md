# Defenders of The Codebase demo fixture

This repository is intentionally vulnerable: `src/query.js` concatenates a
user-controlled value into SQL. The test describes the secure parameterized
contract and fails against the baseline.

The reviewed `.defenders/fix.sh` entry point is what the Daytona workflow runs
inside the sandbox. It accepts the temporary finding-file path, verifies the
expected finding, applies a deterministic repair, and leaves a normal Git
diff. The reviewed `.defenders/test.sh` then checks the secure contract without
requiring a preinstalled package manager. The workflow computes the patch
SHA-256 and requires human approval before any downstream write-back.

For a remote demo, publish this directory as a separate repository and point
a project rule at it (repository URL and branch). The orchestrator resolves the
branch head itself; nobody enters a commit.

To demonstrate the AI fixer, create a branch without `.defenders/fix.sh` (for
example `ai-fixer-test`) and point the rule at that branch. The sandbox then
reproduces the failing test, Claude writes the fix, and `.defenders/test.sh`
must pass before the job waits for approval. Do not put real customer code or
secrets in this fixture.

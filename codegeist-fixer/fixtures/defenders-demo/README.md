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

For a remote demo, publish this directory as a separate repository and submit
its immutable commit SHA to the Forge action. Do not put real customer code or
secrets in this fixture.

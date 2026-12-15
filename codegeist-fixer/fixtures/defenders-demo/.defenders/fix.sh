#!/usr/bin/env bash
set -eu

finding_file="${1:?finding file is required}"

# This fixture runner is intentionally deterministic. In a real repository,
# this entry point can call the reviewed project-specific repair engine, but
# the n8n workflow never accepts an arbitrary command from the model.
grep -q "unsafe query construction" "$finding_file"

python3 - "$finding_file" <<'PY'
from pathlib import Path
import sys

path = Path("src/query.js")
before = path.read_text()
vulnerable = "  return `SELECT id, email FROM users WHERE id = '${userId}'`;"
fixed = "\n".join([
    "  return {",
    "    text: 'SELECT id, email FROM users WHERE id = $1',",
    "    values: [userId],",
    "  };",
])

if vulnerable not in before:
    raise SystemExit("Expected vulnerable query implementation was not found.")

path.write_text(before.replace(vulnerable, fixed))
PY

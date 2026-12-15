#!/usr/bin/env bash
set -eu

grep -Fq "text: 'SELECT id, email FROM users WHERE id = \$1'" src/query.js
grep -Fq "values: [userId]" src/query.js
if grep -Fq 'return `SELECT' src/query.js; then
  printf '%s\n' 'VULNERABLE_QUERY_REMAINS=1'
  exit 1
fi
printf '%s\n' 'DEFENDERS_FIXTURE_TESTS_OK=1'

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUserQuery } from '../src/query.js';

test('builds a parameterized user query', () => {
  const query = buildUserQuery("42' OR '1'='1");

  assert.deepEqual(query, {
    text: 'SELECT id, email FROM users WHERE id = $1',
    values: ["42' OR '1'='1"],
  });
});

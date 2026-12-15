/**
 * Deliberately vulnerable baseline for the Defenders of The Codebase demo.
 * The repair runner replaces this implementation with a parameterized query.
 */
export function buildUserQuery(userId) {
  return `SELECT id, email FROM users WHERE id = '${userId}'`;
}

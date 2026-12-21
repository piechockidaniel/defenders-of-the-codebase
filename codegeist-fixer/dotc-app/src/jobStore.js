// Remembers the latest job per Jira issue so the issue panel can show it.
// Storage is best effort: a failure here must never break a job.
let store = {
  async get(key) {
    const { kvs } = await import('@forge/kvs');
    return kvs.get(key);
  },
  async set(key, value) {
    const { kvs } = await import('@forge/kvs');
    return kvs.set(key, value);
  },
};

export function setJobStoreForTests(replacement) {
  store = replacement;
}

export async function kvGet(key) {
  return store.get(key);
}

export async function kvSet(key, value) {
  return store.set(key, value);
}

export function jobKey(issueKey) {
  return `job:${String(issueKey).toUpperCase()}`;
}

export async function saveJob(issueKey, job) {
  try {
    await store.set(jobKey(issueKey), job);
    return true;
  } catch (error) {
    console.warn('Could not save job for the issue panel', error?.message);
    return false;
  }
}

export async function loadJob(issueKey) {
  return store.get(jobKey(issueKey));
}

// Browser-side calls to the ClearAir server. Every call has a timeout and
// turns failures into Error objects with a readable message.

const TIMEOUT_MS = 100000; // the server may retry the AI service with backoff

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<unknown>} the parsed JSON body; callers narrow it
 */
async function request(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  /** @type {{message?: string}|null} */
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* handled below */
  }
  if (!response.ok) {
    throw new Error(data?.message ?? 'Something went wrong. Please try again.');
  }
  return data;
}

/** @returns {Promise<import('/shared/types.js').ConfigResponse>} */
export async function fetchConfig() {
  try {
    return /** @type {import('/shared/types.js').ConfigResponse} */ (await request('/api/config'));
  } catch {
    return { aiEnabled: false };
  }
}

/**
 * POST /api/plan with { city | lat+lon | aqi, profile, notes?, useAi? }.
 * @param {Record<string, unknown>} payload
 * @returns {Promise<import('/shared/types.js').PlanResponse>}
 */
export function fetchPlan(payload) {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
  return /** @type {Promise<import('/shared/types.js').PlanResponse>} */ (request('/api/plan', init));
}

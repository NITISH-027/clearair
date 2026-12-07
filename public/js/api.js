// Browser-side calls to the ClearAir server. Every call has a timeout and
// turns failures into Error objects with a readable message.

const TIMEOUT_MS = 100000; // the server may retry the AI service with backoff

/**
 * Parse a JSON object from a fetch Response, or return null on non-JSON/non-object bodies.
 * @param {Response} response
 * @returns {Promise<Record<string, unknown>|null>}
 */
async function parseJsonObject(response) {
  try {
    const data = await response.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? /** @type {Record<string, unknown>} */ (data) : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Record<string, unknown>>} the parsed JSON object; callers narrow it
 */
async function request(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const obj = await parseJsonObject(response);
  if (!response.ok) {
    const msg = typeof obj?.message === 'string' ? obj.message : 'Something went wrong. Please try again.';
    throw new Error(msg);
  }
  if (!obj) {
    throw new Error('Unexpected response from server.');
  }
  return obj;
}

/** @returns {Promise<import('/shared/types.js').ConfigResponse>} */
export async function fetchConfig() {
  try {
    const data = await request('/api/config');
    return { aiEnabled: data.aiEnabled === true };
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
  return /** @type {Promise<import('/shared/types.js').PlanResponse>} */ (/** @type {unknown} */ (request('/api/plan', init)));
}

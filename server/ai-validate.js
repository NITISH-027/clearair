/**
 * Parsing and strict validation of the model's answer. Model output is
 * untrusted: unknown keys are dropped, text is cleaned and bounded.
 */
import { cleanModelText } from '../shared/sanitize.js';
import { isPlainObject } from '../shared/util.js';
import { PLAN_LIMITS, STEP_CATEGORY, STEP_WHEN } from './ai-config.js';
import { AiError } from './errors.js';

/** @typedef {import('../shared/types.js').AiStep} AiStep */
/** @typedef {{ok: true, value: {summary: string, steps: AiStep[]}, errors: string[]} | {ok: false, errors: string[]}} AiPlanCheck */

const FENCE_START = /^```(?:json)?\s*/i;
const FENCE = '```';
const TRAILING_COMMA = /,\s*([}\]])/g;

/**
 * Remove a closing code fence and the whitespace before it.
 * @param {string} text
 * @returns {string}
 */
function stripClosingFence(text) {
  return text.endsWith(FENCE) ? text.slice(0, -FENCE.length).trimEnd() : text;
}

/**
 * Candidate JSON strings: the text itself, the outermost braces, and that slice without trailing commas.
 * @param {string} text
 * @returns {string[]}
 */
function jsonCandidates(text) {
  const unfenced = stripClosingFence(text.trim().replace(FENCE_START, ''));
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return [unfenced];
  }
  const slice = unfenced.slice(start, end + 1);
  return [unfenced, slice, slice.replace(TRAILING_COMMA, '$1')];
}

/**
 * @param {string} candidate
 * @returns {Record<string, unknown>|null} a parsed plain object, or null
 */
function tryParseObject(candidate) {
  try {
    const parsed = JSON.parse(candidate);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Parse model output, recovering from code fences, surrounding prose and trailing commas.
 * @param {unknown} text
 * @returns {Record<string, unknown>}
 */
export function parseModelJson(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new AiError('invalid_output');
  }
  for (const candidate of jsonCandidates(text)) {
    const parsed = tryParseObject(candidate);
    if (parsed) {
      return parsed;
    }
  }
  throw new AiError('invalid_output');
}

/**
 * @param {unknown} value
 * @param {{min: number, max: number}} limits
 * @returns {string|null} cleaned text, or null when too short
 */
function cleanField(value, limits) {
  const text = cleanModelText(value, limits.max);
  return text.length >= limits.min ? text : null;
}

/**
 * @param {readonly string[]} allowed
 * @param {unknown} value
 * @returns {string|null} the value when allowed, else null
 */
const enumField = (allowed, value) => (typeof value === 'string' && allowed.includes(value) ? value : null);

/**
 * Collect validation error strings for one step.
 * @param {{title: string|null, action: string|null, why: string|null, when: string|null, category: string|null}} fields
 * @param {number} index
 * @returns {string[]}
 */
function stepErrors({ title, action, why, when, category }, index) {
  /** @type {string[]} */
  const errors = [];
  if (!title || !action || !why) {
    errors.push(`step ${index} text invalid`);
  }
  if (!when) {
    errors.push(`step ${index} when invalid`);
  }
  if (!category) {
    errors.push(`step ${index} category invalid`);
  }
  return errors;
}

/**
 * Validate one step. Returns the cleaned step or validation errors.
 * @param {unknown} raw
 * @param {number} index
 * @returns {{step?: AiStep, errors: string[]}}
 */
function validateStep(raw, index) {
  if (!isPlainObject(raw)) {
    return { errors: [`step ${index} is not an object`] };
  }
  const title = cleanField(raw.title, PLAN_LIMITS.title);
  const action = cleanField(raw.action, PLAN_LIMITS.action);
  const why = cleanField(raw.why, PLAN_LIMITS.why);
  const when = enumField(STEP_WHEN, raw.when);
  const category = enumField(STEP_CATEGORY, raw.category);
  const errors = stepErrors({ title, action, why, when, category }, index);
  if (!title || !action || !why || !when || !category) {
    return { errors };
  }
  return { step: { title, action, why, when, category }, errors };
}

/**
 * Strictly validate a parsed model plan.
 * @param {unknown} input
 * @returns {AiPlanCheck}
 */
export function validateAiPlan(input) {
  if (!isPlainObject(input)) {
    return { ok: false, errors: ['Plan must be an object.'] };
  }
  /** @type {string[]} */
  const errors = [];
  const summary = cleanField(input.summary, PLAN_LIMITS.summary);
  if (!summary) {
    errors.push('summary missing or too short');
  }
  if (!Array.isArray(input.steps) || input.steps.length < PLAN_LIMITS.minSteps) {
    errors.push(`need at least ${PLAN_LIMITS.minSteps} steps`);
    return { ok: false, errors };
  }
  const checked = input.steps.slice(0, PLAN_LIMITS.maxSteps).map(validateStep);
  errors.push(...checked.flatMap((c) => c.errors));
  const steps = checked.flatMap((c) => (c.step ? [c.step] : []));
  if (errors.length > 0 || !summary) {
    return { ok: false, errors };
  }
  return { ok: true, value: { summary, steps }, errors };
}

/**
 * @param {import('../shared/types.js').GeminiPart} part
 * @returns {string}
 */
const textOf = (part) => (typeof part?.text === 'string' ? part.text : '');

/**
 * @param {import('../shared/types.js').GeminiResponse|null|undefined} data
 * @returns {import('../shared/types.js').GeminiCandidate|undefined} the first candidate, if any
 */
const firstCandidate = (data) => data?.candidates?.[0];

/**
 * @param {import('../shared/types.js').GeminiResponse|null|undefined} data
 * @returns {import('../shared/types.js').GeminiPart[]|null} the first candidate's parts, or null when blocked or missing
 */
function candidateParts(data) {
  const candidate = firstCandidate(data);
  if (!candidate || data?.promptFeedback?.blockReason) {
    return null;
  }
  const parts = candidate.content?.parts;
  return Array.isArray(parts) ? parts : null;
}

/**
 * Pull the text out of a Gemini response; empty when blocked or malformed.
 * @param {import('../shared/types.js').GeminiResponse|null|undefined} data a parsed Gemini reply
 * @returns {string}
 */
export function extractText(data) {
  const parts = candidateParts(data);
  return parts ? parts.map(textOf).join('') : '';
}

/**
 * Rule-based action catalogue. Each action says when it applies to a profile
 * and air situation, what to do and why it helps.
 */
import { CARE_ACTIONS } from './actions/care.js';
import { INDOOR_ACTIONS } from './actions/indoor.js';
import { ROUTINE_ACTIONS } from './actions/routine.js';
import { SWAPS_ACTIONS } from './actions/swaps.js';

/**
 * @typedef {object} ActionDef
 * @property {string} id
 * @property {string} section
 * @property {string} [flag] exposure what-if flag this action maps to
 * @property {(c: import('./types.js').PlanContext) => boolean} applies
 * @property {string} title
 * @property {(c: import('./types.js').PlanContext) => string} action
 * @property {string} why
 * @property {string} [note]
 */

export const SECTIONS = Object.freeze([
  { id: 'routine', title: 'Your day, step by step' },
  { id: 'indoor', title: 'Clean air at home' },
  { id: 'swaps', title: 'Lower-emission swaps' },
  { id: 'care', title: 'Looking after sensitive family members' },
]);

/** @type {ActionDef[]} */
export const ACTIONS = [...ROUTINE_ACTIONS, ...INDOOR_ACTIONS, ...SWAPS_ACTIONS, ...CARE_ACTIONS];

/**
 * Static explainer panel describing the exposure model and its sources.
 * Coefficients are imported from shared/constants.js so the docs stay synced with the model.
 */
import { BREATHING, HOME, KITCHEN, MASK } from '/shared/constants.js';
import { el } from './dom.js';

const PERCENT_SCALE = 100;
const OSHA_HALF_MASK_APF = 10;

/**
 * Steady-state kitchen concentration increment for a cooking fuel (ug/m3).
 * @param {number} emission
 * @returns {number}
 */
function kitchenConc(emission) {
  return Math.round(emission / (KITCHEN.volume * (KITCHEN.airChanges.normal + HOME.deposition)));
}

/** Build the collapsible "How the numbers are calculated" panel. */
export function renderMethod() {
  /** @param {string} text */
  const code = (text) => el('pre', { text });
  const fanFactor = Math.round(KITCHEN.airChanges.fan / KITCHEN.airChanges.normal);
  const purifierPct = Math.round(HOME.purifierCoverage * PERCENT_SCALE);
  return el('details', { class: 'panel method' }, [
    el('summary', { text: 'How the numbers are calculated' }),
    el('p', {
      text: 'Inhaled PM2.5 per day is the sum, over each place you spend time, of concentration x breathing rate x hours (US EPA Exposure Factors Handbook; Klepeis et al. 2001).',
    }),
    code('dose = sum( C_i x V_i x t_i )   in ug/day'),
    el('p', {
      text: "Indoor air uses a single-room mass balance (Riley et al. 2002; Chen and Zhao 2011). P is how much leaks through the walls, a is air changes per hour, k is particle settling, CADR is the purifier's clean air delivery rate and V is the room volume.",
    }),
    code('C_in = (P x a x C_out + S / V) / (a + k + CADR / V)'),
    el('ul', {}, [
      el('li', {
        text: `Windows open a = ${HOME.airChanges.open.toFixed(1)} per hour, closed a = ${HOME.airChanges.closed}. P = ${HOME.penetration}, k = ${HOME.deposition} per hour, room ${HOME.roomVolume} m3. Purifier covers ${purifierPct}% of indoor time.`,
      }),
      el('li', {
        text: `Breathing rates in m3 per hour: sleep ${BREATHING.sleep}, rest ${BREATHING.rest}, light ${BREATHING.light.toFixed(1)}, hard exercise ${BREATHING.moderate.toFixed(1)}.`,
      }),
      el('li', {
        text: `Cooking sits in a ${KITCHEN.volume} m3 kitchen for ${KITCHEN.cookingHours} hours. Wood, dung and coal add about ${kitchenConc(KITCHEN.emission.biomass)} ug/m3, gas about ${kitchenConc(KITCHEN.emission.lpg)}, induction about ${kitchenConc(KITCHEN.emission.induction)}. An exhaust fan multiplies air exchange by ${fanFactor}.`,
      }),
      el('li', {
        text: `A fitted N95 uses a protection factor of ${MASK.assignedProtectionFactor}, half of the OSHA value of ${OSHA_HALF_MASK_APF} for half-mask respirators, because most people do not get a perfect seal.`,
      }),
      el('li', {
        text: 'AQI follows the US EPA PM2.5 breakpoints (2024). Every constant is an assumption taken from the ranges in these sources, so use the result to compare choices, not as a measurement.',
      }),
    ]),
  ]);
}

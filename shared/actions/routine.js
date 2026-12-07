/**
 * Routine actions: when and how to move, exercise and run errands.
 */
import { LEVEL, MODES } from '../constants.js';

const OPEN_MODES = Object.entries(MODES)
  .filter(([, m]) => m.open)
  .map(([k]) => k);

/** @type {import('../actions.js').ActionDef[]} */
export const ROUTINE_ACTIONS = [
  {
    id: 'exercise-indoors',
    section: 'routine',
    flag: 'exerciseIndoors',
    applies: (c) => c.profile.exercise.outdoorHours > 0 && c.level >= LEVEL.UNHEALTHY,
    title: 'Move your workout indoors today',
    action: (c) =>
      `Do your ${c.profile.exercise.outdoorHours} h of exercise indoors, with windows closed. Yoga, a home circuit or stairs all work.`,
    why: 'You breathe two to three times more air when you exercise, so hard outdoor exercise on a smoggy day pulls the most fine particles deep into your lungs.',
  },
  {
    id: 'shift-exercise',
    section: 'routine',
    flag: 'shiftExercise',
    applies: (c) => c.profile.exercise.outdoorHours > 0 && c.level === LEVEL.SENSITIVE && Boolean(c.bestWindow),
    title: 'Exercise in the cleanest window',
    action: (c) =>
      `Take your outdoor exercise between ${c.bestWindow?.label ?? 'the cleanest hours'}, the cleanest two hours in today's forecast, and keep it light.`,
    why: 'Pollution changes hour by hour. Moving the same exercise to the lowest-PM2.5 hours cuts what you inhale without giving anything up.',
  },
  {
    id: 'wear-mask',
    section: 'routine',
    flag: 'mask',
    applies: (c) => c.profile.commute.hours > 0 && OPEN_MODES.includes(c.profile.commute.mode) && c.level >= LEVEL.SENSITIVE,
    title: 'Wear a fitted N95 or FFP2 on your commute',
    action: () => 'Wear a well-fitted N95, FFP2 or KN95 for the whole trip. Cloth and surgical masks do little against PM2.5.',
    why: 'Fine particles are the main smog risk. A sealed N95 filters most of them. A loose mask or a beard gap lets air bypass the filter.',
  },
  {
    id: 'off-peak-outdoors',
    section: 'routine',
    applies: (c) => c.level >= LEVEL.UNHEALTHY,
    title: 'Avoid early morning and late evening outdoors',
    action: () => "Postpone walks, errands and kids' outdoor time away from dawn and after sunset where you can.",
    why: 'In winter, cold air near the ground traps smoke and exhaust, so levels often peak at night and just after sunrise before the air warms and mixes.',
    note: 'Check the forecast hours above, because local weather can change this pattern.',
  },
  {
    id: 'best-window-errands',
    section: 'routine',
    applies: (c) => c.level >= LEVEL.SENSITIVE && Boolean(c.bestWindow),
    title: 'Bundle outdoor errands into the cleanest window',
    action: (c) => {
      const label = c.bestWindow?.label ?? 'the cleanest hours';
      const pm = c.bestWindow?.pm25 ?? Math.round(c.pm25);
      return `Do shopping, school runs and other outdoor tasks between ${label} (forecast PM2.5 about ${pm} ug/m3).`;
    },
    why: 'One trip in a cleaner window beats several trips at a bad hour, with no change to what you get done.',
    note: 'Forecast data is a model estimate, so check again before heading out.',
  },
  {
    id: 'car-recirculate',
    section: 'routine',
    applies: (c) => c.profile.commute.mode === 'car' && c.level >= LEVEL.SENSITIVE,
    title: 'Keep car windows up and set air to recirculate',
    action: () =>
      'Close windows, switch the AC to recirculate in heavy traffic, and replace the cabin filter if it is more than a year old.',
    why: 'A closed cabin with a clean filter keeps out much of the roadside smoke and exhaust you would otherwise breathe in a jam.',
  },
  {
    id: 'recheck-evening',
    section: 'routine',
    applies: (c) => c.level >= LEVEL.SENSITIVE,
    title: 'Re-check the AQI before evening plans',
    action: () => "Look at the reading again around 4 PM. Decide on evening walks and kids' play from that, not the morning number.",
    why: 'Smog can climb sharply after sunset. A second look takes one minute and avoids a bad surprise.',
  },
];

/**
 * Care actions for children, older adults, asthma and pregnancy.
 */
import { LEVEL } from '../constants.js';

/** @type {import('../actions.js').ActionDef[]} */
export const CARE_ACTIONS = [
  {
    id: 'care-children',
    section: 'care',
    applies: (c) => c.profile.household.children && c.level >= LEVEL.SENSITIVE,
    title: "Keep children's outdoor play short and indoors-first",
    action: () => 'Move sports and play indoors or to the cleanest window. Ask the school to hold outdoor assembly and sports on bad days.',
    why: 'Children breathe more air for their size and their lungs are still developing, so the same smog affects them more.',
  },
  {
    id: 'care-elderly',
    section: 'care',
    applies: (c) => c.profile.household.elderly && c.level >= LEVEL.SENSITIVE,
    title: 'Keep older family members indoors on bad days',
    action: () => 'Postpone morning walks, keep medicines stocked, and watch for breathlessness, chest tightness or dizziness.',
    why: 'Fine particles strain the heart and lungs, and risk rises with age and existing conditions.',
  },
  {
    id: 'care-respiratory',
    section: 'care',
    applies: (c) => c.profile.household.respiratory && c.level >= LEVEL.SENSITIVE,
    title: 'Follow your asthma or lung action plan',
    action: () =>
      'Keep your reliever inhaler with you, take controller medicine as prescribed, and call your doctor if symptoms get worse.',
    why: 'Smog is a common trigger for flare-ups. Having the plan ready matters more than guessing in the moment.',
  },
  {
    id: 'care-pregnancy',
    section: 'care',
    applies: (c) => c.profile.household.pregnant && c.level >= LEVEL.SENSITIVE,
    title: 'Limit outdoor time and talk to your doctor if worried',
    action: () => 'Keep outdoor trips short, wear a fitted N95 when you must go out, and mention smog exposure at your next check-up.',
    why: 'Air pollution exposure during pregnancy is linked to poorer birth outcomes, so it is worth cutting where you can.',
  },
];

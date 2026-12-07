/**
 * Indoor-air actions: windows, purifier, cooking and smoke at home.
 */
import { LEVEL } from '../constants.js';

/** @type {import('../actions.js').ActionDef[]} */
export const INDOOR_ACTIONS = [
  {
    id: 'close-windows',
    section: 'indoor',
    flag: 'windowsClosed',
    applies: (c) => c.profile.home.windows === 'open' && c.level >= LEVEL.SENSITIVE,
    title: 'Keep windows and doors closed',
    action: () => 'Close windows, and seal obvious gaps with door strips or a damp towel.',
    why: 'Fewer air exchanges means fewer outdoor particles drift in, and indoor particles settle out faster than they are replaced. Your home becomes a shelter instead of an extension of the street.',
  },
  {
    id: 'get-purifier',
    section: 'indoor',
    flag: 'purifier',
    applies: (c) => !c.profile.home.purifier && c.level >= LEVEL.UNHEALTHY,
    title: 'Run a HEPA purifier in your main room',
    action: () =>
      'Use a HEPA purifier sized for the room (a CADR of at least 5 air changes per hour: room volume in m3 x 5), or build a low-cost box fan plus MERV 13 filter unit. Keep the door shut.',
    why: "A purifier adds a clean-air term (CADR divided by room volume) to the room's air balance. At 5 air changes an hour it removes most particles that leak in, so the room where you spend the most hours stays much cleaner.",
  },
  {
    id: 'use-purifier',
    section: 'indoor',
    applies: (c) => c.profile.home.purifier && c.level >= LEVEL.SENSITIVE,
    title: 'Keep your purifier running in the room you use most',
    action: () => 'Run it continuously on a medium setting, close the door, and check that the filter is not past its life.',
    why: 'A clogged filter quietly stops working. A steady, medium run keeps particle levels low without the noise of high speed.',
  },
  {
    id: 'cleaner-cooking',
    section: 'indoor',
    flag: 'cleanCooking',
    applies: (c) => c.profile.home.cooking === 'biomass',
    title: 'Move cooking off wood, dung or coal',
    action: () =>
      'Switch to LPG or an induction cooktop. Until you can, cook near an open door or vent and keep children out of the kitchen.',
    why: 'Burning biomass indoors produces very high PM2.5 right where you breathe it. WHO reports it as one of the largest sources of household air pollution.',
  },
  {
    id: 'cooking-vent',
    section: 'indoor',
    flag: 'cookingVent',
    applies: (c) => c.profile.home.cooking === 'lpg' && c.level >= LEVEL.SENSITIVE,
    title: 'Use the exhaust fan while cooking',
    action: () =>
      'Run the chimney or exhaust fan during cooking and for 10 minutes after. Keep the kitchen door shut so fumes stay out of other rooms.',
    why: 'Gas and frying release fine particles. Pulling them out at the source stops them mixing into the air everyone breathes.',
  },
  {
    id: 'no-indoor-smoke',
    section: 'indoor',
    applies: (c) => c.level >= LEVEL.SENSITIVE,
    title: "Skip incense, coils and candles; wet-mop, don't sweep",
    action: () =>
      'Avoid burning incense, mosquito coils and scented candles. Clean with a damp cloth or mop, or a HEPA vacuum, instead of dry sweeping.',
    why: 'Smoke and stirred-up dust add to the particles you are already trying to keep out.',
  },
  {
    id: 'air-out-best-window',
    section: 'indoor',
    applies: (c) => c.level >= LEVEL.SENSITIVE && Boolean(c.bestWindow) && c.level <= LEVEL.UNHEALTHY,
    title: 'Air the house out once, in the cleanest window',
    action: (c) => `Open windows for about 10 minutes between ${c.bestWindow?.label ?? 'the cleanest hours'}, then close them again.`,
    why: 'Stale indoor air also builds up. One short airing in the best hours refreshes the house at the lowest cost.',
  },
];

/**
 * Lower-emission swaps: transit, induction cooking, burning and idling.
 */

/** @type {import('../actions.js').ActionDef[]} */
export const SWAPS_ACTIONS = [
  {
    id: 'swap-transit',
    section: 'swaps',
    applies: (c) => ['car', 'twowheeler'].includes(c.profile.commute.mode),
    title: 'Swap some trips to metro, bus or a shared ride',
    action: () => 'Take the metro or bus, or share a ride, on two or three days a week.',
    why: 'Every vehicle off the road means less exhaust adding to the same winter haze. Note: on a very smoggy day, a closed car can expose you a little less than a bus stop, so pair this with a mask.',
  },
  {
    id: 'swap-induction',
    section: 'swaps',
    applies: (c) => ['lpg', 'biomass'].includes(c.profile.home.cooking),
    title: 'Move toward an induction cooktop',
    action: () => 'Replace one burner or add a single induction plate for daily cooking such as tea, rice and reheating.',
    why: 'It removes combustion particles and gases from your kitchen, and cuts emissions when the grid mix is cleaner than the fuel you burn.',
  },
  {
    id: 'no-burning',
    section: 'swaps',
    applies: () => true,
    title: 'Never burn leaves, trash or crackers; report open burning',
    action: () =>
      'Compost garden waste, take trash to collection points, skip firecrackers, and report open burning to your local civic helpline.',
    why: 'Open burning is a major short-term smog source in winter, and a small fire near a home puts particles straight into your street.',
  },
  {
    id: 'no-idling',
    section: 'swaps',
    applies: (c) => c.profile.commute.mode === 'car' || c.profile.commute.mode === 'twowheeler',
    title: 'Switch the engine off when you wait',
    action: () => 'Turn the engine off at long signals, level crossings and while waiting for someone.',
    why: 'An idling engine emits exhaust while going nowhere. Over a city, thousands of waiting engines add up.',
  },
];

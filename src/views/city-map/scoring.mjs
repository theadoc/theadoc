// How a placement scores. All thresholds are first guesses, kept here so they
// can be tuned after user tests. Replay re-scores the stored distance, so
// changing a band re-grades the history on the next load.

/** Points for a perfect placement; a round of ten is out of ten times this. */
export const MAX_POINTS = 1000;
/** Distance at which points fall to 1/e of the maximum, GeoGuessr-style. */
export const FALLOFF_KM = 1000;

/**
 * Distance bands, best first: below `km` a placement earns the learning event
 * score (easy, good, hard, again) and colour.
 * @type {{ km: number, score: -2 | -1 | 1 | 2, color: string, name: string }[]}
 */
export const BANDS = [
  { km: 75, score: 2, color: '#7b4fb8', name: 'spot on' },
  { km: 250, score: 1, color: '#2f7a3e', name: 'close' },
  { km: 750, score: -1, color: '#c4681a', name: 'roughly' },
  { km: Infinity, score: -2, color: '#b3343f', name: 'far off' },
];

/** @param {number} km */
export const points = km => Math.round(MAX_POINTS * Math.exp(-Math.max(0, km) / FALLOFF_KM));

/** @param {number} km */
export const band = km => /** @type {typeof BANDS[number]} */ (BANDS.find(b => km < b.km));

/** Distance for display, rounded to tens of km. @param {number} km */
export const formatKm = km => km < 10 ? '<10 km' : `${(Math.round(km / 10) * 10).toLocaleString('en')} km`;

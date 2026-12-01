/**
 * @template {{ id: string }} T
 * @param {string[]} learners
 * @param {T[]} packs
 * @param {string[]} preferences
 */
export function translationChoices(learners, packs, preferences) {
  const options = packs.filter(pack => learners.some(code => pack.id === `tatoeba-gloss-${code}`));
  const selected = preferences.find(id => options.some(option => option.id === id)) ?? options[0]?.id;
  return { options, selected };
}

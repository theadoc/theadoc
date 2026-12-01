export function viewFragment(exercises, anchor, preferences = {}) {
  const choice = new URLSearchParams();
  for (const [key, value] of Object.entries(preferences)) {
    if (key.startsWith('slot:') && typeof value === 'string') choice.set(key.slice(5), value);
  }
  const linked = exercises.find(exercise => anchor === '#' + exercise.anchor);
  if (linked?.dataset) choice.set(linked.dataset.slot, linked.dataset.id);
  return choice.size ? '#' + choice : '';
}

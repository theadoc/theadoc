const day = 86_400_000;
const prefix = 'vizint/tag/';
export const tagSignals = ['practiced', 'struggled', 'interested'];
export const normalizeTag = value => value.normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ');
export const expiredTag = (sample, now) => sample.at < now - 30 * day;
export const tagKey = ({ source, tag, signal }) => prefix + JSON.stringify([source, normalizeTag(tag), signal]);
export const isTagKey = key => key.startsWith(prefix);

export function tagSamples(source, tags, signal, weight, at) {
  if (!tagSignals.includes(signal) || !Number.isFinite(weight) || weight <= 0 || weight > 1
    || !Array.isArray(tags) || tags.length > 32
    || tags.some(tag => typeof tag !== 'string' || tag.length > 160 || !normalizeTag(tag))) return [];
  return [...new Map(tags.map(tag => [normalizeTag(tag), { source, tag: tag.trim(), signal, weight, at }])).values()];
}

export function compareSamples(a, b) {
  return b.at - a.at || b.weight - a.weight || a.tag.localeCompare(b.tag, 'en');
}

export function rankTags(samples, source, signal, limit, now = Date.now()) {
  if (!tagSignals.includes(signal) || !Number.isInteger(limit) || limit < 1) return [];
  const latest = new Map();
  for (const sample of samples) {
    if (sample.source === source || sample.signal !== signal || expiredTag(sample, now)) continue;
    const key = tagKey(sample);
    const previous = latest.get(key);
    if (!previous || compareSamples(sample, previous) < 0) latest.set(key, sample);
  }
  const ranked = [...latest.values()].map(({ tag, weight, at }) => ({
    tag, score: weight * 2 ** (-Math.max(0, now - at) / (7 * day)),
  })).sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag, 'en'));
  const seen = new Set();
  return ranked.filter(({ tag }) => {
    const key = normalizeTag(tag);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, Math.min(50, limit));
}

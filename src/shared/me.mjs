// The learner page: what the learner did lately across all views, read from
// their signals (see doc/signals.md). Topics show as bubbles sized by recent
// effort; every other namespace lists the things most often gotten wrong.
import { clearOpened, clearSignals, readOpened, readSignals } from './storage.mjs';
import { summarize } from './signals.mjs';
import { tagSlug } from './tags.mjs';

const svgNS = 'http://www.w3.org/2000/svg';
const status = document.querySelector('#me-status');
const topicsSection = document.querySelector('#me-topics');
const bubbles = document.querySelector('#me-bubbles');
const lists = document.querySelector('#me-lists');
const clear = document.querySelector('#me-clear');

/** @param {Element} node @param {Record<string, string>} attributes @param {string} [text] */
function fill(node, attributes, text) {
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}
const element = (tag, attributes = {}, text) => fill(document.createElement(tag), attributes, text);
const svgElement = (tag, attributes = {}, text) => fill(document.createElementNS(svgNS, tag), attributes, text);

/**
 * Places circles of the given radii without overlap, largest in the middle,
 * each new one at the first free spot along a spiral.
 * @param {number[]} radii @returns {{ x: number, y: number, r: number }[]}
 */
export function packCircles(radii) {
  const placed = [];
  for (const r of radii) {
    let spot = { x: 0, y: 0, r };
    for (let step = 0; placed.length && step < 20_000; step++) {
      const angle = step * 0.35;
      const distance = 2 * step * 0.35;
      spot = { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, r };
      if (placed.every(other => Math.hypot(other.x - spot.x, other.y - spot.y) >= other.r + r + 3)) break;
    }
    placed.push(spot);
  }
  return placed;
}

/** @param {import('./signals.mjs').Summary[]} topics */
function drawBubbles(topics) {
  const shown = topics.slice(0, 30);
  const most = shown[0]?.effort ?? 1;
  const radii = shown.map(topic => 18 + 52 * Math.sqrt(topic.effort / most));
  const circles = packCircles(radii);
  const pad = 4;
  const minX = Math.min(...circles.map(c => c.x - c.r)) - pad;
  const maxX = Math.max(...circles.map(c => c.x + c.r)) + pad;
  const minY = Math.min(...circles.map(c => c.y - c.r)) - pad;
  const maxY = Math.max(...circles.map(c => c.y + c.r)) + pad;
  const svg = svgElement('svg', { viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`, role: 'img',
    'aria-label': `Topics by recent activity: ${shown.map(t => t.label).join(', ')}`, class: 'mx-auto block w-full max-w-2xl' });
  shown.forEach((topic, i) => {
    const { x, y, r } = circles[i];
    const link = svgElement('a', { href: `../tags/${tagSlug(topic.label)}/` });
    link.append(svgElement('title', {}, `${topic.label}: from ${topic.sources.join(', ')}`));
    link.append(svgElement('circle', { cx: String(x), cy: String(y), r: String(r), class: 'fill-primary/15 stroke-primary/40 hover:fill-primary/30' }));
    // Font size so the label fits inside the bubble.
    const size = Math.max(8, Math.min(15, r / 3.2, (1.7 * r) / (topic.label.length * 0.58)));
    const text = svgElement('text', { x: String(x), y: String(y + size / 3), 'text-anchor': 'middle',
      'font-size': String(size), class: 'fill-current', 'pointer-events': 'none' }, topic.label);
    link.append(text);
    svg.append(link);
  });
  bubbles.replaceChildren(svg);
}

/**
 * One section per namespace: the things most often gotten wrong lately.
 * @param {string} ns @param {import('./signals.mjs').Summary[]} items @param {any} info
 */
function drawList(ns, items, info) {
  const struggled = items.filter(item => item.meanScore !== null && item.count >= 2 && item.meanScore < 0.8)
    .sort((a, b) => (a.meanScore ?? 0) - (b.meanScore ?? 0) || b.effort - a.effort).slice(0, 15);
  const section = element('section', { class: 'mt-10' });
  section.append(element('h2', { class: 'text-xl font-semibold' }, info?.title || ns));
  if (!struggled.length) {
    section.append(element('p', { class: 'mt-2' }, `${items.length} practised lately, nothing that keeps going wrong.`));
    return section;
  }
  section.append(element('p', { class: 'mt-2' }, 'You keep getting these wrong:'));
  const list = element('ul', { class: 'mt-2 grid gap-1' });
  for (const item of struggled) {
    const row = element('li', { class: 'grid grid-cols-[minmax(0,1fr)_8rem_5rem] items-center gap-3' });
    row.append(element('span', { class: 'truncate font-medium', title: `${item.ref} · from ${item.sources.join(', ')}` }, item.label));
    const right = Math.round((item.meanScore ?? 0) * 100);
    row.append(element('progress', { class: 'progress progress-error w-full', value: String(100 - right), max: '100',
      'aria-label': `${item.label}: ${right}% right` }));
    row.append(element('span', { class: 'text-right text-sm tabular-nums' }, `${right}% right`));
    list.append(row);
  }
  section.append(list);
  return section;
}

async function show() {
  let buckets = [];
  try {
    buckets = await readSignals();
  } catch {
    status.textContent = 'Could not read your recent activity.';
    return;
  }
  const graph = await fetch('../signals.json').then(response => response.json()).catch(() => ({ namespaces: [] }));
  const info = new Map(graph.namespaces.map(item => [item.ns, item]));
  const summaries = summarize(buckets);
  if (!summaries.length) {
    status.textContent = 'Nothing yet. What you do in the activities shows up here.';
    // Opened views alone still fill the front page's recent row.
    clear.hidden = !(await readOpened().catch(() => [])).length;
    return;
  }
  status.textContent = 'Recent activity counts most; older activity fades over about a week.';
  const byNamespace = Map.groupBy(summaries, summary => summary.ns);
  const topics = byNamespace.get('topic') ?? [];
  topicsSection.hidden = !topics.length;
  if (topics.length) drawBubbles(topics);
  lists.replaceChildren(...[...byNamespace].filter(([ns]) => ns !== 'topic')
    .sort(([a], [b]) => a.localeCompare(b)).map(([ns, items]) => drawList(ns, items, info.get(ns))));
  clear.hidden = false;
}

clear.addEventListener('click', async () => {
  if (!confirm('Forget all recent activity, including which activities you opened lately? Your progress in each activity stays.')) return;
  try {
    await Promise.all([clearSignals(), clearOpened()]);
    location.reload();
  } catch {
    status.textContent = 'Could not clear your recent activity.';
  }
});

void show();

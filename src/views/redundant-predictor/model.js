/**
 * The students, the fitted plane and the numbers every tab shares.
 * x₁ is hours studied, x₂ cups of coffee, y the exam score, all centred near 0 and unitless.
 */

/** @typedef {{ x1: number[], z: number[], y: number[] }} Sample */

/** Half the side of the box the 3D scene lives in: x₁, x₂ and y all run from −R to R. */
export const R = 4;
/** Students per class. */
export const N = 24;
/** Scores follow TRUE_B0 + TRUE_B1·hours + noise: coffee never matters on its own. */
export const TRUE_B0 = 0.4;
export const TRUE_B1 = 0.7;
/** b₁ and b₂ run from LOW to LOW + SPAN in the ring plot and the error bowl. */
export const LOW = -1.25;
export const SPAN = 3.5;
/** Extra squared error at the top of the tilt charts, and of the error bowl. */
export const TOP = 80;
export const BOWL_TOP = 240;
/** Colours of the two eigenvectors: the wide spread and the thin spread. */
export const WIDE = '#0c8599';
export const THIN = '#c2255c';
export const COLORS = [WIDE, THIN];

/** @param {number[]} values */
const mean = values => values.reduce((a, v) => a + v, 0) / values.length;
/** Roughly normal noise. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;

/**
 * A class: hours, an independent z scaled like the hours (so r·hours + s·z with r² + s² = 1 has the hours' spread
 * and correlation r), and scores.
 * @returns {Sample}
 */
export function sample() {
  const x1 = Array.from({ length: N }, () => -3 + 6 * Math.random());
  const m1 = mean(x1);
  const c1 = x1.map(v => v - m1);
  const ss1 = c1.reduce((a, v) => a + v * v, 0);
  const raw = x1.map(() => gauss());
  const mr = mean(raw);
  const projection = raw.reduce((a, v, i) => a + (v - mr) * c1[i], 0) / ss1;
  const orthogonal = raw.map((v, i) => v - mr - projection * c1[i]);
  const scale = Math.sqrt(ss1 / orthogonal.reduce((a, v) => a + v * v, 0));
  return { x1, z: orthogonal.map(v => v * scale), y: x1.map(v => TRUE_B0 + TRUE_B1 * v + 0.75 * gauss()) };
}

/** Cups of coffee, given the share `u` of their variance that hours do not explain. @param {Sample} data @param {number} u */
export function cups({ x1, z }, u) {
  const r = Math.sqrt(1 - u);
  const s = Math.sqrt(u);
  return x1.map((v, i) => r * v + s * z[i]);
}

/**
 * G, the centered sums of squares and products of hours and cups, its eigenvalues and eigenvectors, and the
 * least-squares b₁, b₂. The spread of the students along a unit direction v is vᵀGv; the eigenvectors are the
 * directions where it is largest and smallest, and the eigenvalues are those spreads. A zero eigenvalue makes a whole
 * line fit best: take its point nearest (0, 0), as a pseudo-inverse does.
 * @param {number[]} x1 @param {number[]} x2 @param {number[]} y
 */
export function analyse(x1, x2, y) {
  const m1 = mean(x1), m2 = mean(x2), my = mean(y);
  let a = 0, b = 0, d = 0, c1 = 0, c2 = 0;
  for (let i = 0; i < x1.length; i++) {
    const u = x1[i] - m1, v = x2[i] - m2, w = y[i] - my;
    a += u * u; b += u * v; d += v * v; c1 += u * w; c2 += v * w;
  }
  const half = (a + d) / 2;
  const root = Math.sqrt(((a - d) / 2) ** 2 + b * b);
  const eigen = [half + root, Math.max(0, half - root)];
  let v1 = Math.abs(b) > 1e-12 ? [eigen[0] - d, b] : a >= d ? [1, 0] : [0, 1];
  const length = Math.hypot(v1[0], v1[1]) * (v1[0] < 0 ? -1 : 1);
  v1 = [v1[0] / length, v1[1] / length];
  const axes = [v1, [-v1[1], v1[0]]];
  const flat = eigen[1] <= 1e-9 * eigen[0];
  let best = [0, 0];
  axes.forEach((v, i) => {
    if (i === 1 && flat) return;
    const k = (v[0] * c1 + v[1] * c2) / eigen[i];
    best = [best[0] + k * v[0], best[1] + k * v[1]];
  });
  return { means: [m1, m2, my], gram: [a, b, d], eigen, axes, best, flat };
}

/** @typedef {ReturnType<typeof analyse>} Fit */

const first = sample();
const firstCups = cups(first, 0);

/** What every tab shows: the class, its fit, and the b₁, b₂ the learner chose (b₀ always follows as the best intercept). */
export const store = {
  data: first,
  x2: firstCups,
  fit: analyse(first.x1, firstCups, first.y),
  coefficients: [0, 0],
};

/** Squared error above the best fit at b₁, b₂. @param {number} b1 @param {number} b2 */
export function extra(b1, b2) {
  const [a, b, d] = store.fit.gram;
  const u = b1 - store.fit.best[0], v = b2 - store.fit.best[1];
  return Math.max(0, a * u * u + 2 * b * u * v + d * v * v);
}

/** The best b₀ for the chosen b₁, b₂. */
export function intercept() {
  const { means } = store.fit;
  return means[2] - store.coefficients[0] * means[0] - store.coefficients[1] * means[1];
}

/** The smallest squared error any plane reaches. */
export function minimum() {
  const { fit, data, x2 } = store;
  const [b1, b2] = fit.best;
  const b0 = fit.means[2] - b1 * fit.means[0] - b2 * fit.means[1];
  return data.y.reduce((sum, v, i) => sum + (v - b0 - b1 * data.x1[i] - b2 * x2[i]) ** 2, 0);
}

/** How far the chosen coefficients sit from the best fit along each eigenvector. */
export function offsets() {
  const { fit, coefficients } = store;
  return fit.axes.map(v => (coefficients[0] - fit.best[0]) * v[0] + (coefficients[1] - fit.best[1]) * v[1]);
}

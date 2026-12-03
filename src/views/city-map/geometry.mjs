// Points on the sphere for choosing and framing a round. Distances come
// from theadoc/globe.

/** @typedef {[number, number]} LonLat */

/** The spherical mean of points: the normalised mean of their unit vectors. @param {LonLat[]} points @returns {LonLat} */
export function meanPoint(points) {
  const rad = Math.PI / 180;
  let x = 0, y = 0, z = 0;
  for (const [lon, lat] of points) {
    x += Math.cos(lat * rad) * Math.cos(lon * rad);
    y += Math.cos(lat * rad) * Math.sin(lon * rad);
    z += Math.sin(lat * rad);
  }
  return [Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad];
}

/** n points spread evenly over the sphere (a Fibonacci lattice). @param {number} n @returns {LonLat[]} */
export function spherePoints(n) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i) => {
    const z = 1 - (2 * i + 1) / n;
    const lon = ((i * golden * 180 / Math.PI) % 360 + 540) % 360 - 180;
    return /** @type {LonLat} */ ([lon, Math.asin(z) * 180 / Math.PI]);
  });
}

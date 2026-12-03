// Distances on the globe. Views are self-contained, so this repeats the
// great-circle helper of the history map.

export const EARTH_KM = 6371;

/** @typedef {[number, number]} LonLat */

/** Central angle between two points, in radians. @param {LonLat} a @param {LonLat} b */
export function angle([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Great-circle distance in km. @param {LonLat} a @param {LonLat} b */
export const distanceKm = (a, b) => angle(a, b) * EARTH_KM;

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

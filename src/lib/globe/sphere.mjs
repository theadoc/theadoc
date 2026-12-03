// Distances on the sphere, in the same units for every globe view.

export const EARTH_KM = 6371;

/** Central angle between two [lon, lat] points, in radians. @param {number[]} a @param {number[]} b */
export function angle([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Great-circle distance in km. @param {number[]} a @param {number[]} b */
export const distanceKm = (a, b) => angle(a, b) * EARTH_KM;

// Globe views share these, imported as `theadoc/globe`: great-circle
// distances, and the physical base map (land, lakes, rivers) drawn in a canvas.

export { angle, distanceKm, EARTH_KM } from './sphere.mjs';
export { createBaseMap } from './base-map.mjs';
export { pointInRing, pointInRings, regionScore, regionScoreText, ringsOverlap } from './region-score.mjs';
export { captureStroke } from './stroke.mjs';

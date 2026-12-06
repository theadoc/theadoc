// Choice-card pictures: SVG path data on a 48 × 48 canvas.

const vietnamese = [
  { path: 'M8 36 Q21 40 39 34', color: '#cf2727' },
  { path: 'M24 7 L27.5 15 L36 16 L29.5 22 L31 31 L24 26.5 L16 31 L18 22 L12 16 L21 15 Z', color: '#cf9300' },
];

const italian = [
  { path: 'M13 11 Q10 23 13 37', color: '#008a50' },
  { path: 'M24 12 Q22 25 24 36', color: 'var(--theadoc-white-stroke)' },
  { path: 'M35 10 Q37 22 34 36', color: '#cc2a3d' },
];
const german = [
  { path: 'M9 13 Q23 10 38 13', color: '#202020' },
  { path: 'M8 24 Q25 21 40 24', color: '#d00' },
  { path: 'M10 35 Q24 32 38 35', color: '#cf9300' },
];

// Pictures of a language, by ISO 639-3 code, for datasets in that language
// (their manifest's meta.language) that bring no drawing of their own.
/** @type {Record<string, import('./illustrated-choice.js').ChoiceStroke[]>} */
const languageDrawings = {
  vie: vietnamese,
  ita: italian,
  arz: [
    { path: 'M9 13 Q24 10 39 13', color: '#ce1126' },
    { path: 'M8 24 Q13 22 17 24 M31 24 Q36 22 40 24', color: 'var(--theadoc-white-stroke)' },
    { path: 'M20 24 L21 20 L24 23 L27 20 L28 24 M24 23 V28', color: '#b67a15' },
    { path: 'M9 35 Q24 32 39 35', color: '#202020' },
  ],
  eng: [
    { path: 'M10 11 L17 18 M31 30 L38 37 M37 10 L31 17 M17 31 L10 37', color: '#23478c' },
    { path: 'M24 8 Q22 22 24 40 M8 24 Q25 26 40 23', color: '#c8102e' },
    { path: 'M29 9 L28 19 M29 29 L28 39 M9 19 L19 20 M29 19 L39 18', color: 'var(--theadoc-white-stroke)' },
  ],
  deu: german,
  apc: [
    { path: 'M9 13 Q24 10 39 13', color: '#202020' },
    { path: 'M8 24 Q25 21 40 24', color: 'var(--theadoc-white-stroke)' },
    { path: 'M9 35 Q24 32 39 35', color: '#007a3d' },
    { path: 'M7 8 L19 24 L7 40', color: '#ce1126' },
  ],
  fra: [
    { path: 'M12 12 Q15 23 12 36', color: '#244c98' },
    { path: 'M24 11 Q24 24 23 37', color: 'var(--theadoc-white-stroke)' },
    { path: 'M35 11 Q33 22 36 36', color: '#cf243f' },
  ],
  arb: [
    { path: 'M9 24 Q9 31 16 31 H29 Q33 31 33 25 V13 M17 30 Q17 20 24 20 Q29 22 25 27 L19 29 M38 12 V30 M11 17 L14 16', color: '#14744a' },
  ],
  tur: [
    { path: 'M27 12 C16 6 8 15 8 24 C8 34 18 42 27 35 C17 34 14 29 14 24 C14 18 20 13 27 12 Z M33 16 L35 21 L40 21 L36 24 L38 29 L33 26 L29 29 L30 24 L26 21 L31 21 Z', color: '#ce1733' },
  ],
  cmn: [
    { path: 'M9 31 Q24 29 39 31 M10 37 Q23 39 37 36', color: '#de2910' },
    { path: 'M17 8 L19 13 L25 13 L21 17 L22 23 L17 20 L12 23 L13 17 L9 13 L15 13 Z M30 12 L33 10 M31 18 L35 18 M29 23 L32 25', color: '#cf9300' },
  ],
};

/**
 * A dataset as a choice card. Its manifest gives the picture (`drawing`), or
 * its language does (`meta.language`); a language dataset is named by its
 * language (`meta.name`) rather than by its title.
 * @param {{ id: string, title: string, name?: string, language?: string, drawing?: string | import('./illustrated-choice.js').ChoiceStroke[] }} option
 */
export function datasetChoice(option) {
  const { id } = option;
  const drawing = option.drawing ?? (option.language ? languageDrawings[option.language] : undefined);
  return { id, title: option.name ?? option.title, drawing: drawing ?? 'M11 12 H37 V36 H11 Z M16 19 H32 M16 24 H32 M16 29 H27' };
}

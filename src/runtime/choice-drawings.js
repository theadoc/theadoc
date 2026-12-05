// SVG path data on a 48 × 48 canvas.
/** @type {Record<string, string>} */
export const choiceDrawings = {
  'world-countries': 'M24 7 A17 17 0 1 1 24 41 A17 17 0 1 1 24 7 M8 24 H40 M24 7 C13 15 13 33 24 41 C35 33 35 15 24 7 M11 15 Q24 21 37 15 M11 33 Q24 27 37 33',
  'africa-countries': 'M15 9 L25 8 L30 13 L33 14 L36 22 L41 21 L35 29 L33 36 L26 41 L22 32 V25 L13 24 L9 18 Z M38 34 L36 39',
  'mongol-empire': 'M9 35 H39 M12 35 V29 L24 17 L36 29 V35 M9 29 H39 M20 35 V29 M28 35 V29 M24 17 V9 Q31 6 36 10',
  hanse: 'M8 29 H40 L34 36 H15 Z M23 29 V10 L12 25 H23 M27 13 L36 25 H27 M8 40 Q12 37 16 40 T24 40 T32 40 T40 40',
  'india-colonial': 'M7 30 H27 L23 36 H11 Z M17 30 V12 L25 26 H17 M17 15 L11 26 H17 M6 41 Q10 38 14 41 T22 41 T30 41 M32 40 V20 H40 V40 M30 40 H42 M32 24 H40 M36 20 V15',
  'history-of-computing': 'M12 9 H36 Q39 9 39 12 V29 Q39 32 36 32 H12 Q9 32 9 29 V12 Q9 9 12 9 Z M14 14 H34 V26 H14 Z M24 32 V39 M16 39 H32',
};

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

/** @type {Record<string, import('./illustrated-choice.js').ChoiceStroke[]>} */
const languageDrawings = {
  'tatoeba-vie': vietnamese,
  'vie-fpt-speech': vietnamese,
  'tatoeba-ita': italian,
  'tatoeba-arz': [
    { path: 'M9 13 Q24 10 39 13', color: '#ce1126' },
    { path: 'M8 24 Q13 22 17 24 M31 24 Q36 22 40 24', color: 'var(--theadoc-white-stroke)' },
    { path: 'M20 24 L21 20 L24 23 L27 20 L28 24 M24 23 V28', color: '#b67a15' },
    { path: 'M9 35 Q24 32 39 35', color: '#202020' },
  ],
  'tatoeba-gloss-eng': [
    { path: 'M10 11 L17 18 M31 30 L38 37 M37 10 L31 17 M17 31 L10 37', color: '#23478c' },
    { path: 'M24 8 Q22 22 24 40 M8 24 Q25 26 40 23', color: '#c8102e' },
    { path: 'M29 9 L28 19 M29 29 L28 39 M9 19 L19 20 M29 19 L39 18', color: 'var(--theadoc-white-stroke)' },
  ],
  'tatoeba-gloss-deu': german,
  'photo-vie': vietnamese,
  'photo-ita': italian,
  'photo-deu': german,
  'photo-apc': [
    { path: 'M9 13 Q24 10 39 13', color: '#202020' },
    { path: 'M8 24 Q25 21 40 24', color: 'var(--theadoc-white-stroke)' },
    { path: 'M9 35 Q24 32 39 35', color: '#007a3d' },
    { path: 'M7 8 L19 24 L7 40', color: '#ce1126' },
  ],
  'tprboard-vie': vietnamese,
  'tprboard-ita': italian,
  'tprboard-deu': german,
  'tprboard-fra': [
    { path: 'M12 12 Q15 23 12 36', color: '#244c98' },
    { path: 'M24 11 Q24 24 23 37', color: 'var(--theadoc-white-stroke)' },
    { path: 'M35 11 Q33 22 36 36', color: '#cf243f' },
  ],
  'tprboard-arb': [
    { path: 'M9 24 Q9 31 16 31 H29 Q33 31 33 25 V13 M17 30 Q17 20 24 20 Q29 22 25 27 L19 29 M38 12 V30 M11 17 L14 16', color: '#14744a' },
  ],
  'tprboard-tur': [
    { path: 'M27 12 C16 6 8 15 8 24 C8 34 18 42 27 35 C17 34 14 29 14 24 C14 18 20 13 27 12 Z M33 16 L35 21 L40 21 L36 24 L38 29 L33 26 L29 29 L30 24 L26 21 L31 21 Z', color: '#ce1733' },
  ],
  'cmn-aishell-speech': [
    { path: 'M9 31 Q24 29 39 31 M10 37 Q23 39 37 36', color: '#de2910' },
    { path: 'M17 8 L19 13 L25 13 L21 17 L22 23 L17 20 L12 23 L13 17 L9 13 L15 13 Z M30 12 L33 10 M31 18 L35 18 M29 23 L32 25', color: '#cf9300' },
  ],
};

/** @type {Record<string, string>} */
const choiceTitles = {
  'tatoeba-vie': 'Vietnamese',
  'tatoeba-ita': 'Italian',
  'tatoeba-arz': 'Egyptian Arabic',
  'tatoeba-gloss-eng': 'English',
  'tatoeba-gloss-deu': 'German',
  'photo-vie': 'Vietnamese',
  'photo-ita': 'Italian',
  'photo-deu': 'German',
  'photo-apc': 'Levantine Arabic',
};

/** @param {{id: string, title: string}} option */
export function datasetChoice(option) {
  const { id } = option;
  const title = choiceTitles[id] ?? option.title;
  return { id, title, drawing: languageDrawings[id] ?? choiceDrawings[id] ?? 'M11 12 H37 V36 H11 Z M16 19 H32 M16 24 H32 M16 29 H27' };
}

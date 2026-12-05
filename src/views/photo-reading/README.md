# Photo reading

The learner sees a photo and one simple sentence about it in the language they're learning, and rates how much they understood: Missed it, Partly, Got it or Easy (keys 1–4). There is no translation; the photo is the help. Every rating moves on to a sentence about another photo.

## Choosing the next sentence

`picker.mjs` picks at random among the sentences on other photos than the current one that were not read in this language in the last 14 days. A photo seen recently can come back with a sentence not yet read. When every sentence was read recently, it takes the one read longest ago. Each sentence's weight is 1 plus how much other views saw the learner struggle with its words (`query` on `<lang>-word`, summed over the sentence's distinct words).

## Progress and signals

Each grade appends `{ language, photo, sentence, grade, words }` to progress. `sentence` is the sentence's index among its photo's sentences. The scoped state `card` keeps the current photo and sentence for Resume.

Each grade reports the view's topics and every word of the sentence as `<lang>-word:<lemma>`, all scored grade / 3. Italian and Vietnamese use the same lemmas as Sentence reading, so the two views see each other's words.

## Data

`photo-scenes` holds the photos; `photo-<lang>` holds `sentences.json`: `[{ photo, text, words }]`. Both are built by `scripts/photo-sentences` (see its README).

# Standalone check: Sentence reading expects German for Egyptian Arabic

`npm run check:standalone` fails in "sentence reading shows instructions in
setup, stages the pair, and offers Resume":

```
+ 'tatoeba-gloss-eng'
- 'tatoeba-gloss-deu'
```

## Cause

The check expects each language's default translation
(`scripts/check-standalone.mjs`, around line 285):

```js
for (const [id, translation] of [['tatoeba-ita', 'eng'], ['tatoeba-vie', 'eng'], ['tatoeba-arz', 'deu']]) {
```

Commit 17ecd1b ("Sentence reading: English and German translations for every
language") gave `tatoeba-arz` `learners: ["eng", "deu"]`, so the view now
picks English first, like the other languages. The check still has the old
default.

## Next steps

- Confirm English is the intended default for Egyptian Arabic, then change
  the expectation to `['tatoeba-arz', 'eng']`.
- If German was meant, reorder `learners` in the arz pack instead
  (`scripts/tatoeba` writes it) and keep the check.

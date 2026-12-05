# Photo sentences

Builds the datasets of the Photo reading view (`src/views/photo-reading`): `photo-scenes` (the photos) and `photo-deu`, `photo-apc`, `photo-ita` and `photo-vie` (simple sentences about each photo, per language).

## Steps

```bash
cd scripts/photo-sentences
python3 resize.py ~/path/to/unsplash-downloads          # -> src/datasets/photo-scenes (1280 px WebP, photos.json)
python3 describe.py                                     # -> out/<photo id>.json, only photos without output
uv run --project ../tatoeba/core python pack.py         # -> src/datasets/photo-<lang>
cd ../.. && npm run signals:graph
```

- `resize.py` names each photo by its Unsplash ID, taken from the download's file name. It skips photos that already exist.
- `describe.py` runs `claude -p` once per photo on the Claude Code login, not an API key: about 16 s per photo with sonnet. `--force`, `--level`, `-n` and `--model` change what is written. The prompt is in `prompt.md`; the languages are `LANGUAGES` in `describe.py` and `pack.py`.
- `pack.py` lemmatizes German and Italian with the Stanza adapter and Vietnamese with the underthesea adapter from `scripts/tatoeba/adapters`, and normalizes them with the Tatoeba flemma rules. `ita-word:` and `vie-word:` refs therefore have the same values as in the Tatoeba datasets. Levantine Arabic has no adapter: Claude writes its lemmas in `describe.py`. German needs Stanza's `de` model once: `uv run --project ../tatoeba/adapters/stanza python -c "import stanza; stanza.download('de')"`.

## Known limits

- The sentences are AI output and nobody has reviewed them. Levantine in particular may lean towards Modern Standard Arabic words.
- Each language describes the photo in its own words, so the sentences are not translations of each other.
- Vietnamese is pinned to northern vocabulary in the prompt. Levantine is not pinned to one variety.

"""Stanza adapter: tokens, lemmas and UPOS for languages with a good Stanza model.

  version --lang it
  parse --lang it --input sentences.parquet --out DIR     (sid, text) -> DIR/chunk-*.parquet
  words --lang it --input words.parquet --out FILE        (sid, text) one word each -> (sid, lemma, upos)

Chunks that already exist are skipped, so an interrupted run resumes.
"""

import argparse
import logging
import warnings
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

CHUNK = 20000
PROCESSORS = "tokenize,mwt,pos,lemma"


def pipeline(lang: str, **options):
    import stanza
    return stanza.Pipeline(lang, processors=PROCESSORS, verbose=False, use_gpu=True, download_method="reuse_resources",
                           tokenize_batch_size=2048, pos_batch_size=8192, lemma_batch_size=8192,
                           pos_batch_maximum_tokens=1000, **options)


def version(lang: str) -> str:
    import stanza
    return f"stanza {stanza.__version__} {lang} {PROCESSORS} default"


def parse(lang: str, source: Path, out: Path) -> None:
    import stanza
    rows = pq.read_table(source).to_pylist()
    nlp = None
    for start in range(0, len(rows), CHUNK):
        path = out / f"chunk-{start // CHUNK:05d}.parquet"
        if path.exists():
            continue
        nlp = nlp or pipeline(lang)
        batch = rows[start:start + CHUNK]
        docs = nlp([stanza.Document([], text=row["text"]) for row in batch])
        cols = {k: [] for k in ("sid", "idx", "form", "lemma", "upos", "start", "end")}
        for row, doc in zip(batch, docs):
            words = [w for s in doc.sentences for w in s.words]
            for idx, w in enumerate(words):
                # A multi-word token, such as "del" = di + il, gives each word the token's span.
                token = w.parent
                for key, value in zip(cols, (row["sid"], idx, w.text, w.lemma or w.text, w.upos,
                                             token.start_char, token.end_char)):
                    cols[key].append(value)
        pq.write_table(pa.table(cols), path)
        print(f"{path.name}: {start + len(batch)}/{len(rows)}", flush=True)


def words(lang: str, source: Path, out: Path) -> None:
    rows = pq.read_table(source).to_pylist()
    nlp = pipeline(lang, tokenize_pretokenized=True)
    doc = nlp([[row["text"]] for row in rows])
    cols = {"sid": [], "lemma": [], "upos": []}
    for row, sentence in zip(rows, doc.sentences):
        # A contraction expands to several words; the first carries the lemma we count.
        w = sentence.words[0]
        for key, value in zip(cols, (row["sid"], w.lemma or row["text"], w.upos)):
            cols[key].append(value)
    pq.write_table(pa.table(cols), out)


def main() -> None:
    warnings.filterwarnings("ignore")
    logging.disable(logging.WARNING)
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["version", "parse", "words"])
    ap.add_argument("--lang", required=True)
    ap.add_argument("--input", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    if args.command == "version":
        print(version(args.lang))
    elif args.command == "parse":
        parse(args.lang, args.input, args.out)
    else:
        words(args.lang, args.input, args.out)


if __name__ == "__main__":
    main()

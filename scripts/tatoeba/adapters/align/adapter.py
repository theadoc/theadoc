"""Word alignment against English translations (SimAlign over XLM-R, MIT).

The core uses it to project English word frequencies onto target flemmas, and
to give each token of a small-corpus language an English word gloss. Glosses
come only from Tatoeba's own English translations.

  version
  align --input pairs.parquet --out FILE
      input (sid, forms: list[str], eng: str)
      output one row per aligned target token: (sid, idx, word, lemma, upos, zipf)
      Several English words can align to one target token; each is a row.
"""

import argparse
import logging
import warnings
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq


def version() -> str:
    import simalign
    import stanza
    return f"simalign {getattr(simalign, '__version__', '0.4')} xlmr bpe itermax; stanza {stanza.__version__} en"


def align(source: Path, out: Path) -> None:
    import stanza
    import wordfreq
    from simalign import SentenceAligner

    rows = pq.read_table(source).to_pylist()
    nlp = stanza.Pipeline("en", processors="tokenize,pos,lemma", verbose=False, use_gpu=True,
                          download_method="reuse_resources")
    docs = nlp([stanza.Document([], text=row["eng"]) for row in rows])
    aligner = SentenceAligner(model="xlmr", token_type="bpe", matching_methods="i", device="cuda")
    cols = {k: [] for k in ("sid", "idx", "word", "lemma", "upos", "zipf")}
    for k, (row, doc) in enumerate(zip(rows, docs)):
        eng = [w for s in doc.sentences for w in s.words]
        if not eng or not row["forms"]:
            continue
        for i, j in sorted(aligner.get_word_aligns(row["forms"], [w.text for w in eng])["itermax"]):
            w = eng[j]
            zipf = wordfreq.zipf_frequency(w.lemma or w.text, "en")
            for key, value in zip(cols, (row["sid"], i, w.text, w.lemma or w.text, w.upos, zipf)):
                cols[key].append(value)
        if (k + 1) % 2000 == 0:
            print(f"{k + 1}/{len(rows)}", flush=True)
    pq.write_table(pa.table(cols), out)


def main() -> None:
    warnings.filterwarnings("ignore")
    logging.disable(logging.WARNING)
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["version", "align"])
    ap.add_argument("--lang")
    ap.add_argument("--input", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    if args.command == "version":
        print(version())
    else:
        align(args.input, args.out)


if __name__ == "__main__":
    main()

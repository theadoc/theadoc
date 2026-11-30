"""underthesea adapter for Vietnamese: word segmentation and POS.

Vietnamese does not inflect, so the segmented word is its own lemma. Stanza's
Vietnamese model splits inside syllables, which is why this adapter exists.

  version --lang vi
  parse --lang vi --input sentences.parquet --out DIR
  words --lang vi --input words.parquet --out FILE
"""

import argparse
import unicodedata
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

CHUNK = 20000
# VLSP tags mapped to UPOS.
VLSP_UPOS = {
    "N": "NOUN", "Nc": "NOUN", "Nu": "NOUN", "Ny": "NOUN", "Nb": "NOUN", "Np": "PROPN",
    "V": "VERB", "Vb": "VERB", "Vy": "VERB", "A": "ADJ", "Ab": "ADJ", "P": "PRON", "R": "ADV",
    "L": "DET", "M": "NUM", "E": "ADP", "C": "CCONJ", "CC": "CCONJ", "I": "INTJ", "T": "PART",
    "CH": "PUNCT", "B": "X", "Y": "X", "Z": "X", "X": "X", "S": "X",
}


def version() -> str:
    import underthesea
    return f"underthesea {underthesea.__version__} pos_tag"


def parse(source: Path, out: Path) -> None:
    from underthesea import pos_tag
    rows = pq.read_table(source).to_pylist()
    for start in range(0, len(rows), CHUNK):
        path = out / f"chunk-{start // CHUNK:05d}.parquet"
        if path.exists():
            continue
        cols = {k: [] for k in ("sid", "idx", "form", "lemma", "upos", "start", "end")}
        for row in rows[start:start + CHUNK]:
            for idx, (word, tag) in enumerate(pos_tag(unicodedata.normalize("NFC", row["text"]))):
                # No offsets: the core finds each word in the text.
                for key, value in zip(cols, (row["sid"], idx, word, word, VLSP_UPOS.get(tag, "X"), None, None)):
                    cols[key].append(value)
        pq.write_table(pa.table(cols, schema=pa.schema([
            ("sid", pa.int64()), ("idx", pa.int32()), ("form", pa.string()), ("lemma", pa.string()),
            ("upos", pa.string()), ("start", pa.int32()), ("end", pa.int32())])), path)
        print(f"{path.name}: {min(start + CHUNK, len(rows))}/{len(rows)}", flush=True)


def words(source: Path, out: Path) -> None:
    from underthesea import pos_tag
    rows = pq.read_table(source).to_pylist()
    cols = {"sid": [], "lemma": [], "upos": []}
    for row in rows:
        tagged = pos_tag(row["text"])
        tag = tagged[0][1] if len(tagged) == 1 else "X"
        for key, value in zip(cols, (row["sid"], row["text"], VLSP_UPOS.get(tag, "X"))):
            cols[key].append(value)
    pq.write_table(pa.table(cols), out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["version", "parse", "words"])
    ap.add_argument("--lang", required=True, choices=["vi"])
    ap.add_argument("--input", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    if args.command == "version":
        print(version())
    elif args.command == "parse":
        parse(args.input, args.out)
    else:
        words(args.input, args.out)


if __name__ == "__main__":
    main()

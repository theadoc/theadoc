"""CAMeL Tools adapter for Egyptian Arabic: Egyptian BERT disambiguation over CALIMA-EGY.

Licence boundary: CAMeL Tools and the BERT model are MIT. The CALIMA-EGY
morphology database is GPL v2 and is installed by `camel_data`, never committed.
This adapter passes on only the analyser's lemma (`lex`) and a coarse UPOS for
attested tokens. It never outputs CALIMA glosses, stems, diacritized forms or
other features, so nothing beyond single attested lemmas reaches a pack.

  version --lang egy
  parse --lang egy --input sentences.parquet --out DIR
  words --lang egy --input words.parquet --out FILE

Setup once: uv run --project scripts/tatoeba/adapters/camel camel_data -i disambig-bert-unfactored-egy
"""

import argparse
import logging
import warnings
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

CHUNK = 5000
SCHEMA = pa.schema([("sid", pa.int64()), ("idx", pa.int32()), ("form", pa.string()), ("lemma", pa.string()),
                    ("upos", pa.string()), ("start", pa.int32()), ("end", pa.int32())])
# CAMeL POS tags mapped to UPOS.
CAMEL_UPOS = {
    "noun": "NOUN", "noun_num": "NUM", "noun_quant": "NOUN", "noun_prop": "PROPN",
    "adj": "ADJ", "adj_comp": "ADJ", "adj_num": "ADJ",
    "adv": "ADV", "adv_interrog": "ADV", "adv_rel": "ADV",
    "pron": "PRON", "pron_dem": "PRON", "pron_exclam": "PRON", "pron_interrog": "PRON", "pron_rel": "PRON",
    "verb": "VERB", "verb_pseudo": "VERB",
    "part": "PART", "part_det": "PART", "part_focus": "PART", "part_fut": "PART", "part_interrog": "PART",
    "part_neg": "PART", "part_restrict": "PART", "part_verb": "PART", "part_voc": "PART",
    "prep": "ADP", "abbrev": "X", "punc": "PUNCT", "conj": "CCONJ", "conj_sub": "SCONJ",
    "interj": "INTJ", "digit": "NUM", "latin": "X",
}


def version() -> str:
    import camel_tools
    return f"camel_tools {camel_tools.__version__} bert-unfactored-egy calima-egy-r13"


def analyse(sentences: list[list[str]]):
    from camel_tools.disambig.bert import BERTUnfactoredDisambiguator
    bert = BERTUnfactoredDisambiguator.pretrained("egy", use_gpu=True)
    for sentence in bert.disambiguate_sentences(sentences):
        out = []
        for d in sentence:
            a = d.analyses[0].analysis if d.analyses else {}
            # Unanalysed tokens are mostly names and dialect words missing from CALIMA.
            unanalysed = not a or "NO_ANALYSIS" in a.get("gloss", "")
            lemma = d.word if unanalysed else a.get("lex", d.word)
            out.append((d.word, lemma, "X" if unanalysed else CAMEL_UPOS.get(a.get("pos"), "X")))
        yield out


def parse(source: Path, out: Path) -> None:
    from camel_tools.tokenizers.word import simple_word_tokenize
    rows = pq.read_table(source).to_pylist()
    for start in range(0, len(rows), CHUNK):
        path = out / f"chunk-{start // CHUNK:05d}.parquet"
        if path.exists():
            continue
        batch = rows[start:start + CHUNK]
        cols = {k: [] for k in SCHEMA.names}
        for row, words in zip(batch, analyse([simple_word_tokenize(row["text"]) for row in batch])):
            for idx, (form, lemma, upos) in enumerate(words):
                for key, value in zip(cols, (row["sid"], idx, form, lemma, upos, None, None)):
                    cols[key].append(value)
        pq.write_table(pa.table(cols, schema=SCHEMA), path)
        print(f"{path.name}: {start + len(batch)}/{len(rows)}", flush=True)


def words(source: Path, out: Path) -> None:
    rows = pq.read_table(source).to_pylist()
    cols = {"sid": [], "lemma": [], "upos": []}
    for row, analysed in zip(rows, analyse([[row["text"]] for row in rows])):
        _, lemma, upos = analysed[0]
        for key, value in zip(cols, (row["sid"], lemma, upos)):
            cols[key].append(value)
    pq.write_table(pa.table(cols), out)


def main() -> None:
    warnings.filterwarnings("ignore")
    logging.disable(logging.WARNING)
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["version", "parse", "words"])
    ap.add_argument("--lang", required=True, choices=["egy"])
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

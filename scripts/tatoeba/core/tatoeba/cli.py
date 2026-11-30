"""Command line for the Tatoeba pipeline. Run from the repository root:

  uv run --project scripts/tatoeba/core --locked tatoeba <command> ...

  fetch [--from DIR --date YYYY-MM-DD]   download the exports (or copy them) and write the manifest
  ingest                                 load the exports into work/tatoeba.duckdb
  pairs LANG                             target sentences with learner-language translations
  parse LANG [--limit N]                 run the adapter; versioned under work/parses/
  alias LANG OLD NEW                     map flemmas of an old parse to a new one (core/aliases/)
  freq LANG                              Zipf and rank per flemma
  score LANG                             cheap memorize score for every sentence
  label LANG [--top 5000] [--model M]    LLM scores for the cheap model's top sentences
  spotcheck LANG [--n 100]               keypress check of lemmas, recorded in the report
  report LANG                            the per-language report and mode (core/reports/)
  pack LANG [--model M]                  write src/datasets/tatoeba-LANG and the gloss datasets
  build LANG                             pairs, parse, freq, score, report and pack in order
"""

import argparse
import json
import random
from datetime import date
from pathlib import Path

from . import config, corpus, dump, freq, pack, parse, rank, report

MODEL = "qwen3.5:9b"


def spotcheck(lang: config.Language, n: int) -> None:
    con = corpus.connect(lang)
    rows = con.sql(f"""select form, lemma, upos, flemma from tok
        where upos not in {corpus.sql_list(lang.free_upos)} and sid in (select sid from usable)""").fetchall()
    sample = random.Random(0).sample(rows, min(n, len(rows)))
    ok = 0
    print("For each token: y = lemma right, n = wrong, q = stop.")
    for k, (form, lemma, upos, flemma) in enumerate(sample, 1):
        answer = input(f"{k}/{len(sample)}  {form}  ->  {lemma} ({upos}), flemma {flemma}  [y/n/q] ").strip()
        if answer == "q":
            sample = sample[:k - 1]
            break
        ok += answer == "y"
    if not sample:
        return
    result = {"ok": ok, "n": len(sample), "date": date.today().isoformat()}
    (corpus.work("spotcheck") / f"{lang.code}.json").write_text(json.dumps(result))
    print(f"{ok} of {len(sample)} right")


def run_report(lang: config.Language) -> str:
    path = corpus.work("spotcheck") / f"{lang.code}.json"
    checked = json.loads(path.read_text()) if path.exists() else None
    return report.write(lang, dump.manifest()["date"], checked)


def main() -> None:
    languages, names = config.load()
    ap = argparse.ArgumentParser(prog="tatoeba", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    fetch = sub.add_parser("fetch")
    fetch.add_argument("--from", dest="source", type=Path)
    fetch.add_argument("--date")
    sub.add_parser("ingest")
    for name in ("pairs", "freq", "score", "report", "build"):
        sub.add_parser(name).add_argument("lang", choices=languages)
    p = sub.add_parser("parse")
    p.add_argument("lang", choices=languages)
    p.add_argument("--limit", type=int)
    p = sub.add_parser("alias")
    p.add_argument("lang", choices=languages)
    p.add_argument("old")
    p.add_argument("new")
    p = sub.add_parser("label")
    p.add_argument("lang", choices=languages)
    p.add_argument("--top", type=int, default=5000)
    p.add_argument("--model", default=MODEL)
    p = sub.add_parser("spotcheck")
    p.add_argument("lang", choices=languages)
    p.add_argument("--n", type=int, default=100)
    p = sub.add_parser("pack")
    p.add_argument("lang", choices=languages)
    p.add_argument("--model", default=MODEL)
    args = ap.parse_args()
    lang = languages.get(getattr(args, "lang", None))

    if args.command == "fetch":
        dump.fetch(args.source, args.date)
    elif args.command == "ingest":
        dump.ingest()
    elif args.command == "pairs":
        dump.pairs(lang)
    elif args.command == "parse":
        parse.parse(lang, args.limit)
    elif args.command == "alias":
        parse.alias(lang, args.old, args.new)
    elif args.command == "freq":
        freq.build(lang)
    elif args.command == "score":
        rank.score(lang, languages)
    elif args.command == "label":
        rank.label(lang, args.top, args.model, names)
    elif args.command == "spotcheck":
        spotcheck(lang, args.n)
    elif args.command == "report":
        run_report(lang)
    elif args.command == "pack":
        pack.build(lang, names, args.model)
    elif args.command == "build":
        dump.pairs(lang)
        parse.parse(lang)
        freq.build(lang)
        rank.score(lang, languages)
        if run_report(lang) != "none":
            pack.build(lang, names, MODEL)


if __name__ == "__main__":
    main()

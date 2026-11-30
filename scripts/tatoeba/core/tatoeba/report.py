"""The automatic per-language report and the mode it decides.

The i+1 depth measure: a learner knows the K most frequent flemmas. Count how
many of the next 500 flemmas appear as the single unknown word in at least 3
usable sentences. Mode rule (unless the language row overrides it):
  i+1           depth at K = 500 is at least 200 of 500
  small-corpus  otherwise, with at least 500 usable sentences
  none          otherwise: no dataset
"""

import json
from datetime import date

from . import corpus
from .config import CORE, Language

LEVELS = (250, 500, 1000, 2000, 3000, 5000)
DEPTH_LEVEL, DEPTH_MIN, SMALL_CORPUS_MIN = 500, 200, 500
REPORTS = CORE / "reports"


def measure(lang: Language) -> dict:
    con = corpus.connect(lang)
    freq = corpus.work("freq") / f"{lang.code}.parquet"
    con.sql(f"create table sr as select sf.sid, f.rank r from sf join '{freq}' f using (flemma)")
    stats = dict(zip(
        ("parsed", "usable", "tokens", "flemmas", "unanalysed_share", "flemmas_per_1k"),
        con.sql(f"""select (select count(distinct sid) from tok), (select count(*) from usable), (select count(*) from tok),
            (select count(*) from '{freq}'), (select avg((upos = 'X')::int) from tok),
            (select count(distinct flemma) * 1000.0 / count(*) from tok where upos <> 'PUNCT')""").fetchall()[0]))
    depth = {}
    for k in LEVELS:
        depth[k] = con.sql(f"""with unk as (select sid, count(*) filter (where r > {k}) u, min(r) filter (where r > {k}) new_r
                                            from sr group by sid),
                                    intro as (select new_r, count(*) c from unk where u = 1 group by new_r)
            select count(*) from intro where new_r <= {k + 500} and c >= 3""").fetchall()[0][0]
    sources = dict(con.sql(f"select source, count(*) from '{freq}' group by source").fetchall())
    top = [f for (f,) in con.sql(f"select flemma from '{freq}' order by rank limit 30").fetchall()]
    return {"stats": stats, "depth": depth, "sources": sources, "top": top}


def decide(lang: Language, measured: dict) -> str:
    if lang.mode != "auto":
        return lang.mode
    if measured["depth"][DEPTH_LEVEL] >= DEPTH_MIN:
        return "i+1"
    return "small-corpus" if measured["stats"]["usable"] >= SMALL_CORPUS_MIN else "none"


def write(lang: Language, dump_date: str, spotcheck: dict | None = None) -> str:
    measured = measure(lang)
    mode = decide(lang, measured)
    stats = measured["stats"]
    lines = [
        f"# {lang.name} ({lang.code})", "",
        f"Tatoeba dump {dump_date}, report {date.today().isoformat()}, adapter `{lang.adapter}`.", "",
        f"**Mode: {mode}**" + (" (set in languages.toml)" if lang.mode != "auto" else " (automatic rule)"), "",
        "| Measure | Value |", "|---|---|",
        f"| Parsed sentences | {stats['parsed']:,} |",
        f"| Usable after thinning | {stats['usable']:,} |",
        f"| Tokens | {stats['tokens']:,} |",
        f"| Learnable flemmas | {stats['flemmas']:,} |",
        f"| Unanalysed tokens (X) | {stats['unanalysed_share']:.1%} |",
        f"| Flemmas per 1k tokens | {stats['flemmas_per_1k']:.0f} |",
        "| Frequency sources | " + ", ".join(f"{s}: {n:,}" for s, n in sorted(measured["sources"].items())) + " |",
        "", "i+1 depth: of the next 500 flemmas after the K most frequent, how many are the single unknown word "
        "in at least 3 usable sentences.", "",
        "| K | " + " | ".join(map(str, LEVELS)) + " |", "|---|" + "---|" * len(LEVELS),
        "| next 500 | " + " | ".join(str(measured["depth"][k]) for k in LEVELS) + " |", "",
        "Most frequent flemmas: " + ", ".join(measured["top"]), "",
    ]
    if spotcheck:
        lines += [f"Lemma spot check: {spotcheck['ok']} of {spotcheck['n']} correct "
                  f"({spotcheck['ok'] / spotcheck['n']:.0%}), {spotcheck['date']}.", ""]
    REPORTS.mkdir(exist_ok=True)
    (REPORTS / f"{lang.code}.md").write_text("\n".join(lines))
    (corpus.work("report") / f"{lang.code}.json").write_text(json.dumps({"mode": mode, **measured}, ensure_ascii=False))
    print("\n".join(lines))
    return mode


def mode(lang: Language) -> str:
    path = corpus.work("report") / f"{lang.code}.json"
    if not path.exists():
        raise SystemExit(f"No report for {lang.code}: run `tatoeba report {lang.code}`")
    return json.loads(path.read_text())["mode"]

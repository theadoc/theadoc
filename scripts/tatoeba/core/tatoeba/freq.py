"""Frequency per flemma as Zipf values, and the resulting rank.

A flemma's Zipf is the mean of its internal Zipf and the first external
strategy in the language row that has it, or the internal Zipf alone. The
internal count favours words with many sentences, which i+1 needs; templates
that once biased it are thinned out. The external estimate pulls words that are
common outside Tatoeba forward. Strategies:

  corpus:wordfreq  wordfreq's top words, lemmatized without context by the adapter,
                   summed per flemma. wordfreq data is CC BY-SA 4.0: the pack keeps
                   ranks from it in their own file under that licence.
  project:eng      align usable sentences with an English translation; an open-class
                   flemma takes the median Zipf of the rarest open-class English word
                   aligned to it. Function words have no good English counterpart.
  internal         Zipf of the flemma's count in the thinned sentences.

Output work/freq/<lang>.parquet: flemma, zipf, source, rank (1 = most frequent),
for every learnable flemma of the usable sentences.
"""

import math
import statistics
from collections import defaultdict

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

from . import corpus, normalize, parse
from .config import OPEN_UPOS, Language
from .dump import connect as dump_connect


def wordfreq_zipf(lang: Language, top: int = 50000) -> dict[str, float]:
    import wordfreq
    tag = parse.version(lang)
    cache = corpus.work("freq") / f"{lang.code}.wordfreq.{tag}.parquet"
    if not cache.exists():
        words = wordfreq.top_n_list(lang.wordfreq, top)
        source = corpus.work("freq") / f"{lang.code}.wordfreq-words.parquet"
        pq.write_table(pa.table({"sid": list(range(len(words))), "text": words}), source)
        parse.adapter(lang.adapter, "words", "--lang", lang.adapter_lang, "--input", str(source), "--out", str(cache))
    rows = duckdb.sql(f"select sid, lemma, upos from '{cache}' order by sid").fetchall()
    words = wordfreq.top_n_list(lang.wordfreq, top)
    total: dict[str, float] = defaultdict(float)
    for sid, lemma, upos in rows:
        total[normalize.flemma(lang.script, lemma or words[sid], upos)] += wordfreq.word_frequency(words[sid], lang.wordfreq)
    return {f: math.log10(v * 1e9) for f, v in total.items() if v > 0}


def alignments(lang: Language):
    """Alignments of usable sentences with one English translation each, cached per parse."""
    tag = parse.current(lang).name
    cache = corpus.work("align") / f"{lang.code}.{tag}.parquet"
    if cache.exists():
        return cache
    con = corpus.connect(lang)
    dump = dump_connect()
    sids = [sid for (sid,) in con.sql("select sid from usable").fetchall()]
    dump.sql("create temp table wanted (sid bigint)")
    dump.executemany("insert into wanted values (?)", [(s,) for s in sids])
    english = dict(dump.sql("""select l.a, min_by(e.text, e.id) from links l join sentences e on e.id = l.b and e.lang = 'eng'
        where l.a in (select sid from wanted) group by l.a""").fetchall())
    rows = con.sql("select sid, list(form order by idx) from tok where sid in (select sid from usable) group by sid").fetchall()
    rows = [(sid, forms, english[sid]) for sid, forms in rows if sid in english]
    source = corpus.work("align") / f"{lang.code}.input.parquet"
    pq.write_table(pa.table({"sid": [r[0] for r in rows], "forms": [r[1] for r in rows], "eng": [r[2] for r in rows]}), source)
    print(f"aligning {len(rows)} {lang.code}-eng pairs", flush=True)
    parse.adapter("align", "align", "--input", str(source), "--out", str(cache))
    return cache


def projected_zipf(lang: Language) -> dict[str, float]:
    con = corpus.connect(lang)
    rows = con.sql(f"""select t.flemma, min(a.zipf) from tok t
        join '{alignments(lang)}' a on a.sid = t.sid and a.idx = t.idx
        where t.upos in {corpus.sql_list(OPEN_UPOS)} and a.upos in {corpus.sql_list(OPEN_UPOS)}
          and t.sid in (select sid from usable)
        group by t.sid, t.idx, t.flemma""").fetchall()
    seen: dict[str, list[float]] = defaultdict(list)
    for flemma, zipf in rows:
        seen[flemma].append(zipf)
    return {f: statistics.median(z) for f, z in seen.items()}


def internal_zipf(con: duckdb.DuckDBPyConnection, lang: Language) -> dict[str, float]:
    return dict(con.sql(f"""select flemma, log10(count(*) * 1e9 / sum(count(*)) over ()) from tok
        where upos not in {corpus.sql_list(lang.free_upos)} and sid in (select sid from usable)
        group by flemma""").fetchall())


def build(lang: Language):
    con = corpus.connect(lang)
    learnable = [f for (f,) in con.sql("select distinct flemma from sf").fetchall()]
    tables = {}
    for strategy in lang.freq:
        if strategy == "corpus:wordfreq":
            tables[strategy] = wordfreq_zipf(lang)
        elif strategy == "project:eng":
            tables[strategy] = projected_zipf(lang)
        else:
            tables[strategy] = internal_zipf(con, lang)
    if "internal" not in tables:
        tables["internal"] = internal_zipf(con, lang)
    # The rank orders new words, so it blends the corpus's own count (most
    # sentences per new word) with the first external estimate (real-world
    # usefulness). External alone left too few i+1 sentences for Vietnamese.
    rows = []
    for flemma in learnable:
        internal = tables["internal"][flemma]
        source = next((s for s in lang.freq if s != "internal" and flemma in tables[s]), None)
        if source:
            rows.append((flemma, (internal + tables[source][flemma]) / 2, f"blend:{source}"))
        else:
            rows.append((flemma, internal, "internal"))
    rows.sort(key=lambda r: (-r[1], r[0]))
    out = corpus.work("freq") / f"{lang.code}.parquet"
    pq.write_table(pa.table({"flemma": [r[0] for r in rows], "zipf": [r[1] for r in rows],
                             "source": [r[2] for r in rows], "rank": list(range(1, len(rows) + 1))}), out)
    counts = defaultdict(int)
    for _, _, source in rows:
        counts[source] += 1
    print(f"{out}: {len(rows)} flemmas, " + ", ".join(f"{s} {n}" for s, n in counts.items()))
    return out

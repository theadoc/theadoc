"""Run a language adapter and turn its output into the token table.

Each adapter is its own locked uv project in ../adapters/<name>, so its
dependencies and licence obligations stay within that step. An adapter reads a
Parquet file of (sid, text) and writes chunks of (sid, idx, form, lemma, upos,
start, end); start and end may be null. Parses are versioned intermediates:
work/parses/<lang>/<adapter>@<version>/, never recomputed for the same version.

The token table work/tokens/<lang>.parquet adds the flemma and fills missing
character spans. Every later stage reads only that table.
"""

import hashlib
import json
import os
import subprocess
import unicodedata
from pathlib import Path

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

from . import normalize
from .config import ADAPTERS, WORK, Language
from .dump import PAIRS

PARSES = WORK / "parses"
TOKENS = WORK / "tokens"


def adapter(name: str, *args: str) -> str:
    project = ADAPTERS / name
    command = ["uv", "run", "--project", str(project), "--locked", "python", "-I", str(project / "adapter.py"), *args]
    # Each adapter runs in its own environment, not the core's.
    env = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}
    return subprocess.run(command, check=True, stdout=subprocess.PIPE, text=True, env=env).stdout


def version(lang: Language) -> str:
    raw = adapter(lang.adapter, "version", "--lang", lang.adapter_lang).strip()
    return f"{lang.adapter}@{hashlib.sha256(raw.encode()).hexdigest()[:12]}"


def prethin(lang: Language) -> str:
    """SQL over the pairs file for sentences worth parsing: translated, not flagged."""
    learners = ", ".join(f"'{learner}'" for learner in lang.learners)
    return f"""select id sid, text from '{PAIRS / lang.code}.parquet'
        where list_has_any(list_transform(translations, lambda x: x.lang), [{learners}])
          and n_langs >= {lang.min_translation_langs} and not flagged and negative_reviews = 0"""


def parse(lang: Language, limit: int | None = None) -> Path:
    tag = version(lang)
    out = PARSES / lang.code / tag
    out.mkdir(parents=True, exist_ok=True)
    source = out / "input.parquet"
    duckdb.sql(f"copy ({prethin(lang)} order by sid {f'limit {limit}' if limit else ''}) to '{source}' (format parquet)")
    adapter(lang.adapter, "parse", "--lang", lang.adapter_lang, "--input", str(source), "--out", str(out))
    (PARSES / lang.code / "current").write_text(tag + "\n")
    tokens(lang)
    return out


def current(lang: Language) -> Path:
    marker = PARSES / lang.code / "current"
    if not marker.exists():
        raise SystemExit(f"No parse for {lang.code}: run `tatoeba parse {lang.code}`")
    return PARSES / lang.code / marker.read_text().strip()


def spans(text: str, forms: list[str], starts: list, ends: list) -> list[tuple[int | None, int | None]]:
    """Character spans of the forms in text, in order. Given spans are kept.

    Adapters that only segment (underthesea, CAMeL's tokenizer) give no offsets,
    so each form is searched from the end of the previous one. A form not found
    as written, such as a multi-word token's second word, gets no span.
    """
    out, cursor = [], 0
    for form, start, end in zip(forms, starts, ends):
        if start is not None and end is not None:
            out.append((start, end))
            cursor = max(cursor, end)
            continue
        at = text.find(form, cursor)
        if at < 0:
            out.append((None, None))
            continue
        out.append((at, at + len(form)))
        cursor = at + len(form)
    return out


def tokens(lang: Language) -> Path:
    directory = current(lang)
    con = duckdb.connect()
    rows = con.sql(f"""select t.sid, any_value(i.text), list(t.form order by t.idx), list(t.lemma order by t.idx),
            list(t.upos order by t.idx), list(t.start order by t.idx), list(t."end" order by t.idx)
        from '{directory}/chunk-*.parquet' t join '{directory}/input.parquet' i using (sid)
        group by t.sid order by t.sid""").fetchall()
    cols = {k: [] for k in ("sid", "idx", "form", "lemma", "upos", "flemma", "start", "end")}
    for sid, text, forms, lemmas, upos, starts, ends in rows:
        text = unicodedata.normalize("NFC", text)
        for idx, (form, lemma, tag, (start, end)) in enumerate(zip(forms, lemmas, upos, spans(text, forms, starts, ends))):
            values = (sid, idx, form, lemma, tag, normalize.flemma(lang.script, lemma or form, tag), start, end)
            for key, value in zip(cols, values):
                cols[key].append(value)
    TOKENS.mkdir(parents=True, exist_ok=True)
    out = TOKENS / f"{lang.code}.parquet"
    pq.write_table(pa.table(cols), out)
    print(f"{out}: {len(rows)} sentences, {len(cols['sid'])} tokens from {directory.name}")
    return out


def alias(lang: Language, old: str, new: str) -> Path:
    """Map old flemmas to new ones by comparing two parses token by token.

    Fact keys are permanent. A new adapter version can change flemmas, so the
    view maps the keys in a learner's history through this table. A flemma maps
    to the new flemma it most often became, when that is at least half its uses.
    """
    a, b = PARSES / lang.code / old, PARSES / lang.code / new
    con = duckdb.connect()
    con.create_function("fl", lambda lemma, upos: normalize.flemma(lang.script, lemma, upos), [str, str], str)
    rows = con.sql(f"""
        with o as (select sid, idx, fl(coalesce(lemma, form), upos) f from '{a}/chunk-*.parquet'),
             n as (select sid, idx, fl(coalesce(lemma, form), upos) f from '{b}/chunk-*.parquet'),
             pairs as (select o.f old, n.f new, count(*) c from o join n using (sid, idx) group by all),
             best as (select old, arg_max(new, c) new, max(c) c, sum(c) total from pairs group by old)
        select old, new from best where old <> new and c * 2 >= total order by old""").fetchall()
    path = Path(__file__).resolve().parents[1] / "aliases" / f"{lang.code}.json"
    known = json.loads(path.read_text()) if path.exists() else {}
    # Chain: an alias that pointed at a renamed flemma now points at its new name.
    mapping = dict(rows)
    merged = {old: mapping.get(new, new) for old, new in known.items()} | mapping
    path.write_text(json.dumps(dict(sorted(merged.items())), ensure_ascii=False, indent=0) + "\n")
    print(f"{path}: {len(mapping)} new aliases, {len(merged)} in total")
    return path

"""The per-language working set as DuckDB views: tokens, pairs and thinned sentences.

Thinning removes what makes the Tatoeba corpus a poor reading pool:
- template families: sentences whose skeleton (nouns, names, adjectives and numbers
  blanked) is shared by 50 or more others, such as "(Non) va a costruire [building]
  in [country]"
- sentences translated into fewer languages than the row's min_translation_langs
- flagged sentences and sentences with a negative review
- sentences without a translation into any learner language
"""

import duckdb

from .config import WORK, Language
from .dump import PAIRS
from .parse import TOKENS

TEMPLATE_FAMILY = 50
MAX_WORDS = 30


def sql_list(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


def connect(lang: Language) -> duckdb.DuckDBPyConnection:
    tokens = TOKENS / f"{lang.code}.parquet"
    if not tokens.exists():
        raise SystemExit(f"No tokens for {lang.code}: run `tatoeba parse {lang.code}`")
    con = duckdb.connect()
    free = sql_list(lang.free_upos)
    learners = ", ".join(f"'{learner}'" for learner in lang.learners)
    con.sql(f"create view tok as select * from '{tokens}'")
    con.sql(f"create view pairs as select * from '{PAIRS / lang.code}.parquet'")
    con.sql(f"""create table skel as
        with s as (select sid, string_agg(case when upos in ('NOUN', 'PROPN', 'ADJ', 'NUM') then '_' else flemma end,
                                          ' ' order by idx) k,
                          count(*) filter (where upos <> 'PUNCT') n_words
                   from tok group by sid)
        select sid, n_words, count(*) over (partition by k) family from s""")
    con.sql(f"""create table usable as select p.id sid from pairs p join skel s on s.sid = p.id
        where list_has_any(list_transform(p.translations, lambda x: x.lang), [{learners}])
          and p.n_langs >= {lang.min_translation_langs} and not p.flagged and p.negative_reviews = 0
          and s.family < {TEMPLATE_FAMILY} and s.n_words between 1 and {MAX_WORDS}""")
    # Distinct learnable flemmas per usable sentence.
    con.sql(f"""create table sf as select distinct t.sid, t.flemma from tok t
        where t.upos not in {free} and t.sid in (select sid from usable)""")
    return con


def work(name: str):
    path = WORK / name
    path.mkdir(parents=True, exist_ok=True)
    return path

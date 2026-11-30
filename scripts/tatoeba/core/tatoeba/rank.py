"""Which sentences are worth learning: a cheap model for all, an LLM for the top.

1. `score`: cheap per-sentence features and a logistic model trained on the gold
   labels of all languages, with no language indicator, so it transfers to
   languages without gold labels. Output work/scores/<lang>.parquet (sid, cheap).
2. `label`: a local LLM (ollama) scores the cheap model's top sentences 0-10 for
   "memorize". Its examples come only from other languages' gold labels. Labels are
   versioned intermediates, cached by (sid, model, prompt hash) in core/labels/,
   so a rebuild only labels new sentences.
"""

import hashlib
import json
import random
import urllib.request

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from . import corpus
from .config import CORE, OPEN_UPOS, Language
from .dump import PAIRS

GOLD = CORE / "gold" / "gold.jsonl"
LABELS = CORE / "labels"
CHEAP = ["n_words", "min_zipf", "mean_zipf", "share_common", "min_internal", "log_langs",
         "log_skeleton", "native_owner", "has_audio", "n_names"]


def features(lang: Language) -> list[tuple]:
    """(sid, *CHEAP) for every parsed sentence of the language."""
    con = corpus.connect(lang)
    freq = corpus.work("freq") / f"{lang.code}.parquet"
    if not freq.exists():
        raise SystemExit(f"No frequencies for {lang.code}: run `tatoeba freq {lang.code}`")
    opened, free = corpus.sql_list(OPEN_UPOS), corpus.sql_list(lang.free_upos)
    con.sql(f"""create table internal as select flemma, log10(count(*) * 1e9 / sum(count(*)) over ()) zi
        from tok where upos not in {free} group by flemma""")
    fill = con.sql(f"select quantile_cont(zipf, 0.1) from '{freq}'").fetchall()[0][0]
    return con.sql(f"""select p.id,
            count(*) filter (where t.upos <> 'PUNCT')::double n_words,
            coalesce(min(coalesce(f.zipf, {fill})) filter (where t.upos in {opened}), 7) min_zipf,
            coalesce(avg(coalesce(f.zipf, {fill})) filter (where t.upos in {opened}), 7) mean_zipf,
            coalesce(avg((coalesce(f.zipf, 0) >= 5)::int) filter (where t.upos not in {free}), 1) share_common,
            coalesce(min(i.zi) filter (where t.upos in {opened}), 7) min_internal,
            ln(1 + any_value(p.n_langs)) log_langs, ln(any_value(s.family)) log_skeleton,
            any_value(p.native_owner)::int::double native_owner, (any_value(p.n_audio) > 0)::int::double has_audio,
            count(*) filter (where t.upos in ('PROPN', 'X'))::double n_names
        from pairs p join tok t on t.sid = p.id left join '{freq}' f on f.flemma = t.flemma
        left join internal i on i.flemma = t.flemma join skel s on s.sid = p.id
        group by p.id""").fetchall()


def gold() -> dict[tuple[str, int], str]:
    rows = duckdb.sql(f"select pair, id, label from read_json('{GOLD}') where label <> 'skip'").fetchall()
    return {(pair.split("-")[0], sid): label for pair, sid, label in rows}


def model():
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    return make_pipeline(StandardScaler(), LogisticRegression(C=0.5, class_weight="balanced", max_iter=1000))


def score(lang: Language, languages: dict[str, Language]) -> None:
    labels = gold()
    train_x, train_y = [], []
    for code in sorted({code for code, _ in labels}):
        if code not in languages:
            continue
        try:
            rows = features(languages[code])
        except SystemExit as missing:
            print(f"skipping {code} gold labels: {missing}")
            continue
        for sid, *x in rows:
            if (code, sid) in labels:
                train_x.append(x)
                train_y.append(labels[code, sid] == "memorize")
    if sum(train_y) < 10:
        raise SystemExit("Too few gold labels with features to train the cheap model")
    fitted = model().fit(np.array(train_x, dtype=float), np.array(train_y))
    rows = features(lang)
    predictions = fitted.predict_proba(np.array([r[1:] for r in rows], dtype=float))[:, 1]
    out = corpus.work("scores") / f"{lang.code}.parquet"
    pq.write_table(pa.table({"sid": [r[0] for r in rows], "cheap": predictions.astype(float)}), out)
    print(f"{out}: trained on {len(train_y)} gold sentences ({sum(train_y)} memorize), scored {len(rows)}")


OLLAMA = "http://localhost:11434/api/chat"
SHOTS = {"memorize": 2, "engage": 2, "drop": 1}
PROMPT = """You help pick sentences for a {language} course. Decide whether a learner should
MEMORIZE this sentence as a ready-made chunk, just ENGAGE with it as reading practice, or DROP it.

memorize: short, everyday, high-value chunks a learner will actually say or hear constantly
  (greetings, "I don't know", "Where do you live?", "Close the door"). Be strict: most sentences are not this.
engage: fine, natural sentences worth understanding, but too specific, long or situational to memorize.
drop: broken, nonsensical, or useless out of context.

Examples:
{examples}

Sentence: {text}
Translation: {translation}

Give a score 0-10 for how much it deserves memorizing, and the label. JSON only."""
ANSWER = {"type": "object", "required": ["score", "label"],
          "properties": {"score": {"type": "integer", "minimum": 0, "maximum": 10},
                         "label": {"enum": ["memorize", "engage", "drop"]}}}


def first_translation(translations) -> str:
    return translations[0]["text"] if translations else ""


def shots(lang: Language) -> str:
    """Gold examples from the other languages only, so every language is labeled the same way."""
    labels = gold()
    rng = random.Random(0)
    chosen = []
    for code in sorted({code for code, _ in labels} - {lang.code}):
        source = PAIRS / f"{code}.parquet"
        if not source.exists():
            continue
        ids = {sid: label for (c, sid), label in labels.items() if c == code}
        rows = duckdb.sql(f"select id, text, translations from '{source}' where id in ({','.join(map(str, ids))})"
                          " order by id").fetchall()
        for label, k in SHOTS.items():
            pool = [r for r in rows if ids[r[0]] == label and r[2]]
            chosen += [(text, first_translation(tr), label) for _, text, tr in rng.sample(pool, min(k, len(pool)))]
    rng.shuffle(chosen)
    return "\n".join(f"- {text} ({translation}) -> {label}" for text, translation, label in chosen)


def ask(model_name: str, prompt: str) -> dict:
    body = json.dumps({"model": model_name, "stream": False, "think": False, "format": ANSWER,
                       "options": {"temperature": 0, "seed": 0},
                       "messages": [{"role": "user", "content": prompt}]}).encode()
    request = urllib.request.Request(OLLAMA, body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        return json.loads(json.loads(response.read())["message"]["content"])


def label_file(lang: Language, model_name: str) -> tuple[str, str]:
    examples = shots(lang)
    prompt_hash = hashlib.sha256((PROMPT + examples).encode()).hexdigest()[:12]
    return examples, LABELS / f"{lang.code}.{model_name.replace(':', '_').replace('/', '_')}.{prompt_hash}.jsonl"


def label(lang: Language, top: int, model_name: str, learner_names: dict[str, str]) -> None:
    examples, path = label_file(lang, model_name)
    done = set()
    if path.exists():
        done = {json.loads(line)["sid"] for line in path.read_text().splitlines() if line.strip()}
    con = corpus.connect(lang)
    scores = corpus.work("scores") / f"{lang.code}.parquet"
    rows = con.sql(f"""select p.id, p.text, p.translations from pairs p join '{scores}' s on s.sid = p.id
        where p.id in (select sid from usable) order by s.cheap desc, p.id limit {top}""").fetchall()
    todo = [r for r in rows if r[0] not in done]
    print(f"{lang.code}: {len(rows) - len(todo)} of {len(rows)} already labeled in {path.name}", flush=True)
    LABELS.mkdir(exist_ok=True)
    with path.open("a") as out:
        for k, (sid, text, translations) in enumerate(todo, 1):
            answer = ask(model_name, PROMPT.format(language=lang.name, examples=examples, text=text,
                                                   translation=first_translation(translations)))
            out.write(json.dumps({"sid": sid, **answer}, ensure_ascii=False) + "\n")
            out.flush()
            if k % 250 == 0:
                print(f"{k}/{len(todo)}", flush=True)


def llm_scores(lang: Language, model_name: str) -> dict[int, float]:
    """LLM scores 0-1 from the current prompt's label file, if any."""
    _, path = label_file(lang, model_name)
    if not path.exists():
        return {}
    return {row["sid"]: row["score"] / 10 for row in map(json.loads, path.read_text().splitlines()) if row}

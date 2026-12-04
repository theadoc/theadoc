"""Write a language's datasets into src/datasets/.

Target dataset tatoeba-<lang> (kind tatoeba-target):
  flemmas.json        [[flemma, upos], ...] in code point order of the internal
                      flemma; a flemma's index is its id. Flemmas are written in
                      display form (normalize.display: "_" becomes a space), the
                      value of the view's `<lang>-word:` signal refs
  freq.json           {"source", "license", "rank": [rank per flemma index]}; ranks
                      derived from wordfreq are CC BY-SA 4.0, so they live only here
  aliases.json        {old flemma: new flemma} for keys in a learner's history
  bands/band-NN.json  sentences whose rarest learnable flemma falls in band NN:
                      [sid, text, owner, tokens, cheap, llm]; tokens are
                      [start, end, flemma index] for learnable tokens only, plus an
                      English gloss word in small-corpus mode
Gloss dataset tatoeba-gloss-<learner> (kind tatoeba-gloss):
  <lang>/band-NN.json {sid: [[text, translation sid, via, owner], ...]}, at most 3, direct first

Licence boundary (see doc/tatoeba-reading.md): every value written here comes
from Tatoeba, from the adapter's lemma and UPOS of an attested token, from
wordfreq ranks (in freq.json only), from Tatoeba-aligned English glosses, or
from our own scores. `ROW_FIELDS` and `TOKEN_FIELDS` pin that shape and the
tests check it.
"""

import json
import shutil
from collections import Counter, defaultdict

from . import corpus, normalize, parse, rank, report
from .config import BAND_CUTS, CORE, DATASETS, Language, band
from .dump import manifest

ROW_FIELDS = ("sid", "text", "owner", "tokens", "cheap", "llm")
TOKEN_FIELDS = ("start", "end", "flemma")
SMALL_CORPUS_TOKEN_FIELDS = (*TOKEN_FIELDS, "gloss")
MAX_TRANSLATIONS = 3
# The best sentences per rarest word. Every word keeps enough sentences in which
# it is the newest one, and a session downloads megabytes, not tens of them.
MAX_PER_WORD = 25
TATOEBA_LICENSE = "CC BY 2.0 FR"
TATOEBA_LICENSE_URL = "https://creativecommons.org/licenses/by/2.0/fr/"


def dump_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def yaml_value(value) -> str:
    # JSON strings and flow mappings are valid YAML.
    return json.dumps(value, ensure_ascii=False)


def write_dataset_yml(folder, fields: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "dataset.yml").write_text("".join(f"{k}: {yaml_value(v)}\n" for k, v in fields.items() if v is not None))


def glosses(lang: Language) -> dict[tuple[int, int], str]:
    """English words aligned to each token, for small-corpus mode."""
    import duckdb
    from .freq import alignments
    rows = duckdb.sql(f"""select sid, idx, string_agg(word, ' ' order by word) from '{alignments(lang)}'
        group by sid, idx""").fetchall()
    return {(sid, idx): words for sid, idx, words in rows}


def build(lang: Language, learner_names: dict[str, str], model_name: str) -> None:
    mode = report.mode(lang)
    if mode == "none":
        raise SystemExit(f"{lang.code} has mode none: no dataset")
    date = manifest()["date"]
    con = corpus.connect(lang)
    freq = corpus.work("freq") / f"{lang.code}.parquet"
    scores = corpus.work("scores") / f"{lang.code}.parquet"
    if not scores.exists():
        raise SystemExit(f"No scores for {lang.code}: run `tatoeba score {lang.code}`")
    llm = rank.llm_scores(lang, model_name)

    # Learnable flemmas that can be fact keys, with their most common UPOS.
    ranked = {f: r for f, r in con.sql(f"select flemma, rank from '{freq}'").fetchall() if normalize.keyable(f)}
    upos = defaultdict(Counter)
    for flemma, tag, n in con.sql("""select flemma, upos, count(*) from tok
            where sid in (select sid from usable) group by all""").fetchall():
        upos[flemma][tag] += n
    flemmas = sorted(ranked)
    index = {f: i for i, f in enumerate(flemmas)}

    small = mode == "small-corpus"
    gloss = glosses(lang) if small else {}
    free = set(lang.free_upos)
    rows = con.sql("""select p.id, p.text, p.owner, p.translations, list(t.idx order by t.idx), list(t.flemma order by t.idx),
            list(t.upos order by t.idx), list(t.start order by t.idx), list(t."end" order by t.idx), s.cheap
        from pairs p join tok t on t.sid = p.id join '""" + str(scores) + """' s on s.sid = p.id
        where p.id in (select sid from usable) group by all order by p.id""").fetchall()
    candidates = defaultdict(list)
    for sid, text, owner, trs, idxs, fls, ups, starts, ends, cheap in rows:
        tokens, rarest, newest = [], 0, None
        for idx, flemma, tag, start, end in zip(idxs, fls, ups, starts, ends):
            if tag in free or flemma not in index or start is None:
                continue
            token = [start, end, index[flemma]]
            if small:
                token.append(gloss.get((sid, idx), ""))
            tokens.append(token)
            if ranked[flemma] > rarest:
                rarest, newest = ranked[flemma], flemma
        if not tokens:
            continue
        worth = llm.get(sid, cheap)
        candidates[newest].append((worth, sid, rarest, [sid, text, owner, tokens, round(cheap, 4), llm.get(sid)], trs))
    bands = defaultdict(list)
    translations = {learner: defaultdict(dict) for learner in lang.learners}
    for group in candidates.values():
        group.sort(key=lambda c: (-c[0], c[1]))
        for _, sid, rarest, row, trs in (group if small else group[:MAX_PER_WORD]):
            nn = band(rarest)
            bands[nn].append(row)
            for learner in lang.learners:
                chosen = [t for t in trs if t["lang"] == learner][:MAX_TRANSLATIONS]
                if chosen:
                    translations[learner][nn][str(sid)] = [[t["text"], t["id"], t["via"], t["owner"]] for t in chosen]
    for rows_ in bands.values():
        rows_.sort(key=lambda row: row[0])

    target = DATASETS / f"tatoeba-{lang.code}"
    shutil.rmtree(target / "files", ignore_errors=True)
    (target / "files" / "bands").mkdir(parents=True)
    files = target / "files"
    (files / "flemmas.json").write_text(dump_json([[normalize.display(f), upos[f].most_common(1)[0][0] if upos[f] else "X"] for f in flemmas]))
    wordfreq = "corpus:wordfreq" in lang.freq
    sources = dict(con.sql(f"select source, count(*) from '{freq}' group by source").fetchall())
    (files / "freq.json").write_text(dump_json({
        "source": ", ".join(f"{s}: {n}" for s, n in sorted(sources.items())),
        "license": ("CC BY-SA 4.0: ranks derived from wordfreq (Robyn Speer et al.), "
                    "https://github.com/rspeer/wordfreq" if wordfreq else TATOEBA_LICENSE),
        "rank": [ranked[f] for f in flemmas],
    }))
    alias_path = CORE / "aliases" / f"{lang.code}.json"
    aliases = json.loads(alias_path.read_text()) if alias_path.exists() else {}
    (files / "aliases.json").write_text(dump_json({normalize.display(old): normalize.display(new) for old, new in aliases.items()}))
    for nn, sentences in sorted(bands.items()):
        (files / "bands" / f"band-{nn:02d}.json").write_text(dump_json(sentences))

    meta = {
        "language": lang.code, "name": lang.name, "dir": lang.dir, "mode": mode, "dumpDate": date,
        "adapter": parse.current(lang).name, "learners": list(lang.learners),
        "bands": [{"band": nn, "sentences": len(bands[nn]), "maxRank": (BAND_CUTS + (None,))[nn]} for nn in sorted(bands)],
        "flemmas": len(flemmas), "tokenFields": list(SMALL_CORPUS_TOKEN_FIELDS if small else TOKEN_FIELDS),
        "rowFields": list(ROW_FIELDS),
    }
    write_dataset_yml(target, {
        "title": f"{lang.name} sentences",
        "kind": "tatoeba-target",
        "source": f"Tatoeba sentences by their contributors (dump of {date})",
        "sourceUrl": "https://tatoeba.org/",
        "license": TATOEBA_LICENSE + ("; frequency ranks CC BY-SA 4.0" if wordfreq else ""),
        "licenseUrl": TATOEBA_LICENSE_URL,
        "notice": (f"Each sentence is credited to its Tatoeba contributor in the view. Lemmas from {meta['adapter']}. "
                   + ("Frequency ranks (freq.json) derive from wordfreq by Robyn Speer et al., CC BY-SA 4.0. " if wordfreq else "")
                   + ("Word glosses come from automatic alignment with the English Tatoeba translations. " if small else "")),
        "meta": meta,
    })
    print(f"{target}: {len(flemmas)} flemmas, " + ", ".join(f"band {nn}: {len(s)}" for nn, s in sorted(bands.items())))

    for learner, by_band in translations.items():
        folder = DATASETS / f"tatoeba-gloss-{learner}"
        shutil.rmtree(folder / "files" / lang.code, ignore_errors=True)
        (folder / "files" / lang.code).mkdir(parents=True)
        for nn, entries in sorted(by_band.items()):
            (folder / "files" / lang.code / f"band-{nn:02d}.json").write_text(dump_json(entries))
        targets = sorted(p.name for p in (folder / "files").iterdir() if p.is_dir())
        write_dataset_yml(folder, {
            "title": f"{learner_names[learner]} translations",
            "kind": "tatoeba-gloss",
            "source": f"Tatoeba translations by their contributors (dump of {date})",
            "sourceUrl": "https://tatoeba.org/",
            "license": TATOEBA_LICENSE,
            "licenseUrl": TATOEBA_LICENSE_URL,
            "notice": "Each translation is credited to its Tatoeba contributor in the view. "
                      "A translation marked with a pivot language was reached through that language.",
            "meta": {"language": learner, "name": learner_names[learner], "targets": targets},
        })
        print(f"{folder}: {sum(len(e) for e in by_band.values())} {lang.code} sentences")

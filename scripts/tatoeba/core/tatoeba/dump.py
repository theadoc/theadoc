"""Tatoeba exports: fetch, manifest check, ingest and per-language pairs.

Tatoeba overwrites its exports weekly. The manifest records the dump date and
the SHA-256 of each input file, and every later stage refuses to run when the
files no longer match it.
"""

import hashlib
import json
import shutil
import tarfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import duckdb

from .config import WORK, Language

EXPORTS = "https://downloads.tatoeba.org/exports/"
FILES = {
    "sentences_detailed.csv": "sentences_detailed.tar.bz2",
    "links.csv": "links.tar.bz2",
    "sentences_with_audio.csv": "sentences_with_audio.tar.bz2",
    "tags.csv": "tags.tar.bz2",
    "user_languages.csv": "user_languages.tar.bz2",
    "users_sentences.csv": "users_sentences.csv",
}
RAW = WORK / "raw"
MANIFEST = WORK / "manifest.json"
DB = WORK / "tatoeba.duckdb"
PAIRS = WORK / "pairs"

TSV = "delim='\t', header=false, quote='', escape='', nullstr='\\N'"
SOURCES = {
    "sentences_raw": ("sentences_detailed.csv",
        "{'id':'BIGINT','lang':'VARCHAR','text':'VARCHAR','owner':'VARCHAR','added':'VARCHAR','modified':'VARCHAR'}", ""),
    "links_raw": ("links.csv", "{'a':'BIGINT','b':'BIGINT'}", ""),
    "audio_raw": ("sentences_with_audio.csv",
        "{'audio_id':'BIGINT','sid':'BIGINT','speaker':'VARCHAR','license':'VARCHAR','attribution_url':'VARCHAR'}", ""),
    "tags_raw": ("tags.csv", "{'sid':'BIGINT','tag':'VARCHAR'}", ""),
    # Free-text details contain escaped newlines; the broken continuation lines are skipped.
    "user_languages_raw": ("user_languages.csv",
        "{'lang':'VARCHAR','level':'VARCHAR','username':'VARCHAR','details':'VARCHAR'}",
        ", ignore_errors=true, strict_mode=false"),
    "reviews_raw": ("users_sentences.csv",
        "{'username':'VARCHAR','sid':'BIGINT','review':'INT','added':'VARCHAR','modified':'VARCHAR'}", ""),
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def fetch(source: Path | None, date: str | None) -> None:
    """Download the exports, or copy them from a folder, and write the manifest."""
    RAW.mkdir(parents=True, exist_ok=True)
    for name, remote in FILES.items():
        target = RAW / name
        if source:
            shutil.copyfile(source / name, target)
            continue
        archive = RAW / remote
        print(f"downloading {remote}", flush=True)
        with urllib.request.urlopen(EXPORTS + remote, timeout=600) as response, archive.open("wb") as out:
            shutil.copyfileobj(response, out)
            modified = response.headers.get("Last-Modified")
        if remote.endswith(".tar.bz2"):
            with tarfile.open(archive) as tar:
                member = next(m for m in tar.getmembers() if Path(m.name).name == name)
                with tar.extractfile(member) as f, target.open("wb") as out:
                    shutil.copyfileobj(f, out)
            archive.unlink()
        if modified and not date:
            date = datetime.strptime(modified, "%a, %d %b %Y %H:%M:%S %Z").date().isoformat()
    if not date:
        raise SystemExit("Pass --date with the dump date of the copied exports")
    files = {}
    for name in FILES:
        stat = (RAW / name).stat()
        files[name] = {"sha256": sha256(RAW / name), "size": stat.st_size, "mtime_ns": stat.st_mtime_ns}
    MANIFEST.write_text(json.dumps({"date": date, "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                    "files": files}, indent=2) + "\n")
    print(f"manifest for the dump of {date}")


def manifest() -> dict:
    """The manifest, after checking that every input still matches it."""
    if not MANIFEST.exists():
        raise SystemExit("No manifest: run `tatoeba fetch` first")
    data = json.loads(MANIFEST.read_text())
    for name, expected in data["files"].items():
        path = RAW / name
        if not path.exists():
            raise SystemExit(f"{name} is missing; run `tatoeba fetch` again")
        stat = path.stat()
        # Rehash only when the file looks changed: rehashing 1 GB at every stage is slow.
        if (stat.st_size, stat.st_mtime_ns) != (expected["size"], expected["mtime_ns"]) \
                and sha256(path) != expected["sha256"]:
            raise SystemExit(f"{name} does not match the manifest of {data['date']}; run `tatoeba fetch` again")
    return data


def connect(read_only: bool = True) -> duckdb.DuckDBPyConnection:
    date = manifest()["date"]
    if not DB.exists():
        raise SystemExit("No database: run `tatoeba ingest` first")
    con = duckdb.connect(str(DB), read_only=read_only)
    built = con.sql("select date from build").fetchall()[0][0]
    if built != date:
        raise SystemExit(f"The database holds the dump of {built}, the manifest {date}: run `tatoeba ingest`")
    return con


def ingest() -> None:
    date = manifest()["date"]
    DB.unlink(missing_ok=True)
    con = duckdb.connect(str(DB))
    for table, (file, columns, extra) in SOURCES.items():
        con.sql(f"create table {table} as select * from read_csv('{RAW / file}', {TSV}, columns={columns}{extra})")
    con.sql("create table sentences as select id, lang, text, owner from sentences_raw where lang is not null")
    # Links are stored in both directions, and some point to deleted sentences.
    con.sql("""create table links as select distinct a, b from links_raw
        where a in (select id from sentences) and b in (select id from sentences)""")
    con.sql("create table audio as select * from audio_raw where sid in (select id from sentences)")
    con.sql("""create table natives as
        select distinct username, lang from user_languages_raw where level = '5' and lang is not null""")
    con.sql("""create table sentence_quality as
        select s.id, n.username is not null native_owner,
            coalesce(r.neg, 0) negative_reviews, coalesce(t.flagged, false) flagged
        from sentences s
        left join natives n on n.username = s.owner and n.lang = s.lang
        left join (select sid, count(*) filter (where review < 0) neg from reviews_raw group by sid) r on r.sid = s.id
        left join (select sid, true flagged from tags_raw
                   where tag in ('@needs native check', '@check translation', '@check') group by sid) t on t.sid = s.id""")
    con.sql("create index links_a on links(a)")
    for table in ("sentences_raw", "links_raw", "audio_raw", "user_languages_raw", "reviews_raw"):
        con.sql(f"drop table {table}")
    con.sql("create table build as select ?::varchar date", params=[date])
    for table in ("sentences", "links", "audio", "natives", "sentence_quality"):
        print(table, con.sql(f"select count(*) from {table}").fetchall()[0][0])
    con.close()


def pairs(lang: Language) -> Path:
    """Target sentences with their translations into each learner language.

    Direct translations come from links. A sentence with no direct translation
    into a learner language gets pivot translations through `lang.pivot`.
    """
    con = connect()
    con.sql(f"""create temp table t as select s.id, s.text, s.owner, q.native_owner, q.negative_reviews, q.flagged
        from sentences s join sentence_quality q using (id) where s.lang = '{lang.code}'""")
    parts = []
    for learner in lang.learners:
        con.sql(f"""create or replace temp table direct_{learner} as
            select l.a sid, '{learner}' lang, b.id tid, b.text, b.owner, 'direct' via
            from links l join sentences b on b.id = l.b and b.lang = '{learner}' where l.a in (select id from t)""")
        parts.append(f"select * from direct_{learner}")
        if lang.pivot and lang.pivot != learner:
            parts.append(f"""select distinct l1.a sid, '{learner}' lang, b.id tid, b.text, b.owner, '{lang.pivot}' via
                from links l1
                join sentences p on p.id = l1.b and p.lang = '{lang.pivot}'
                join links l2 on l2.a = p.id
                join sentences b on b.id = l2.b and b.lang = '{learner}'
                where l1.a in (select id from t) and l1.a not in (select sid from direct_{learner})""")
    con.sql(f"create temp table tr as {' union all '.join(parts)}")
    # The number of languages a sentence was translated into is a free popularity signal.
    con.sql("""create temp table reach as select l.a sid, count(distinct s.lang) n_langs
        from links l join sentences s on s.id = l.b where l.a in (select id from t) group by l.a""")
    con.sql("create temp table aud as select sid, count(*) n_audio from audio where sid in (select id from t) group by sid")
    PAIRS.mkdir(parents=True, exist_ok=True)
    out = PAIRS / f"{lang.code}.parquet"
    con.sql(f"""copy (
        select t.*, coalesce(r.n_langs, 0) n_langs, coalesce(a.n_audio, 0) n_audio,
            list({{'lang': tr.lang, 'id': tr.tid, 'text': tr.text, 'owner': tr.owner, 'via': tr.via}}
                 order by tr.lang, tr.via <> 'direct', tr.tid) filter (where tr.tid is not null) translations
        from t left join reach r on r.sid = t.id left join aud a on a.sid = t.id left join tr on tr.sid = t.id
        group by all order by t.id
    ) to '{out}' (format parquet)""")
    print(duckdb.sql(f"""select count(*) sentences, count(*) filter (where len(translations) > 0) translated,
        count(*) filter (where list_contains(list_transform(translations, lambda x: x.via), 'direct')) with_direct
        from '{out}'"""))
    return out

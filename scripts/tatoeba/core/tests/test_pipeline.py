import json
import os

import duckdb
import pytest

from tatoeba import config, dump, normalize, pack
from tatoeba.parse import spans


def test_flemmas_normalize_per_script():
    assert normalize.flemma("latn", "Perché", "SCONJ") == "perché"
    assert normalize.flemma("latn", "Roma", "PROPN") == "Roma"
    assert normalize.flemma("latn", "perché", "ADV") == "perché"
    # Arabic: diacritics and tatweel go, alef forms, alef maksura and ta marbuta unify.
    assert normalize.flemma("arab", "أَكَلَ", "VERB") == "اكل"
    assert normalize.flemma("arab", "مدرسة", "NOUN") == normalize.flemma("arab", "مدرسه", "NOUN")
    assert normalize.flemma("arab", "على", "ADP") == "علي"
    assert normalize.flemma("latn", "Học sinh", "NOUN") == "học_sinh"
    assert normalize.keyable(normalize.flemma("latn", "học sinh", "NOUN"))


def test_vocabulary_keys_exclude_spacing_and_invisible_controls():
    assert normalize.keyable("perché")
    assert normalize.keyable("عامل")
    assert normalize.keyable("می‌خواهم")
    for bad in ("", "a/b", "per ché", "x‮y", "..", "a:b", "perché"):
        assert not normalize.keyable(bad), bad


def test_spans_keep_given_offsets_and_find_the_rest():
    text = "Tom thích học sinh."
    assert spans(text, ["Tom", "thích", "học sinh", "."], [None] * 4, [None] * 4) == [(0, 3), (4, 9), (10, 18), (18, 19)]
    # A multi-word token's words share the token span; a form not in the text gets none.
    assert spans("del", ["di", "il"], [0, 0], [3, 3]) == [(0, 3), (0, 3)]
    assert spans("abc", ["x"], [None], [None]) == [(None, None)]


def test_languages_load():
    languages, names = config.load()
    assert set(languages) >= {"ita", "vie", "arz"}
    assert languages["arz"].dir == "rtl" and languages["arz"].learners == ("eng", "deu")
    assert names["deu"] == "German"
    assert [config.band(r) for r in (1, 500, 501, 1000, 2001, 4999, 5001)] == [0, 0, 1, 1, 3, 4, 5]


@pytest.fixture
def raw(tmp_path, monkeypatch):
    """A tiny export with the real quirks: two-way links, links and audio to
    deleted sentences, and broken continuation lines in user_languages."""
    folder = tmp_path / "raw"
    folder.mkdir()
    files = {
        "sentences_detailed.csv": "1\tita\tCiao!\tanna\t\\N\t\\N\n2\teng\tHello!\tben\t\\N\t\\N\n"
                                  "3\tdeu\tHallo!\tcara\t\\N\t\\N\n4\tarz\tازيك؟\tdina\t\\N\t\\N\n",
        "links.csv": "1\t2\n2\t1\n2\t3\n3\t2\n4\t2\n2\t4\n1\t99\n99\t1\n",
        "sentences_with_audio.csv": "7\t1\tanna\tCC BY 4.0\t\\N\n8\t99\tx\t\\N\t\\N\n",
        "tags.csv": "2\tgreeting\n",
        "user_languages.csv": "ita\t5\tanna\tmy native\\\nlanguage\neng\t5\tben\t\\N\n",
        "users_sentences.csv": "ben\t1\t1\t\\N\t\\N\n",
    }
    for name, content in files.items():
        (folder / name).write_text(content)
    work = tmp_path / "work"
    monkeypatch.setattr(dump, "RAW", work / "raw")
    monkeypatch.setattr(dump, "MANIFEST", work / "manifest.json")
    monkeypatch.setattr(dump, "DB", work / "tatoeba.duckdb")
    monkeypatch.setattr(dump, "PAIRS", work / "pairs")
    return folder


def test_ingest_handles_the_export_quirks(raw):
    dump.fetch(raw, "2026-11-28")
    dump.ingest()
    con = duckdb.connect(str(dump.DB), read_only=True)
    assert con.sql("select count(*) from links").fetchall()[0][0] == 6
    assert con.sql("select count(*) from audio").fetchall()[0][0] == 1
    assert con.sql("select username from natives order by 1").fetchall() == [("anna",), ("ben",)]
    con.close()

    languages, _ = config.load()
    out = dump.pairs(languages["arz"])
    (translations,) = duckdb.sql(f"select translations from '{out}'").fetchall()[0]
    # English is linked directly; German has no direct link, so the pivot through English is used and marked.
    assert sorted(translations, key=lambda t: t["lang"]) == [
        {"lang": "deu", "id": 3, "text": "Hallo!", "owner": "cara", "via": "eng"},
        {"lang": "eng", "id": 2, "text": "Hello!", "owner": "ben", "via": "direct"},
    ]


def test_stages_refuse_a_changed_dump(raw):
    dump.fetch(raw, "2026-11-28")
    path = dump.RAW / "links.csv"
    path.write_text(path.read_text() + "5\t6\n")
    os.utime(path, ns=(1, 1))
    with pytest.raises(SystemExit, match="does not match the manifest"):
        dump.manifest()


def test_pack_shapes_stay_within_the_licence_boundary():
    # Only Tatoeba text, attested lemma ids, spans, aligned English words and our scores.
    assert pack.ROW_FIELDS == ("sid", "text", "owner", "tokens", "cheap", "llm")
    assert pack.TOKEN_FIELDS == ("start", "end", "flemma")
    assert pack.SMALL_CORPUS_TOKEN_FIELDS == ("start", "end", "flemma", "gloss")


def test_written_datasets_match_the_declared_shapes():
    for folder in sorted(config.DATASETS.glob("tatoeba-*")):
        if folder.name.startswith("tatoeba-gloss-"):
            continue
        meta = json.loads(next(line for line in (folder / "dataset.yml").read_text().splitlines()
                               if line.startswith("meta: "))[6:])
        flemmas = json.loads((folder / "files" / "flemmas.json").read_text())
        assert all(len(row) == 2 and normalize.keyable(row[0]) for row in flemmas)
        width = len(meta["tokenFields"])
        for band_file in (folder / "files" / "bands").glob("band-*.json"):
            for row in json.loads(band_file.read_text()):
                assert len(row) == len(pack.ROW_FIELDS)
                assert all(len(token) == width and 0 <= token[2] < len(flemmas) for token in row[3])

"""Paths and the per-language configuration rows."""

import tomllib
from dataclasses import dataclass
from pathlib import Path

CORE = Path(__file__).resolve().parents[1]
TATOEBA = CORE.parent
REPO = TATOEBA.parents[1]
WORK = TATOEBA / "work"
ADAPTERS = TATOEBA / "adapters"
DATASETS = REPO / "src" / "datasets"
COMMON_SCHEMA = REPO / "vendor" / "thia-gestalts" / "common" / "v3.json"
APP = "example.thia.vizint"

OPEN_UPOS = ("NOUN", "VERB", "ADJ", "ADV")
BAND_CUTS = (500, 1000, 2000, 3000, 5000)


@dataclass(frozen=True)
class Language:
    code: str
    name: str
    script: str
    dir: str
    adapter: str
    adapter_lang: str
    freq: tuple[str, ...]
    learners: tuple[str, ...]
    pivot: str | None
    min_translation_langs: int
    free_upos: tuple[str, ...]
    mode: str
    wordfreq: str | None = None


def load(path: Path = CORE / "languages.toml") -> tuple[dict[str, Language], dict[str, str]]:
    data = tomllib.loads(path.read_text())
    names = data.pop("learner_names")
    languages = {}
    for code, row in data.items():
        row = dict(row)
        for field in ("freq", "learners", "free_upos"):
            row[field] = tuple(row[field])
        languages[code] = Language(code=code, **row)
        for strategy in languages[code].freq:
            if strategy not in ("corpus:wordfreq", "project:eng", "internal"):
                raise ValueError(f"{code}: unknown frequency strategy {strategy}")
        if "corpus:wordfreq" in languages[code].freq and not languages[code].wordfreq:
            raise ValueError(f"{code}: corpus:wordfreq needs a wordfreq language code")
        if languages[code].mode not in ("auto", "i+1", "small-corpus", "none"):
            raise ValueError(f"{code}: unknown mode {languages[code].mode}")
    return languages, names


def band(rank: int) -> int:
    """Frequency band of a rank (1-based): 0 for ranks up to 500, and so on."""
    return sum(rank > cut for cut in BAND_CUTS)

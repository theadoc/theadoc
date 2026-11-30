"""Flemma normalization per script, and the fact-key check.

A flemma is a lemma with the part of speech ignored. Normalization lives here, not
in the adapters, so that a change of adapter changes only lemmas, and the alias
table can be built by comparing flemmas.
"""

import json
import re
import unicodedata
from functools import cache

from .config import APP, COMMON_SCHEMA

# Arabic: drop diacritics and tatweel, and unify the letters whose spelling varies
# in Egyptian writing: alef forms, final alef maksura / ya, ta marbuta / ha.
ARABIC_DIACRITICS = re.compile("[ً-ْٰـ]")
WHITESPACE = re.compile(r"\s+")
ARABIC_LETTERS = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه"})


def flemma(script: str, lemma: str, upos: str) -> str:
    text = unicodedata.normalize("NFC", lemma.strip())
    if script == "arab":
        text = ARABIC_DIACRITICS.sub("", text).translate(ARABIC_LETTERS)
    elif upos != "PROPN":
        text = text.casefold()
    # Keys allow no spaces. Multi-syllable words, as in Vietnamese "học sinh",
    # join with "_" (underthesea's own convention); display() undoes it.
    text = WHITESPACE.sub("_", text)
    return unicodedata.normalize("NFC", text)


def display(flemma_: str) -> str:
    return flemma_.replace("_", " ")


@cache
def _key_pattern() -> re.Pattern:
    schema = json.loads(COMMON_SCHEMA.read_text())
    return re.compile(schema["$defs"]["learningTargetId"]["oneOf"][1]["pattern"])


def fact_id(lang: str, flemma_: str) -> str:
    return f"key:{APP}:word/{lang}/{flemma_}/recognize"


def keyable(lang: str, flemma_: str) -> bool:
    """Whether a flemma can be one segment of a fact key (common v3, NFC)."""
    if not flemma_ or "/" in flemma_:
        return False
    key = fact_id(lang, flemma_)
    return bool(_key_pattern().search(key)) and unicodedata.normalize("NFC", key) == key

"""Flemma normalization per script, and validation of stored word keys.

A flemma is a lemma with the part of speech ignored. Normalization lives here, not
in the adapters, so that a change of adapter changes only lemmas, and the alias
table can be built by comparing flemmas.
"""

import re
import unicodedata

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


def keyable(word: str) -> bool:
    """Whether a normalized word can be used as a vocabulary key."""
    return (
        word not in ("", ".", "..")
        and unicodedata.normalize("NFC", word) == word
        and all(
            ch not in "/:" and not ch.isspace()
            and (ch in "\u200c\u200d" or not unicodedata.category(ch).startswith("C"))
            for ch in word
        )
    )

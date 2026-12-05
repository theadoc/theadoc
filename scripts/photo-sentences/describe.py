"""Describe each photo in simple sentences per language with `claude -p`.

Uses the Claude Code login, not an API key. One call per photo writes every
language, so the image is read once. Results go to out/<photo id>.json.

  python3 describe.py                  # every photo of photo-scenes without output
  python3 describe.py TfeZvV35e8I      # one photo
  python3 describe.py --force --level B1 -n 6 --model opus
"""

import argparse
import json
import subprocess
import sys

from photos import HERE, OUT, SCENES

LANGUAGES = ["German", "Levantine Arabic", "Italian", "Vietnamese"]
PROMPT = (HERE / "prompt.md").read_text()

SCHEMA = {
    "type": "object",
    "properties": {
        "descriptions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "language": {"type": "string", "enum": LANGUAGES},
                    "sentences": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "text": {"type": "string"},
                                "words": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {"form": {"type": "string"}, "lemma": {"type": "string"}},
                                        "required": ["form", "lemma"],
                                    },
                                },
                            },
                            "required": ["text", "words"],
                        },
                    },
                },
                "required": ["language", "sentences"],
            },
        }
    },
    "required": ["descriptions"],
}


def describe(photo: dict, level: str, n: int, model: str) -> dict:
    image = (SCENES / photo["path"]).resolve()
    prompt = PROMPT.format(image_path=image, level=level, n=n, languages=", ".join(LANGUAGES))
    command = ["claude", "-p", prompt, "--model", model, "--allowedTools", "Read",
               "--output-format", "json", "--json-schema", json.dumps(SCHEMA)]
    result = subprocess.run(command, capture_output=True, text=True, cwd=HERE)
    if result.returncode != 0:
        raise RuntimeError(result.stderr or result.stdout)
    envelope = json.loads(result.stdout)
    data = envelope.get("structured_output") or json.loads(envelope["result"])
    languages = {d["language"] for d in data["descriptions"]}
    if languages != set(LANGUAGES):
        raise RuntimeError(f"languages {sorted(languages)}")
    return {"photo": photo["id"], "level": level, "model": model, **data}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("photos", nargs="*", help="photo IDs; all by default")
    ap.add_argument("--level", default="A2")
    ap.add_argument("-n", type=int, default=4, help="sentences per language")
    ap.add_argument("--model", default="sonnet")
    ap.add_argument("--force", action="store_true", help="overwrite existing outputs")
    args = ap.parse_args()
    photos = json.loads((SCENES / "photos.json").read_text())
    if args.photos:
        photos = [p for p in photos if p["id"] in args.photos]
    OUT.mkdir(exist_ok=True)
    failed = 0
    for photo in photos:
        out = OUT / f"{photo['id']}.json"
        if out.exists() and not args.force:
            continue
        print(f"run  {photo['id']}", flush=True)
        try:
            result = describe(photo, args.level, args.n, args.model)
        except Exception as error:
            failed += 1
            print(f"FAIL {photo['id']}: {error}", file=sys.stderr)
            continue
        out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

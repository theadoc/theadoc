"""Adds Wikidata item IDs to the world-countries map and the world-flags deck,
so views can report places as `wikidata:Q…` signal refs.

Download geojson/ne_50m_admin_0_countries.geojson from
https://github.com/nvkelso/natural-earth-vector (public domain), then run:

    python3 scripts/geo-wikidata.py <ne_50m_admin_0_countries.geojson>

Countries join on Natural Earth ADM0_A3, flags on ISO 3166 alpha-2 via
ISO_A2_EH. A few flags of territories Natural Earth merges into another
country take their IDs from FLAG_EXTRAS.
"""

import json
import sys
from pathlib import Path

DATASETS = Path(__file__).resolve().parent.parent / "src" / "datasets"
# Territories without their own Natural Earth admin-0 feature.
FLAG_EXTRAS = {"CC": "Q36004", "CX": "Q31063", "GI": "Q1410", "TK": "Q36823"}

admin0 = [f["properties"] for f in json.loads(Path(sys.argv[1]).read_text())["features"]]
by_a3 = {p["ADM0_A3"]: p["WIKIDATAID"] for p in admin0}
by_a2 = {}
# Several features can share an ISO_A2_EH (dependencies listed under their
# sovereign's code); the feature whose own code matches ISO_A3_EH wins.
for p in sorted(admin0, key=lambda p: p["ADM0_A3"] == p["ISO_A3_EH"]):
    if p["ISO_A2_EH"] != "-99":
        by_a2[p["ISO_A2_EH"]] = p["WIKIDATAID"]

map_path = DATASETS / "world-countries" / "files" / "map.geo.json"
geo = json.loads(map_path.read_text())
for feature in geo["features"]:
    props = feature["properties"]
    props["wikidata"] = by_a3[props["code"]]
map_path.write_text(json.dumps(geo, ensure_ascii=False))

flags_path = DATASETS / "world-flags" / "files" / "flags.json"
flags = json.loads(flags_path.read_text())
for flag in flags:
    flag["wikidata"] = FLAG_EXTRAS.get(flag["code"]) or by_a2[flag["code"]]
flags_path.write_text(json.dumps(flags, ensure_ascii=False, indent=2) + "\n")

print(f"{len(geo['features'])} countries, {len(flags)} flags")

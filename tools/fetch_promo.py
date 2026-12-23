"""Fetch the scans of the promo frames from swudb.com: the circle Prize frame and the metal
year-badge frames (gold, silver, blue).

Each scan is saved to source-cards/promo/<style>/<kind>/<SET>-<number>.png (gitignored: official
scans stay on this computer), with its swudb printing info beside it in info.json.

Which printings wear which frame was found by looking at them (2026-12-21, see PRINTINGS): swudb
says only where a promo came from ("HMW RC Event Pack", "GC Prize Wall"), not its frame.

Usage: python -I tools/fetch_promo.py
"""
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "source-cards" / "promo"

# style -> printings (set, first number, last number); the kind (unit, unit-space, event, ...)
# comes from the printing info
PRINTINGS = {
    # Black, a starfield, white orbit lines and a round art window: placings and participation
    "prize": [("P25", 101, 103), ("P25", 113, 117), ("P26", 199, 203), ("P26", 234, 239),
              ("P26", 270, 275), ("P26", 284, 289)],
    # Full art, a year badge in the type bar, bars in metal
    "gold": [("P26", 279, 283)],
    "silver": [("P26", 228, 233), ("P26", 264, 269)],
    "blue": [("P26", 190, 198)],
    # IC27 store support kit: gunmetal bars, full art (not used yet)
    "gunmetal": [("P26", 277, 278)],
}


def info(set_code, number):
    for foil in (False, True):
        body = {"expansionAbbreviation": set_code, "cardNumber": str(number), "isFoil": foil, "language": "EN", "stamp": None}
        req = urllib.request.Request("https://swudb.com/api/card/getPrintingInfo", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "User-Agent": "card-creator"})
        try:
            return json.load(urllib.request.urlopen(req))
        except Exception:
            continue
    return None


def kind_of(p):
    kind = p["cardTypeDescription"].lower()
    if kind == "unit" and p.get("arenaDescription") == "Space":
        return "unit-space"
    if kind == "upgrade" and "Fortification" in (p.get("traits") or []):
        return "fortification"
    return kind


def main():
    for style, ranges in PRINTINGS.items():
        for set_code, lo, hi in ranges:
            for number in range(lo, hi + 1):
                p = info(set_code, number)
                if not p:
                    print(f"{style} {set_code} {number}: no printing")
                    continue
                folder = OUT / style / kind_of(p)
                folder.mkdir(parents=True, exist_ok=True)
                to = folder / f"{set_code}-{number}.png"
                if not to.exists():
                    url = "https://swudb.com/images" + p["frontImagePath"]
                    to.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "card-creator"})).read())
                    time.sleep(0.2)
                meta = folder / "info.json"
                known = json.loads(meta.read_text("utf-8")) if meta.exists() else {}
                known[to.stem] = {k: p.get(k) for k in ("cardName", "title", "isUnique", "cost", "power", "hitPoints", "aspects", "releaseSource")}
                meta.write_text(json.dumps(known, indent=1), "utf-8")
                print(f"{style}/{kind_of(p)}/{to.name}: {p['cardName']}")


if __name__ == "__main__":
    main()

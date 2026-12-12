"""Downloads the engine's extra assets from CommunityDragon into engine/cache/ (gitignored).

    engine/.venv/Scripts/python.exe engine/scripts/fetch_assets.py [--force]

What it fetches (listed in squire_engine/extra_items.json):
- icons of items the app's set data doesn't have (consumables), into cache/icons/;
- the game fonts the number readers draw digits from (Beaufort for LoL Bold: gold, level, health,
  round; Gill Sans MT Pro Medium: XP), into cache/fonts/.

The app's own item and augment icons (assets/set-19/) are used as they are; this only adds what's
missing. Riot assets: never commit cache/.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent
MANIFEST = ENGINE / "squire_engine" / "extra_items.json"
CACHE = ENGINE / "cache"


def download(url: str, dest: Path, force: bool) -> bool:
    if dest.is_file() and dest.stat().st_size > 0 and not force:
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "tft-squire-engine"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    if not data:
        raise RuntimeError(f"empty download: {url}")
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.write_bytes(data)
    tmp.replace(dest)
    return True


def fetch(force: bool = False) -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    got = 0
    for it in manifest["items"]:
        got += download(manifest["base"] + it["source"], CACHE / "icons" / it["file"], force)
    for font in manifest["fonts"]:
        got += download(font["url"], CACHE / "fonts" / font["file"], force)
    total = len(manifest["items"]) + len(manifest["fonts"])
    print(f"engine assets: {got} downloaded, {total - got} already cached ({CACHE})")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="download again even if cached")
    try:
        fetch(ap.parse_args().force)
    except Exception as e:  # network errors: say what failed, plainly
        print(f"engine assets: download failed: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

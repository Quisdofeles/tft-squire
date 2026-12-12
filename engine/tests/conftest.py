"""Shared test setup: paths, the downloaded assets, one reader per resolution."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

ENGINE = Path(__file__).resolve().parent.parent
REPO = ENGINE.parent
sys.path.insert(0, str(ENGINE))

from squire_engine.reader import Paths  # noqa: E402

FIXTURES = ENGINE / "tests" / "fixtures"


@pytest.fixture(scope="session")
def paths() -> Paths:
    cache = ENGINE / "cache"
    if not all((cache / "fonts" / f).is_file() for f in ("beaufortforlol-bold.otf", "gillsansmtpro-medium.otf")):
        # The extra icons and the font come from CommunityDragon (not in git): fetch them once.
        sys.path.insert(0, str(ENGINE / "scripts"))
        import fetch_assets

        fetch_assets.fetch()
    return Paths(REPO / "assets", REPO / "data", cache)

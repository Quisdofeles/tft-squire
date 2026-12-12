"""Entry point for the packaged engine (PyInstaller can't start a package with -m)."""

import sys

from squire_engine.__main__ import main

if __name__ == "__main__":
    sys.exit(main())

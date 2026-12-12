"""Every C/C++ runtime DLL the engine build needs, and whether it ships with it.

    python engine/scripts/pe_imports.py <folder with squire-engine.exe>

Reads the import tables (normal + delay-load) of every .exe / .dll / .pyd in the folder. Microsoft's
C++ runtime (vcruntime*, msvcp*, concrt*, vcomp*, ...) isn't part of Windows: each one imported
must be in the folder. The Universal C Runtime (ucrtbase, api-ms-win-crt-*) is part of Windows 10
and 11 (the app needs Windows 10+ anyway). Prints one JSON line {"needed": [...], "missing": [...]};
exit 1 if anything is missing. Used by scripts/engine/check-clean.mjs.
"""

from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

REDIST = re.compile(r"^(vcruntime|msvcp|concrt|vcomp|vccorlib|msvcr|mfc)\d", re.IGNORECASE)


def imports(path: Path) -> list[str]:
    d = path.read_bytes()
    if d[:2] != b"MZ":
        return []
    pe = struct.unpack_from("<I", d, 0x3C)[0]
    if d[pe : pe + 4] != b"PE\0\0":
        return []
    nsec, optsz = struct.unpack_from("<H", d, pe + 6)[0], struct.unpack_from("<H", d, pe + 20)[0]
    opt = pe + 24
    dirs = opt + (112 if struct.unpack_from("<H", d, opt)[0] == 0x20B else 96)
    secs = []
    for i in range(nsec):
        s = opt + optsz + 40 * i
        vsize, va, rsize, raw = struct.unpack_from("<IIII", d, s + 8)
        secs.append((va, max(vsize, rsize), raw))

    def off(rva: int) -> int | None:
        for va, size, raw in secs:
            if va <= rva < va + size:
                return rva - va + raw
        return None

    names = []
    # (data directory index, descriptor size, offset of the name RVA): imports, delay imports
    for idx, step, name_at in ((1, 20, 12), (13, 32, 4)):
        rva = struct.unpack_from("<I", d, dirs + 8 * idx)[0]
        o = off(rva) if rva else None
        while o is not None and o + step <= len(d):
            n = struct.unpack_from("<I", d, o + name_at)[0]
            no = off(n) if n else None
            if no is None:
                break
            names.append(d[no : d.index(b"\0", no)].decode("ascii", "replace"))
            o += step
    return names


def main() -> int:
    root = Path(sys.argv[1])
    present = {p.name.lower() for p in root.rglob("*") if p.is_file()}
    needed: set[str] = set()
    for p in root.rglob("*"):
        if p.suffix.lower() in (".exe", ".dll", ".pyd"):
            needed.update(n.lower() for n in imports(p) if REDIST.match(n))
    missing = sorted(n for n in needed if n not in present)
    print(json.dumps({"needed": sorted(needed), "missing": missing}))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())

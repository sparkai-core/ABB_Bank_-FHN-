"""Smoke-test the production parser against local sample files."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.engine import parsing

SAMPLES = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples"


def main():
    files = sorted(SAMPLES.glob("*")) if SAMPLES.exists() else []
    if not files:
        print("No sample files found")
        return 1
    ok = 0
    for path in files:
        data = path.read_bytes()
        try:
            rows, kind, report = parsing.read_file(path.name, data)
            print(f"OK  {path.name:40} kind={kind:5} lines={len(rows):3} sheet={report.get('used_sheet')}")
            ok += 1
        except parsing.NoLinesError as err:
            print(f"MAP {path.name:40} {err}")
        except parsing.ReadError as err:
            print(f"ERR {path.name:40} {err}")
        except Exception as err:
            print(f"FAIL {path.name:40} {type(err).__name__}: {err}")
    print(f"\nParsed {ok}/{len(files)} files")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())

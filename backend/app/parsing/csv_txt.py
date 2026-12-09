"""CSV and plain-text table readers with encoding sniffing."""

from __future__ import annotations

import csv
import io


def decode_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "utf-16", "cp1254", "cp1251", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def read_csv(data: bytes, prefer_plain: bool = False) -> list[list[str]]:
    text = decode_text(data)
    sample = text[:2000]
    delimiter = "\t" if sample.count("\t") > sample.count(";") else ";" if sample.count(";") > sample.count(",") else ","
    if prefer_plain and sample.count(delimiter) < 1:
        return [[line.strip()] for line in text.splitlines() if line.strip()]
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    return [row for row in reader if any(str(cell).strip() for cell in row)]

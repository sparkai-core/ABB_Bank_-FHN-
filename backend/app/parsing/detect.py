"""Header and column detection for estimate tables."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

ALIASES = {
    "work": {"work", "name", "description", "item", "iş", "is", "tesvir", "təsvir", "ad", "наименование", "işin adı", "isin adi"},
    "unit": {"unit", "vahid", "ed", "ölçü", "olcu", "ед", "vahidi"},
    "qty": {"qty", "quantity", "miqdar", "miq", "кол", "say", "volume"},
    "rate": {"rate", "price", "qiymet", "qiymət", "vahidqiymet", "цена", "unit price", "unitprice"},
    "amount": {"amount", "sum", "mebleg", "məbləğ", "cemi", "cəmi", "сумма", "total"},
    "code": {"code", "kod", "шифр", "desn", "norm"},
}

NORM_CODE = re.compile(r"\b\d{2}-\d{2}-\d{3}-\d{2}\b")
MARKUP = re.compile(r"^(subtotal|total|cəmi|cemi|итого|сумма|overhead|profit|üstəlik|smeta)", re.I)


def field_of(cell: str) -> str | None:
    text = re.sub(r"[^0-9a-zəöüğışçа-я ]+", "", (cell or "").lower()).strip()
    if not text:
        return None
    compact = text.replace(" ", "")
    for field, aliases in ALIASES.items():
        if text in aliases or compact in aliases:
            return field
        if any(alias in text for alias in aliases if len(alias) > 3):
            return field
    return None


def detect_header(table: list[list[str]]) -> int:
    header_at = -1
    best = 1
    for index, raw in enumerate(table[:15]):
        score = len({field_of(cell) for cell in raw if field_of(cell)})
        if score > best:
            best = score
            header_at = index
    return header_at


def detect_columns(header_cells: list[str]) -> dict[str, int]:
    header_map: dict[str, int] = {}
    for column, cell in enumerate(header_cells or []):
        field = field_of(cell)
        if field and field not in header_map:
            header_map[field] = column
    return header_map


def as_number(value) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace("\u00a0", " ").replace(" ", "")
    text = text.replace(",", ".") if text.count(",") == 1 and text.count(".") == 0 else text.replace(",", "")
    text = re.sub(r"[^0-9eE+\-.]", "", text)
    if not text or text in {".", "-", "+"}:
        return None
    try:
        return float(Decimal(text))
    except (InvalidOperation, ValueError):
        return None


def rows_from_table(table: list[list[str]], override: dict | None = None) -> list[dict]:
    if not table:
        return []
    override = override or {}
    header_at = override.get("header_at")
    if header_at is None:
        header_at = detect_header(table)
    header_map = override.get("header_map")
    if header_map is None:
        header_map = detect_columns(table[header_at]) if header_at >= 0 else {}

    start = header_at + 1 if header_at >= 0 else 0
    rows = []
    for raw in table[start:]:
        cells = [str(cell or "").strip() for cell in raw]
        if not any(cells):
            continue
        joined = " ".join(cells)
        if MARKUP.search(joined) and as_number(cells[-1] if cells else "") is not None and len([c for c in cells if c]) <= 3:
            continue

        def pick(field: str) -> str:
            index = header_map.get(field)
            if index is None or index >= len(cells):
                return ""
            return cells[index]

        if header_map:
            name = pick("work")
            unit = pick("unit")
            qty = as_number(pick("qty"))
            rate = as_number(pick("rate"))
            amount = as_number(pick("amount"))
            code = pick("code") or (NORM_CODE.search(name or joined).group(0) if NORM_CODE.search(name or joined) else "")
        else:
            values = list(cells)
            amount = as_number(values[-1]) if values else None
            if amount is not None and values:
                values.pop()
            rate = as_number(values[-1]) if values else None
            if rate is not None and values:
                values.pop()
            qty = as_number(values[-1]) if values else None
            if qty is not None and values:
                values.pop()
            unit = values[-1] if values and len(values[-1]) <= 8 else ""
            if unit and values:
                values.pop()
            name = " ".join(values).strip()
            code = NORM_CODE.search(name).group(0) if name and NORM_CODE.search(name) else ""

        if not name or len(name) < 2:
            continue
        if qty is None:
            qty = 1.0
        rows.append({
            "name": name,
            "unit": unit or "",
            "qty": qty,
            "rate": rate,
            "amount": amount,
            "code": code or "",
            "part": "",
            "unit_note": "",
        })
    return rows

"""Unified file reader with magic-byte sniffing and clear errors."""

from __future__ import annotations

from app.config import get_settings
from app.parsing.csv_txt import read_csv
from app.parsing.detect import detect_columns, detect_header, rows_from_table
from app.parsing.excel import read_xls, read_xlsx
from app.parsing.pdf import read_pdf
from app.parsing.word import read_docx


def sniff(data: bytes) -> str:
    if len(data) >= 4 and data[0] == 0x50 and data[1] == 0x4B:
        return "zip"
    if len(data) >= 5 and data[0:4] == b"%PDF":
        return "pdf"
    if len(data) >= 8 and data[0:4] == b"\xd0\xcf\x11\xe0":
        return "ole"
    return ""


def extension(filename: str) -> str:
    return filename.lower().rsplit(".", 1)[-1] if "." in filename else ""


def load_sheets(filename: str, data: bytes) -> list[dict]:
    kind = extension(filename)
    magic = sniff(data)

    if magic == "ole":
        if kind in {"doc", "xls"}:
            if kind == "xls":
                return read_xls(data)
            raise ValueError("This is a legacy Word file. Save it as .docx and upload that.")
        if b"EncryptedPackage" in data[:8000]:
            raise ValueError("This file is password protected. Remove the password and upload again.")
        raise ValueError("This Office file could not be opened. Save it as .xlsx or .docx and upload that.")

    if kind in {"xlsx", "xlsm"} or (magic == "zip" and kind not in {"docx"}):
        if kind == "docx" or (magic == "zip" and b"word/" in data[:4000]):
            return [{"name": "Document", "hidden": False, "rows": read_docx(data)}]
        if kind == "xlsb" or b"xl/workbook.bin" in data:
            raise ValueError("Binary Excel (.xlsb) is not supported. Save as .xlsx and upload that.")
        if b"mimetype" in data[:200] and b"opendocument" in data[:400]:
            raise ValueError("This is an OpenDocument file. Save it as .xlsx or .docx and upload that.")
        try:
            return read_xlsx(data)
        except ValueError:
            if kind == "docx":
                return [{"name": "Document", "hidden": False, "rows": read_docx(data)}]
            raise

    if kind == "docx":
        return [{"name": "Document", "hidden": False, "rows": read_docx(data)}]
    if kind == "pdf" or magic == "pdf":
        return [{"name": "PDF", "hidden": False, "rows": read_pdf(data)}]
    if kind == "xls":
        return read_xls(data)
    if kind in {"csv", "txt", ""}:
        return [{"name": "Sheet1", "hidden": False, "rows": read_csv(data, prefer_plain=kind == "txt")}]
    raise ValueError("Use a CSV, Excel, PDF, Word, or text file.")


def pick_sheet(sheets: list[dict], override: dict | None = None) -> dict:
    override = override or {}
    if override.get("sheet"):
        for sheet in sheets:
            if sheet["name"] == override["sheet"]:
                return sheet
    visible = [sheet for sheet in sheets if not sheet.get("hidden")]
    candidates = visible or sheets
    best = candidates[0]
    best_score = -1
    for sheet in candidates:
        header = detect_header(sheet["rows"])
        score = len(detect_columns(sheet["rows"][header])) if header >= 0 else 0
        score += min(len(sheet["rows"]), 40) / 40
        if score > best_score:
            best = sheet
            best_score = score
    return best


def read_file(filename: str, data: bytes, override: dict | None = None):
    settings = get_settings()
    if not data:
        raise ValueError("The file is empty.")
    if len(data) > settings.max_upload_bytes:
        raise ValueError(f"The file is larger than {settings.max_upload_bytes // (1024 * 1024)} MB.")

    sheets = load_sheets(filename, data)
    sheet = pick_sheet(sheets, override)
    rows = rows_from_table(sheet["rows"], override)
    kind = extension(filename) or sniff(data) or "file"
    report = {
        "sheets": [{"name": item["name"], "hidden": bool(item.get("hidden")), "rows": len(item["rows"])} for item in sheets],
        "used_sheet": sheet["name"],
        "header_at": (override or {}).get("header_at", detect_header(sheet["rows"])),
        "columns": (override or {}).get("header_map") or detect_columns(sheet["rows"][detect_header(sheet["rows"])] if detect_header(sheet["rows"]) >= 0 else []),
        "line_count": len(rows),
        "kind": kind,
    }
    if not rows:
        err = ValueError("No lines of work were found in this file.")
        err.code = "NO_LINES"  # type: ignore[attr-defined]
        err.report = report  # type: ignore[attr-defined]
        raise err
    return rows, kind, report


def inspect_file(filename: str, data: bytes, override: dict | None = None):
    sheets = load_sheets(filename, data)
    sheet = pick_sheet(sheets, override)
    header_at = (override or {}).get("header_at", detect_header(sheet["rows"]))
    header_map = (override or {}).get("header_map") or (
        detect_columns(sheet["rows"][header_at]) if header_at >= 0 else {}
    )
    preview = sheet["rows"][:40]
    return {
        "sheets": [{"name": item["name"], "hidden": bool(item.get("hidden")), "rows": len(item["rows"])} for item in sheets],
        "used_sheet": sheet["name"],
        "header_at": header_at,
        "columns": header_map,
        "preview": preview,
        "aliases": sorted({alias for group in __import__("app.parsing.detect", fromlist=["ALIASES"]).ALIASES.values() for alias in group}),
    }

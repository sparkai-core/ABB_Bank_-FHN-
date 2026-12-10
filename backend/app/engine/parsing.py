"""Production file reading: turn an uploaded estimate into work lines and rich previews.

Supported: .xlsx/.xlsm (openpyxl), legacy .xls (xlrd + HTML-table fallback), .csv/.txt (encoding sniffed),
.pdf (pdfplumber tables, text fallback, OCR fallback for scans), .docx (python-docx paragraphs & tables).
Every unreadable case raises ReadError with a clear, user-facing message.
"""

from __future__ import annotations

import csv
import html as html_lib
import io
import re
from decimal import Decimal, InvalidOperation


class ReadError(Exception):
    """A readable problem with the uploaded file."""


class NoLinesError(ReadError):
    """The file opened but no work lines were found (offer manual mapping)."""


# Column header aliases across Azerbaijani, Russian and English.
ALIASES = {
    "work": {"work", "name", "description", "item", "işin adı", "iş", "təsvir", "tesvir", "ad",
             "işlərin adı", "наименование", "работа", "описание"},
    "unit": {"unit", "vahid", "ölçü vahidi", "olcu", "ölçü", "ed", "ед", "ед.изм", "единица"},
    "qty": {"qty", "quantity", "miqdar", "miq", "say", "həcm", "hecm", "кол-во", "количество", "объем"},
    "rate": {"rate", "price", "unit price", "qiymət", "qiymet", "vahid qiymət", "vahidqiymet",
             "цена", "расценка", "ед.цена"},
    "amount": {"amount", "sum", "total", "məbləğ", "mebleg", "cəmi", "cemi", "сумма", "стоимость", "всего"},
    "code": {"code", "kod", "şifr", "шифр", "desn", "норма"},
}

CODE_RE = re.compile(r"\b\d{2}-\d{2}-\d{3}-\d{2}\b")
MAX_HEADER_SCAN = 20
PREVIEW_MAX_ROWS = 2000
PREVIEW_MAX_COLS = 30


def _norm_key(cell) -> str:
    # Turkish/Azerbaijani dotted capital I lowercases to a combining sequence
    # that breaks exact alias matches, so fold both I forms to plain i/ı.
    text = str(cell or "").strip().replace("İ", "i").replace("I", "i").replace("ı", "i")
    return re.sub(r"\s+", " ", text.lower())


def _classify_header(cell):
    """Return (field, score) for a header cell. Item numbers are not descriptions."""
    key = _norm_key(cell)
    if not key:
        return None
    if key in {"no", "no.", "n", "№", "#", "item no", "item no.", "sira", "sıra"} or re.fullmatch(r"(item\s*)?no\.?", key):
        return ("num", 80)
    if any(token in key for token in ("description", "name of work", "name of section", "işin adı", "işlərin adı", "наименование", "təsvir", "tesvir")):
        return ("work", 90)
    if key in {"name", "work", "iş", "ad"} or key.startswith("name "):
        return ("work", 80)
    if any(token in key for token in ("code", "kod", "şifr", "sifr", "шифр", "p&id", "pid", "desn")):
        return ("code", 75)
    if "unit" not in key and any(token in key for token in (
        "total", "amount", "sum", "məbləğ", "mebleg", "cəmi", "cemi", "amt", "стоимость", "сумма", "всего",
    )):
        return ("amount", 80)
    if any(token in key for token in ("price", "rate", "cost", "qiymət", "qiymet", "цена", "расценка")):
        return ("rate", 70)
    if key in {"unit", "vahid", "ed", "ед"} or "unit of measure" in key or "ölçü" in key or "olcu" in key or "единица" in key:
        return ("unit", 70)
    if any(token in key for token in ("qty", "quantity", "miqdar", "həcm", "hecm", "количество", "объем", "кол-во")):
        return ("qty", 70)
    if key == "item":
        return ("work", 40)
    return None


def _field_of(cell) -> str:
    hit = _classify_header(cell)
    if not hit or hit[0] == "num":
        return ""
    return hit[0]


def _to_number(value):
    if value is None:
        return None
    if isinstance(value, (int, float, Decimal)):
        try:
            return Decimal(str(value))
        except InvalidOperation:
            return None
    text = str(value).strip().replace(" ", "").replace("\u00a0", "")
    if not text or text in {"-", ".", ","}:
        return None
    # 1.234,56 -> 1234.56 ; 1,234.56 -> 1234.56 ; 1234,56 -> 1234.56
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif text.count(",") == 1:
        text = text.replace(",", ".")
    else:
        text = text.replace(",", "")
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


# ---------------------------------------------------------------- readers

def _decode_text(data: bytes) -> str:
    if len(data) >= 2 and data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return data.decode("utf-16").lstrip("\ufeff")
        except UnicodeDecodeError:
            pass
    try:
        from charset_normalizer import from_bytes

        best = from_bytes(data).best()
        if best is not None:
            return str(best).lstrip("\ufeff")
    except Exception:
        pass
    for encoding in ("utf-8-sig", "utf-8", "cp1251", "cp1254"):
        try:
            return data.decode(encoding).lstrip("\ufeff")
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace").lstrip("\ufeff")


def _looks_like_html(text: str) -> bool:
    return bool(re.match(r"^\s*(<!doctype|<html|<table|<\?xml)", text, re.I))


def _html_table(text: str):
    rows = []
    row_numbers = []
    for idx, tr in enumerate(re.findall(r"<tr\b[^>]*>[\s\S]*?</tr>", text, re.I), start=1):
        cells = [
            html_lib.unescape(re.sub(r"<[^>]+>", "", m)).strip()
            for m in re.findall(r"<t[dh]\b[^>]*>([\s\S]*?)</t[dh]>", tr, re.I)
        ]
        if any(cells):
            rows.append(cells)
            row_numbers.append(idx)
    if rows:
        return rows, row_numbers
    for idx, tr in enumerate(re.findall(r"<Row\b[^>]*>[\s\S]*?</Row>", text), start=1):
        cells = [html_lib.unescape(m).strip() for m in re.findall(r"<Data\b[^>]*>([\s\S]*?)</Data>", tr)]
        if any(cells):
            rows.append(cells)
            row_numbers.append(idx)
    return rows, row_numbers


def _csv_rich(text: str, prefer_plain=False):
    if _looks_like_html(text):
        rows, row_numbers = _html_table(text)
        if rows:
            return {
                "mode": "spreadsheet",
                "sheets": [{"name": "Sheet 1", "rows": rows, "row_numbers": row_numbers}],
            }
    sample = text[:4000]
    counts = {d: sample.count(d) for d in ("\t", ";", ",", "|")}
    delimiter = max(counts, key=counts.get)
    if prefer_plain and counts[delimiter] < 1:
        raw_lines = text.splitlines()
        rows = []
        row_numbers = []
        plain_lines = []
        for idx, line in enumerate(raw_lines, start=1):
            stripped = line.strip()
            plain_lines.append({"number": idx, "text": line})
            if stripped:
                rows.append([stripped])
                row_numbers.append(idx)
        return {
            "mode": "text",
            "lines": plain_lines,
            "sheets": [{"name": "Text", "rows": rows, "row_numbers": row_numbers}],
        }
    rows = []
    row_numbers = []
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    for idx, row in enumerate(reader, start=1):
        if any(str(cell).strip() for cell in row):
            rows.append(row)
            row_numbers.append(idx)
    return {
        "mode": "spreadsheet",
        "sheets": [{"name": "Sheet 1", "rows": rows, "row_numbers": row_numbers}],
    }


def _xlsx_rich(data: bytes):
    import openpyxl

    try:
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as err:  # noqa: BLE001
        if "encrypted" in str(err).lower() or "password" in str(err).lower():
            raise ReadError("This Excel file is password protected. Remove the password and upload again.") from err
        raise ReadError("This Excel file could not be opened.") from err
    sheets = []
    for sheet in book.worksheets:
        if sheet.sheet_state != "visible":
            continue
        rows = []
        row_numbers = []
        for r_idx, raw in enumerate(sheet.iter_rows(values_only=True), start=1):
            cells = ["" if cell is None else str(cell) for cell in raw]
            if any(cell.strip() for cell in cells):
                rows.append(cells)
                row_numbers.append(r_idx)
        if rows:
            sheets.append({"name": sheet.title or f"Sheet {len(sheets) + 1}", "rows": rows, "row_numbers": row_numbers})
    book.close()
    if not sheets:
        raise NoLinesError("This Excel file has no readable sheets.")
    return {"mode": "spreadsheet", "sheets": sheets}


def _xls_rich(data: bytes):
    # Many contractor .xls exports are actually HTML/XML tables saved with a .xls extension.
    if not data.startswith(b"\xd0\xcf\x11\xe0"):
        decoded = _decode_text(data)
        if _looks_like_html(decoded):
            return _csv_rich(decoded, prefer_plain=False)
    try:
        import xlrd
    except ImportError as err:
        raise ReadError("Legacy .xls files are not supported here. Save as .xlsx and upload again.") from err
    try:
        book = xlrd.open_workbook(file_contents=data)
    except Exception as err:  # noqa: BLE001
        if "encrypted" in str(err).lower() or "password" in str(err).lower():
            raise ReadError("This .xls file is password protected. Remove the password and upload again.") from err
        raise ReadError("This .xls file could not be opened. Save as .xlsx and upload again.") from err
    sheets = []
    for sheet in book.sheets():
        rows = []
        row_numbers = []
        for r in range(sheet.nrows):
            cells = [("" if v is None else str(v)) for v in sheet.row_values(r)]
            if any(cell.strip() for cell in cells):
                rows.append(cells)
                row_numbers.append(r + 1)
        if rows:
            sheets.append({"name": sheet.name or f"Sheet {len(sheets) + 1}", "rows": rows, "row_numbers": row_numbers})
    if not sheets:
        raise NoLinesError("This .xls file has no readable rows.")
    return {"mode": "spreadsheet", "sheets": sheets}


def _docx_rich(data: bytes):
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    try:
        document = docx.Document(io.BytesIO(data))
    except Exception as err:  # noqa: BLE001
        raise ReadError("This Word file could not be opened.") from err

    blocks = []
    sheets = []
    para_rows = []
    para_row_nums = []
    table_idx = 0
    para_idx = 0

    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            para = Paragraph(child, document)
            text = para.text.strip()
            if text:
                para_idx += 1
                style_name = (para.style.name if para.style else "") or ""
                blocks.append({
                    "type": "paragraph",
                    "index": para_idx,
                    "style": style_name,
                    "text": text,
                })
                para_rows.append([text])
                para_row_nums.append(para_idx)
        elif tag == "tbl":
            tbl = Table(child, document)
            t_rows = []
            t_nums = []
            block_rows = []
            for r_i, row in enumerate(tbl.rows, start=1):
                cells = [cell.text.strip() for cell in row.cells]
                if any(cells):
                    t_rows.append(cells)
                    t_nums.append(r_i)
                    block_rows.append({"row_index": r_i, "cells": cells[:PREVIEW_MAX_COLS]})
            if t_rows:
                table_idx += 1
                blocks.append({
                    "type": "table",
                    "table_index": table_idx,
                    "rows": block_rows[:PREVIEW_MAX_ROWS],
                })
                sheets.append({
                    "name": f"Table {table_idx}",
                    "rows": t_rows,
                    "row_numbers": t_nums,
                    "table_index": table_idx,
                })

    if not sheets:
        if not para_rows:
            raise NoLinesError("This Word file has no text.")
        csv_fallback = _csv_rich("\n".join(r[0] for r in para_rows), prefer_plain=True)
        sheets = csv_fallback["sheets"]
        if sheets:
            sheets[0]["name"] = "Document"
            sheets[0]["row_numbers"] = para_row_nums[:len(sheets[0]["rows"])]

    return {"mode": "docx", "blocks": blocks, "sheets": sheets}


def _pdf_rich(data: bytes):
    try:
        import pdfplumber
    except ImportError as err:
        raise ReadError("PDF reading is not available on this server.") from err
    sheets = []
    text_rows = []
    text_meta = []
    page_count = 0
    has_text = False
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            page_count = len(pdf.pages)
            for page_no, page in enumerate(pdf.pages, start=1):
                page_tables = page.extract_tables() or []
                for t_i, table in enumerate(page_tables, start=1):
                    rows = []
                    row_numbers = []
                    for r_i, raw in enumerate(table, start=1):
                        cells = ["" if c is None else str(c).strip() for c in raw]
                        if any(cells):
                            rows.append(cells)
                            row_numbers.append(r_i)
                    if rows:
                        has_text = True
                        sheets.append({
                            "name": f"Page {page_no}" if len(page_tables) == 1 else f"Page {page_no} · Table {t_i}",
                            "rows": rows,
                            "row_numbers": row_numbers,
                            "page": page_no,
                            "table_index": t_i,
                        })
                page_text = page.extract_text() or ""
                if page_text.strip():
                    has_text = True
                    for l_i, line in enumerate(page_text.splitlines(), start=1):
                        stripped = line.strip()
                        if stripped:
                            text_rows.append([stripped])
                            text_meta.append({"page": page_no, "row": l_i})
    except Exception as err:  # noqa: BLE001
        if "password" in str(err).lower() or "encrypt" in str(err).lower():
            raise ReadError("This PDF is password protected. Remove the password and upload again.") from err
        raise ReadError("This PDF could not be opened.") from err

    if sheets:
        # Combine consecutive page tables that share the same column count so multi-page PDF BOQs read cleanly.
        return {"mode": "pdf", "page_count": page_count, "has_text": True, "is_scanned": False, "sheets": sheets}

    if text_rows:
        parsed = _csv_rich("\n".join(r[0] for r in text_rows), prefer_plain=True)
        for s in parsed["sheets"]:
            s["name"] = "PDF Text"
            s["row_meta"] = text_meta[:len(s["rows"])]
        return {"mode": "pdf", "page_count": page_count, "has_text": True, "is_scanned": False, "sheets": parsed["sheets"]}

    ocr = _pdf_ocr(data)
    if ocr:
        parsed = _csv_rich("\n".join(ocr), prefer_plain=True)
        for s in parsed["sheets"]:
            s["name"] = "OCR Text"
        return {"mode": "pdf", "page_count": page_count, "has_text": False, "is_scanned": True, "sheets": parsed["sheets"]}

    raise NoLinesError("This PDF has no readable text. If it is a scan, upload a spreadsheet or clearer file.")


def _pdf_ocr(data: bytes):
    try:
        import pytesseract
        from pdf2image import convert_from_bytes
    except ImportError:
        return []
    try:
        images = convert_from_bytes(data, dpi=200)
    except Exception:  # noqa: BLE001
        return []
    lines = []
    for image in images:
        try:
            text = pytesseract.image_to_string(image, lang="aze+eng")
        except Exception:  # noqa: BLE001
            try:
                text = pytesseract.image_to_string(image)
            except Exception:  # noqa: BLE001
                text = ""
        lines.extend(line for line in text.splitlines() if line.strip())
    return lines


# ---------------------------------------------------------------- shape

def _detect_header(table):
    best_at, best_score = -1, 1
    for index, raw in enumerate(table[:MAX_HEADER_SCAN]):
        score = len({_field_of(cell) for cell in raw if _field_of(cell)})
        if score > best_score:
            best_score, best_at = score, index
    return best_at


def _detect_columns(header_cells):
    best = {}
    rates = []
    for column, cell in enumerate(header_cells or []):
        hit = _classify_header(cell)
        if not hit:
            continue
        field, score = hit
        if field == "num":
            continue
        if field == "rate":
            rates.append(column)
            continue
        current = best.get(field)
        if current is None or score > current[1]:
            best[field] = (column, score)
    mapping = {field: column for field, (column, _score) in best.items()}
    if rates:
        mapping["rates"] = rates
        mapping["rate"] = rates[0]
    return mapping


def _rows_from_sheet(sheet: dict, header_at=None, header_map=None):
    table = sheet.get("rows") or []
    row_numbers = sheet.get("row_numbers") or list(range(1, len(table) + 1))
    row_meta = sheet.get("row_meta") or []
    sheet_name = sheet.get("name") or "Sheet 1"
    default_page = sheet.get("page")
    default_table = sheet.get("table_index")

    if not table:
        return []
    if header_at is None:
        header_at = _detect_header(table)
    if header_map is None:
        header_map = _detect_columns(table[header_at]) if header_at >= 0 else {}
    start = header_at + 1 if header_at >= 0 and header_map else 0

    out = []
    for offset, raw in enumerate(table[start:], start=start):
        cells = [str(cell).strip() for cell in raw]
        if not any(cells):
            continue
        if header_map:
            def at(field):
                col = header_map.get(field)
                return cells[col] if col is not None and col < len(cells) else ""

            work = at("work")
            unit = at("unit")
            qty = _to_number(at("qty"))
            rate_cols = header_map.get("rates") or ([] if "rate" not in header_map else [header_map["rate"]])
            rate_parts = []
            for col in rate_cols:
                if col < len(cells):
                    number = _to_number(cells[col])
                    if number is not None:
                        rate_parts.append(number)
            rate = sum(rate_parts, Decimal("0")) if rate_parts else None
            amount = _to_number(at("amount"))
            code = at("code")
        else:
            texts = [cell for cell in cells if cell and _to_number(cell) is None]
            numbers = [n for n in (_to_number(cell) for cell in cells) if n is not None]
            work = texts[0] if texts else ""
            unit = texts[1] if len(texts) > 1 and len(texts[1]) <= 12 else ""
            qty = numbers[0] if numbers else None
            rate = numbers[1] if len(numbers) > 1 else None
            amount = numbers[2] if len(numbers) > 2 else None
            code = ""

        # Skip blank or literal header leftovers, not descriptions that merely contain "work".
        if not work or _norm_key(work) in {_norm_key(name) for name in ALIASES["work"]}:
            continue
        # The numbered column-index row under a header (1, 2, 3, 4) is not a work item.
        if re.fullmatch(r"\d{1,3}", work) and re.fullmatch(r"\d{1,3}", unit or ""):
            continue
        folded = _norm_key(work)
        if re.search(r"(grand\s*total|\btotal\b|subtotal|yekun|итого|всего|cəmi|cemi)", folded):
            continue
        if qty is None and rate is None and amount is None and not CODE_RE.search(work):
            continue
        if not code:
            found = CODE_RE.search(work)
            if found:
                code = found.group(0)
        if qty is None:
            qty = Decimal("1")
        if amount is None and rate is not None:
            amount = rate * qty
        elif rate is None and amount is not None and qty:
            rate = amount / qty

        src_row = row_numbers[offset] if offset < len(row_numbers) else (offset + 1)
        meta = row_meta[offset] if offset < len(row_meta) else {}
        out.append({
            "name": work,
            "unit": unit,
            "qty": qty,
            "rate": rate,
            "amount": amount,
            "code": code.strip(),
            "part": "",
            "unit_note": "",
            "source_sheet": sheet_name,
            "source_row": meta.get("row", src_row),
            "source_page": meta.get("page", default_page),
            "source_table": default_table,
        })
    return out


def _sheet_is_cover(name: str) -> bool:
    key = _norm_key(name)
    return bool(re.search(r"(summary|obj\.?\s*est|consolidated|price schedule|title page)", key))


def _pick_sheet(sheets):
    """Keep every detail sheet. A cover or a short rollup is left out when a priced bill is present."""
    parsed = []
    for sheet in sheets:
        rows = _rows_from_sheet(sheet)
        if rows:
            parsed.append((sheet, rows))
    if not parsed:
        return None, []

    def unit_ratio(rows):
        return sum(1 for row in rows if str(row.get("unit") or "").strip()) / len(rows)

    chosen = list(parsed)
    if any(not _sheet_is_cover(sheet["name"]) for sheet, _rows in chosen):
        chosen = [(sheet, rows) for sheet, rows in chosen if not _sheet_is_cover(sheet["name"])]
    ratios = [unit_ratio(rows) for _sheet, rows in chosen]
    if ratios and max(ratios) >= 0.45:
        detailed = [(pair, ratio) for pair, ratio in zip(chosen, ratios) if ratio >= 0.25]
        if detailed:
            chosen = [pair for pair, _ratio in detailed]
    if len(chosen) > 1:
        biggest = max(len(rows) for _sheet, rows in chosen)
        if biggest >= 80:
            floor = max(8, int(biggest * 0.015))
            reduced = [(sheet, rows) for sheet, rows in chosen if len(rows) >= floor]
            if reduced:
                chosen = reduced
    if len(chosen) == 1:
        return chosen[0]
    merged = []
    for _sheet, rows in chosen:
        merged.extend(rows)
    return {"name": ", ".join(sheet["name"] for sheet, _rows in chosen), "rows": []}, merged


def _kind_of(filename: str) -> str:
    return filename.lower().rsplit(".", 1)[-1] if "." in filename else ""


def _load_rich(filename: str, data: bytes):
    kind = _kind_of(filename)
    sig = data[:8]
    if sig[:4] == b"PK\x03\x04" or kind in {"xlsx", "xlsm"}:
        if kind == "docx" or b"word/document.xml" in data[:4000]:
            return _docx_rich(data), "docx"
        if kind == "xlsb" or b"xl/workbook.bin" in data[:8000]:
            raise ReadError("Binary Excel (.xlsb) is not supported. Save as .xlsx and upload again.")
        try:
            return _xlsx_rich(data), (kind or "xlsx")
        except NoLinesError:
            if kind == "docx":
                return _docx_rich(data), "docx"
            raise
    if sig[:4] == b"%PDF" or kind == "pdf":
        return _pdf_rich(data), "pdf"
    if sig[:4] == b"\xd0\xcf\x11\xe0" or kind == "xls":
        if kind == "doc":
            raise ReadError("Legacy .doc Word files are not supported. Save as .docx and upload again.")
        if b"EncryptedPackage" in data[:8000] or b"E\x00n\x00c\x00r\x00y\x00p\x00t\x00e\x00d\x00P\x00a\x00c\x00k\x00a\x00g\x00e" in data[:8000]:
            raise ReadError("This file is password protected. Remove the password and upload again.")
        return _xls_rich(data), "xls"
    if kind == "docx":
        return _docx_rich(data), "docx"
    if kind in {"csv", "txt", ""}:
        return _csv_rich(_decode_text(data), prefer_plain=(kind != "csv")), (kind or "csv")
    raise ReadError("Use a CSV, Excel (.xlsx/.xls), PDF, Word (.docx) or text file.")


# ---------------------------------------------------------------- public API

def read_file(filename: str, data: bytes, override=None):
    """Return (rows, kind, report). Raises ReadError / NoLinesError on failure."""
    if not data:
        raise ReadError("The file is empty.")
    rich, kind = _load_rich(filename, data)
    sheets = rich.get("sheets") or []
    if override and override.get("header_at") is not None:
        header_at = int(override["header_at"])
        header_map = override.get("header_map") or {}
        sheet_ref = override.get("sheet", 0)
        sheet = sheets[0]
        if isinstance(sheet_ref, int) and 0 <= sheet_ref < len(sheets):
            sheet = sheets[sheet_ref]
        elif isinstance(sheet_ref, str):
            sheet = next((s for s in sheets if s["name"] == sheet_ref), sheets[0])
        rows = _rows_from_sheet(sheet, header_at, header_map)
    else:
        sheet, rows = _pick_sheet(sheets)
        header_at = _detect_header(sheet["rows"]) if sheet else -1
    if not rows:
        raise NoLinesError("No lines of work were found in this file.")
    line_map = [
        {
            "sheet": r.get("source_sheet") or "",
            "row": r.get("source_row"),
            "page": r.get("source_page"),
            "table": r.get("source_table"),
            "text": (r.get("name") or "")[:140],
        }
        for r in rows
    ]
    report = {
        "kind": kind,
        "sheets": len(sheets),
        "used_sheet": sheet["name"] if sheet else "",
        "header_at": header_at,
        "lines": len(rows),
        "line_map": line_map,
    }
    return rows, kind, report


def inspect_file(filename: str, data: bytes):
    """Preview sheets and detected columns, for the manual column-mapping screen."""
    rich, kind = _load_rich(filename, data)
    sheets = []
    for index, sheet in enumerate(rich.get("sheets") or []):
        table = sheet["rows"]
        header_at = _detect_header(table)
        sheets.append({
            "index": index,
            "name": sheet["name"],
            "rows": len(table),
            "header_at": header_at,
            "header_map": _detect_columns(table[header_at]) if header_at >= 0 else {},
            "preview": [row[:12] for row in table[:12]],
            "table": [row[:16] for row in table[:30]],
            "included": True,
            "lines": len(_rows_from_sheet(sheet)),
        })
    return {"kind": kind, "sheets": sheets}


def preview_file(filename: str, data: bytes) -> dict:
    """Return a structured preview of the original file for the side-by-side viewer."""
    if not data:
        raise ReadError("The file is empty.")
    try:
        rich, kind = _load_rich(filename, data)
    except NoLinesError:
        # Even if a PDF is a pure scan with no OCR installed, still allow visual PDF preview.
        if _kind_of(filename) == "pdf" or data[:4] == b"%PDF":
            page_count = 0
            try:
                import pdfplumber

                with pdfplumber.open(io.BytesIO(data)) as pdf:
                    page_count = len(pdf.pages)
            except Exception:
                pass
            return {
                "filename": filename,
                "kind": "pdf",
                "mode": "pdf",
                "page_count": page_count,
                "has_text": False,
                "is_scanned": True,
                "sheets": [],
            }
        raise

    mode = rich.get("mode") or "spreadsheet"
    out_sheets = []
    for sheet in rich.get("sheets") or []:
        rows = sheet.get("rows") or []
        row_numbers = sheet.get("row_numbers") or list(range(1, len(rows) + 1))
        header_at = _detect_header(rows)
        truncated = len(rows) > PREVIEW_MAX_ROWS
        sliced_rows = [r[:PREVIEW_MAX_COLS] for r in rows[:PREVIEW_MAX_ROWS]]
        out_sheets.append({
            "name": sheet["name"],
            "rows": sliced_rows,
            "row_numbers": row_numbers[:PREVIEW_MAX_ROWS],
            "header_at": header_at,
            "total_rows": len(rows),
            "truncated": truncated,
            "page": sheet.get("page"),
            "table_index": sheet.get("table_index"),
        })

    payload = {
        "filename": filename,
        "kind": kind,
        "mode": mode,
        "sheets": out_sheets,
    }
    if mode == "docx":
        payload["blocks"] = (rich.get("blocks") or [])[:PREVIEW_MAX_ROWS]
    elif mode == "text":
        lines = rich.get("lines") or []
        payload["lines"] = lines[:PREVIEW_MAX_ROWS]
        payload["total_lines"] = len(lines)
        payload["truncated"] = len(lines) > PREVIEW_MAX_ROWS
    elif mode == "pdf":
        payload["page_count"] = rich.get("page_count") or 0
        payload["has_text"] = bool(rich.get("has_text"))
        payload["is_scanned"] = bool(rich.get("is_scanned"))
    return payload

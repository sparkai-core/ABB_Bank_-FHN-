"""Production file reading: turn an uploaded estimate into work lines.

Supported: .xlsx/.xlsm (openpyxl), legacy .xls (xlrd), .csv/.txt (encoding sniffed),
.pdf (pdfplumber tables, text fallback, OCR fallback for scans), .docx (python-docx).
Every unreadable case raises ReadError with a clear, user-facing message.
"""

from __future__ import annotations

import csv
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


def _norm_key(cell) -> str:
    # Turkish/Azerbaijani dotted capital I lowercases to a combining sequence
    # that breaks exact alias matches, so fold both I forms to plain i/ı.
    text = str(cell or "").strip().replace("İ", "i").replace("I", "i").replace("ı", "i")
    return re.sub(r"\s+", " ", text.lower())


def _field_of(cell) -> str:
    key = _norm_key(cell)
    if not key:
        return ""
    for field, names in ALIASES.items():
        folded = {_norm_key(name) for name in names}
        if key in folded:
            return field
    # Loose contains match for compound headers.
    for field, names in ALIASES.items():
        if any(_norm_key(name) in key for name in names if len(name) > 3):
            return field
    return ""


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
    try:
        from charset_normalizer import from_bytes

        best = from_bytes(data).best()
        if best is not None:
            return str(best)
    except Exception:
        pass
    for encoding in ("utf-8-sig", "utf-8", "cp1251", "cp1254"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _csv_tables(text: str, prefer_plain=False):
    sample = text[:4000]
    counts = {d: sample.count(d) for d in ("\t", ";", ",", "|")}
    delimiter = max(counts, key=counts.get)
    if prefer_plain and counts[delimiter] < 1:
        return [[[line.strip()] for line in text.splitlines() if line.strip()]]
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows = [row for row in reader if any(str(cell).strip() for cell in row)]
    return [rows]


def _xlsx_tables(data: bytes):
    import openpyxl

    try:
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as err:  # noqa: BLE001
        if "encrypted" in str(err).lower() or "password" in str(err).lower():
            raise ReadError("This Excel file is password protected. Remove the password and upload again.") from err
        raise ReadError("This Excel file could not be opened.") from err
    tables = []
    for sheet in book.worksheets:
        if sheet.sheet_state != "visible":
            continue
        rows = []
        for raw in sheet.iter_rows(values_only=True):
            cells = ["" if cell is None else str(cell) for cell in raw]
            if any(cell.strip() for cell in cells):
                rows.append(cells)
        if rows:
            tables.append(rows)
    book.close()
    if not tables:
        raise NoLinesError("This Excel file has no readable sheets.")
    return tables


def _xls_tables(data: bytes):
    try:
        import xlrd
    except ImportError as err:
        raise ReadError("Legacy .xls files are not supported here. Save as .xlsx and upload again.") from err
    try:
        book = xlrd.open_workbook(file_contents=data)
    except Exception as err:  # noqa: BLE001
        raise ReadError("This .xls file could not be opened. Save as .xlsx and upload again.") from err
    tables = []
    for sheet in book.sheets():
        rows = []
        for r in range(sheet.nrows):
            cells = [("" if v is None else str(v)) for v in sheet.row_values(r)]
            if any(cell.strip() for cell in cells):
                rows.append(cells)
        if rows:
            tables.append(rows)
    if not tables:
        raise NoLinesError("This .xls file has no readable rows.")
    return tables


def _docx_tables(data: bytes):
    import docx

    try:
        document = docx.Document(io.BytesIO(data))
    except Exception as err:  # noqa: BLE001
        raise ReadError("This Word file could not be opened.") from err
    tables = []
    for table in document.tables:
        rows = []
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            if any(cells):
                rows.append(cells)
        if rows:
            tables.append(rows)
    if not tables:
        lines = [p.text.strip() for p in document.paragraphs if p.text.strip()]
        if not lines:
            raise NoLinesError("This Word file has no text.")
        tables = _csv_tables("\n".join(lines), prefer_plain=True)
    return tables


def _pdf_tables(data: bytes):
    try:
        import pdfplumber
    except ImportError as err:
        raise ReadError("PDF reading is not available on this server.") from err
    tables = []
    text_lines = []
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                for table in page.extract_tables() or []:
                    rows = [["" if c is None else str(c).strip() for c in row] for row in table]
                    rows = [row for row in rows if any(row)]
                    if rows:
                        tables.append(rows)
                page_text = page.extract_text() or ""
                text_lines.extend(line for line in page_text.splitlines() if line.strip())
    except Exception as err:  # noqa: BLE001
        if "password" in str(err).lower() or "encrypt" in str(err).lower():
            raise ReadError("This PDF is password protected. Remove the password and upload again.") from err
        raise ReadError("This PDF could not be opened.") from err

    if tables:
        return tables
    if text_lines:
        return _csv_tables("\n".join(text_lines), prefer_plain=True)

    ocr = _pdf_ocr(data)
    if ocr:
        return _csv_tables("\n".join(ocr), prefer_plain=True)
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
    mapping = {}
    for column, cell in enumerate(header_cells or []):
        field = _field_of(cell)
        if field and field != "num" and field not in mapping:
            mapping[field] = column
    return mapping


def _rows_from_table(table, header_at=None, header_map=None):
    if not table:
        return []
    if header_at is None:
        header_at = _detect_header(table)
    if header_map is None:
        header_map = _detect_columns(table[header_at]) if header_at >= 0 else {}
    start = header_at + 1 if header_at >= 0 and header_map else 0

    out = []
    for raw in table[start:]:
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
            rate = _to_number(at("rate"))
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
        # Skip obvious subtotal / section rows with no numbers.
        if qty is None and rate is None and amount is None and not CODE_RE.search(work):
            if re.search(r"(cəmi|cemi|yekun|итого|всего|total|subtotal)", work.lower()):
                continue
        if not code:
            found = CODE_RE.search(work)
            if found:
                code = found.group(0)
        if qty is None:
            qty = Decimal("1")
        if amount is None and rate is not None:
            amount = rate * qty
        out.append({
            "name": work,
            "unit": unit,
            "qty": qty,
            "rate": rate,
            "amount": amount,
            "code": code.strip(),
            "part": "",
            "unit_note": "",
        })
    return out


def _pick_table(tables):
    """Choose the table that yields the most work lines."""
    best_rows, best_table = [], None
    for table in tables:
        rows = _rows_from_table(table)
        if len(rows) > len(best_rows):
            best_rows, best_table = rows, table
    return best_table, best_rows


def _kind_of(filename: str) -> str:
    return filename.lower().rsplit(".", 1)[-1] if "." in filename else ""


def _load_tables(filename: str, data: bytes):
    kind = _kind_of(filename)
    sig = data[:8]
    if sig[:4] == b"PK\x03\x04" or kind in {"xlsx", "xlsm"}:
        if kind == "docx":
            return _docx_tables(data), "docx"
        try:
            return _xlsx_tables(data), (kind or "xlsx")
        except NoLinesError:
            return _docx_tables(data), "docx"
    if sig[:4] == b"%PDF" or kind == "pdf":
        return _pdf_tables(data), "pdf"
    if sig[:4] == b"\xd0\xcf\x11\xe0" or kind == "xls":
        return _xls_tables(data), "xls"
    if kind == "docx":
        return _docx_tables(data), "docx"
    if kind in {"csv", "txt", ""}:
        return _csv_tables(_decode_text(data), prefer_plain=(kind != "csv")), (kind or "csv")
    raise ReadError("Use a CSV, Excel (.xlsx/.xls), PDF, Word (.docx) or text file.")


# ---------------------------------------------------------------- public API

def read_file(filename: str, data: bytes, override=None):
    """Return (rows, kind, report). Raises ReadError / NoLinesError on failure."""
    if not data:
        raise ReadError("The file is empty.")
    tables, kind = _load_tables(filename, data)
    if override and override.get("header_at") is not None:
        header_at = int(override["header_at"])
        header_map = override.get("header_map") or {}
        sheet = int(override.get("sheet", 0))
        table = tables[sheet] if sheet < len(tables) else tables[0]
        rows = _rows_from_table(table, header_at, header_map)
    else:
        table, rows = _pick_table(tables)
        header_at = _detect_header(table) if table else -1
    if not rows:
        raise NoLinesError("No lines of work were found in this file.")
    report = {
        "kind": kind,
        "sheets": len(tables),
        "header_at": header_at,
        "lines": len(rows),
    }
    return rows, kind, report


def inspect_file(filename: str, data: bytes):
    """Preview sheets and detected columns, for the manual column-mapping screen."""
    tables, kind = _load_tables(filename, data)
    sheets = []
    for index, table in enumerate(tables):
        header_at = _detect_header(table)
        sheets.append({
            "index": index,
            "rows": len(table),
            "header_at": header_at,
            "header_map": _detect_columns(table[header_at]) if header_at >= 0 else {},
            "preview": [row[:12] for row in table[:12]],
        })
    return {"kind": kind, "sheets": sheets}

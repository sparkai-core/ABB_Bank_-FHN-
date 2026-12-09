"""Excel readers: openpyxl for xlsx/xlsm, xlrd for legacy xls."""

from __future__ import annotations

import io
from typing import Any


def read_xlsx(data: bytes) -> list[dict[str, Any]]:
    try:
        from openpyxl import load_workbook
    except ImportError as err:
        raise ValueError("Excel support is not installed on the server.") from err
    try:
        book = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except Exception as err:
        raise ValueError("This Excel file could not be opened.") from err

    sheets = []
    for sheet in book.worksheets:
        hidden = getattr(sheet, "sheet_state", "visible") != "visible"
        rows = []
        for row in sheet.iter_rows(values_only=True):
            values = [("" if cell is None else str(cell).strip()) for cell in row]
            if any(values):
                rows.append(values)
        if rows:
            sheets.append({"name": sheet.title, "hidden": hidden, "rows": rows})
    book.close()
    if not sheets:
        raise ValueError("This Excel file has no readable sheets.")
    return sheets


def read_xls(data: bytes) -> list[dict[str, Any]]:
    try:
        import xlrd
    except ImportError as err:
        raise ValueError("Legacy Excel support is not installed on the server.") from err
    try:
        book = xlrd.open_workbook(file_contents=data)
    except Exception as err:
        raise ValueError("This legacy Excel file could not be opened. Save it as .xlsx and upload that.") from err
    sheets = []
    for sheet in book.sheets():
        rows = []
        for r in range(sheet.nrows):
            values = [str(sheet.cell_value(r, c)).strip() for c in range(sheet.ncols)]
            if any(values):
                rows.append(values)
        if rows:
            sheets.append({"name": sheet.name, "hidden": False, "rows": rows})
    if not sheets:
        raise ValueError("This Excel file has no readable sheets.")
    return sheets

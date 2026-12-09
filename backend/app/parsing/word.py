"""DOCX table and paragraph extraction."""

from __future__ import annotations

import io


def read_docx(data: bytes) -> list[list[str]]:
    try:
        from docx import Document
    except ImportError as err:
        raise ValueError("Word support is not installed on the server.") from err
    try:
        document = Document(io.BytesIO(data))
    except Exception as err:
        raise ValueError("This Word file could not be opened. Save it as .docx and upload that.") from err

    rows: list[list[str]] = []
    for table in document.tables:
        for row in table.rows:
            values = [cell.text.replace("\n", " ").strip() for cell in row.cells]
            if any(values):
                rows.append(values)
    if rows:
        return rows

    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            rows.append([text])
    if not rows:
        raise ValueError("No lines of work were found in this Word file.")
    return rows

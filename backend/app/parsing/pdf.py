"""PDF table extraction with pdfplumber, text fallback."""

from __future__ import annotations

import io


def read_pdf(data: bytes) -> list[list[str]]:
    try:
        import pdfplumber
    except ImportError:
        return _pypdf_text_table(data)

    tables: list[list[str]] = []
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                extracted = page.extract_tables() or []
                for table in extracted:
                    for row in table:
                        values = [("" if cell is None else str(cell).replace("\n", " ").strip()) for cell in row]
                        if any(values):
                            tables.append(values)
                if not extracted:
                    text = page.extract_text() or ""
                    for line in text.splitlines():
                        line = line.strip()
                        if line:
                            tables.append([line])
    except Exception as err:
        message = str(err).lower()
        if "password" in message or "encrypted" in message:
            raise ValueError("This PDF is password protected. Remove the password and upload again.") from err
        return _pypdf_text_table(data)

    if not tables:
        return _pypdf_text_table(data)
    return tables


def _pypdf_text_table(data: bytes) -> list[list[str]]:
    try:
        from pypdf import PdfReader
    except ImportError as err:
        raise ValueError("PDF support is not installed on the server.") from err
    try:
        reader = PdfReader(io.BytesIO(data))
        if getattr(reader, "is_encrypted", False):
            raise ValueError("This PDF is password protected. Remove the password and upload again.")
        lines = []
        for page in reader.pages:
            text = page.extract_text() or ""
            for line in text.splitlines():
                line = line.strip()
                if line:
                    lines.append([line])
        if not lines:
            raise ValueError("No text could be read from this PDF. If it is a scan, export it as Excel or Word.")
        return lines
    except ValueError:
        raise
    except Exception as err:
        raise ValueError("This PDF could not be read.") from err

"""Generate estimate templates and check reports in xlsx/csv/pdf/docx."""

from __future__ import annotations

import csv
import io
from typing import Any

from app.present import snapshot


CONTENT_TYPES = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "text/csv; charset=utf-8",
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def build_template(fmt: str = "xlsx") -> tuple[bytes, str, str]:
    fmt = fmt.lower()
    headers = ["Code", "Work", "Unit", "Qty", "Rate", "Amount"]
    sample = [
        ["01-01-001-01", "Excavation by excavator", "m³", "400", "8.50", "3400"],
        ["06-01-001-01", "Blinding concrete", "m³", "60", "126.00", "7560"],
        ["11-01-001-01", "Plastering", "m²", "300", "22.00", "6600"],
        ["12-01-003-01", "Roof membrane", "m²", "180", "24.00", "4320"],
    ]
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        writer.writerows(sample)
        return buf.getvalue().encode("utf-8-sig"), "estimate-template.csv", CONTENT_TYPES["csv"]
    if fmt == "xlsx":
        from openpyxl import Workbook
        book = Workbook()
        sheet = book.active
        sheet.title = "Estimate"
        sheet.append(headers)
        for row in sample:
            sheet.append(row)
        out = io.BytesIO()
        book.save(out)
        return out.getvalue(), "estimate-template.xlsx", CONTENT_TYPES["xlsx"]
    if fmt == "docx":
        from docx import Document
        doc = Document()
        doc.add_heading("Estimate template", level=1)
        table = doc.add_table(rows=1, cols=len(headers))
        for index, header in enumerate(headers):
            table.rows[0].cells[index].text = header
        for row in sample:
            cells = table.add_row().cells
            for index, value in enumerate(row):
                cells[index].text = str(value)
        out = io.BytesIO()
        doc.save(out)
        return out.getvalue(), "estimate-template.docx", CONTENT_TYPES["docx"]
    if fmt == "pdf":
        return _simple_pdf("Estimate template", headers, sample), "estimate-template.pdf", CONTENT_TYPES["pdf"]
    raise ValueError("Format must be xlsx, csv, pdf, or docx")


def build_report(estimate_id: str, fmt: str = "xlsx", lang: str = "en") -> tuple[bytes, str, str]:
    snap = snapshot(estimate_id)
    if not snap:
        raise ValueError("Estimate not found")
    fmt = fmt.lower()
    title = snap["title_en"]
    base = title.rsplit(".", 1)[0] if "." in title else title
    headers = ["Work", "Unit", "Qty", "Contractor", "Reference", "Deviation %", "Status", "Match"]
    rows = [
        [
            line["name_en"],
            line["unit"],
            line["qty"],
            line["contractor_rate"] or "",
            line["reference_rate"],
            line["deviation_pct"] or "",
            line["flag"],
            line["match"],
        ]
        for line in snap["lines"]
    ]
    code = {"red": "S1", "amber": "S2", "green": "S3"}.get(snap["score"]["light"], "")
    summary = [
        f"Contractor: {snap['score']['contractor_total']}",
        f"Reference: {snap['score']['reference_total']}",
        f"Gap: {snap['score']['deviation_pct'] or ''}",
        f"Code: {code}",
        snap["score"]["sentence_en" if lang == "en" else "sentence_az"],
    ]

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        for line in summary:
            writer.writerow([line])
        writer.writerow([])
        writer.writerow(headers)
        writer.writerows(rows)
        return buf.getvalue().encode("utf-8-sig"), f"{base} check.csv", CONTENT_TYPES["csv"]

    if fmt == "xlsx":
        from openpyxl import Workbook
        book = Workbook()
        sheet = book.active
        sheet.title = "Check"
        for line in summary:
            sheet.append([line])
        sheet.append([])
        sheet.append(headers)
        for row in rows:
            sheet.append(row)
        out = io.BytesIO()
        book.save(out)
        return out.getvalue(), f"{base} check.xlsx", CONTENT_TYPES["xlsx"]

    if fmt == "docx":
        from docx import Document
        doc = Document()
        doc.add_heading(title, level=1)
        for line in summary:
            doc.add_paragraph(line)
        table = doc.add_table(rows=1, cols=len(headers))
        for index, header in enumerate(headers):
            table.rows[0].cells[index].text = header
        for row in rows:
            cells = table.add_row().cells
            for index, value in enumerate(row):
                cells[index].text = str(value)
        out = io.BytesIO()
        doc.save(out)
        return out.getvalue(), f"{base} report.docx", CONTENT_TYPES["docx"]

    if fmt == "pdf":
        return _simple_pdf(title, headers, rows, summary), f"{base} report.pdf", CONTENT_TYPES["pdf"]

    raise ValueError("Format must be xlsx, csv, pdf, or docx")


def _simple_pdf(title: str, headers: list[str], rows: list[list[Any]], summary: list[str] | None = None) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    pdf = canvas.Canvas(buf, pagesize=A4)
    width, height = A4
    y = height - 40
    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(40, y, title[:90])
    y -= 24
    pdf.setFont("Helvetica", 9)
    for line in summary or []:
        pdf.drawString(40, y, str(line)[:110])
        y -= 12
        if y < 60:
            pdf.showPage()
            y = height - 40
            pdf.setFont("Helvetica", 9)
    y -= 8
    pdf.setFont("Helvetica-Bold", 8)
    pdf.drawString(40, y, " | ".join(headers)[:110])
    y -= 14
    pdf.setFont("Helvetica", 8)
    for row in rows:
        text = " | ".join(str(cell) for cell in row)[:110]
        pdf.drawString(40, y, text)
        y -= 11
        if y < 40:
            pdf.showPage()
            y = height - 40
            pdf.setFont("Helvetica", 8)
    pdf.save()
    return buf.getvalue()

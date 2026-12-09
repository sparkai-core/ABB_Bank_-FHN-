"""Build the blank upload template and the completed check report in four formats."""

import csv
import io

CODE_LABEL = {"red": "S1", "amber": "S2", "green": "S3"}

TEMPLATE_HEADER = ["code", "work", "unit", "qty", "contractor_rate"]
TEMPLATE_SAMPLE = [
    ["01-01-001-01", "Excavation by excavator", "m3", "1200", "8.50"],
    ["06-01-001-01", "Blinding concrete", "m3", "80", "160.00"],
    ["", "Plastering", "m2", "300", "22.00"],
]

REPORT_HEADER = ["work", "unit", "qty", "contractor_rate", "reference_rate", "deviation_pct", "status", "match"]


def _report_rows(snapshot):
    for line in snapshot["lines"]:
        yield [
            line["name_en"],
            line["unit"],
            line["qty"],
            line["contractor_rate"] or "",
            line["reference_rate"],
            line["deviation_pct"] or "",
            line["flag"],
            line["match"],
        ]


# ---------------------------------------------------------------- CSV

def template_csv() -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(TEMPLATE_HEADER)
    writer.writerows(TEMPLATE_SAMPLE)
    return buffer.getvalue().encode("utf-8-sig")


def report_csv(snapshot) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(REPORT_HEADER)
    for row in _report_rows(snapshot):
        writer.writerow(row)
    return buffer.getvalue().encode("utf-8-sig")


# ---------------------------------------------------------------- XLSX

def _xlsx(header, rows, title, summary=None) -> bytes:
    import openpyxl
    from openpyxl.styles import Font, PatternFill

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = title[:31]
    head_fill = PatternFill("solid", fgColor="B61D29")
    head_font = Font(bold=True, color="FFFFFF")
    sheet.append(header)
    for cell in sheet[1]:
        cell.fill = head_fill
        cell.font = head_font
    for row in rows:
        sheet.append(row)
    for column in sheet.columns:
        width = max((len(str(cell.value)) for cell in column if cell.value is not None), default=10)
        sheet.column_dimensions[column[0].column_letter].width = min(48, width + 2)
    if summary:
        sheet.append([])
        for key, value in summary:
            sheet.append([key, value])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def template_xlsx() -> bytes:
    return _xlsx(TEMPLATE_HEADER, TEMPLATE_SAMPLE, "Template")


def report_xlsx(snapshot) -> bytes:
    score = snapshot["score"]
    summary = [
        ("Contractor total", score["contractor_total"]),
        ("Reference total", score["reference_total"]),
        ("Difference %", score.get("deviation_pct") or ""),
        ("Code", CODE_LABEL.get(score["light"], "")),
        ("Summary", score["sentence_en"]),
    ]
    return _xlsx(REPORT_HEADER, list(_report_rows(snapshot)), "Check", summary)


# ---------------------------------------------------------------- DOCX

def _docx(title, header, rows, summary=None) -> bytes:
    import docx
    from docx.shared import Pt

    document = docx.Document()
    document.add_heading(title, level=1)
    if summary:
        for key, value in summary:
            para = document.add_paragraph()
            run = para.add_run(f"{key}: ")
            run.bold = True
            para.add_run(str(value))
    table = document.add_table(rows=1, cols=len(header))
    table.style = "Light Grid Accent 1"
    for index, label in enumerate(header):
        cell = table.rows[0].cells[index]
        cell.text = label
        for run in cell.paragraphs[0].runs:
            run.font.bold = True
            run.font.size = Pt(9)
    for row in rows:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cells[index].text = str(value)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def template_docx() -> bytes:
    return _docx("Estimate upload template", TEMPLATE_HEADER, TEMPLATE_SAMPLE)


def report_docx(snapshot) -> bytes:
    score = snapshot["score"]
    summary = [
        ("Estimate", snapshot["title_en"]),
        ("Contractor total", score["contractor_total"]),
        ("Reference total", score["reference_total"]),
        ("Difference %", score.get("deviation_pct") or ""),
        ("Code", CODE_LABEL.get(score["light"], "")),
        ("Summary", score["sentence_en"]),
    ]
    return _docx("Estimate check report", REPORT_HEADER, list(_report_rows(snapshot)), summary)


# ---------------------------------------------------------------- PDF

def _pdf(title, header, rows, summary=None) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), title=title)
    styles = getSampleStyleSheet()
    flow = [Paragraph(title, styles["Title"]), Spacer(1, 10)]
    if summary:
        for key, value in summary:
            flow.append(Paragraph(f"<b>{key}:</b> {value}", styles["Normal"]))
        flow.append(Spacer(1, 10))
    data = [header] + [[str(cell) for cell in row] for row in rows]
    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#B61D29")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D5D9DF")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F4F6F8")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    flow.append(table)
    doc.build(flow)
    return out.getvalue()


def template_pdf() -> bytes:
    return _pdf("Estimate upload template", TEMPLATE_HEADER, TEMPLATE_SAMPLE)


def report_pdf(snapshot) -> bytes:
    score = snapshot["score"]
    summary = [
        ("Estimate", snapshot["title_en"]),
        ("Contractor total", score["contractor_total"]),
        ("Reference total", score["reference_total"]),
        ("Difference %", score.get("deviation_pct") or ""),
        ("Code", CODE_LABEL.get(score["light"], "")),
        ("Summary", score["sentence_en"]),
    ]
    return _pdf("Estimate check report", REPORT_HEADER, list(_report_rows(snapshot)), summary)


FORMATS = {
    "csv": ("text/csv", "csv"),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
    "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
    "pdf": ("application/pdf", "pdf"),
}

TEMPLATE_BUILDERS = {"csv": template_csv, "xlsx": template_xlsx, "docx": template_docx, "pdf": template_pdf}
REPORT_BUILDERS = {"csv": report_csv, "xlsx": report_xlsx, "docx": report_docx, "pdf": report_pdf}

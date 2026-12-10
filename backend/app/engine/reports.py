"""Executive Kapital Bank / FHN estimate check reports in PDF, Excel, Word, and CSV.

Supports English (en) and Azerbaijani (az) with Unicode TTF font discovery for PDF,
branded crimson/slate typography, KPI summary cards, cost breakdown, status badges,
decision sign-off block, and running page footers.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import os
from xml.sax.saxutils import escape as xml_escape

BRAND_HEX = "B61D29"
BRAND_DARK_HEX = "8E1420"
BRAND_SOFT_HEX = "FDE7E8"
INK_HEX = "1F2428"
MUTED_HEX = "5E666E"
LINE_HEX = "DCE2E8"
ZEBRA_HEX = "F7F9FB"
PANEL_HEX = "F3F5F8"

STATUS_PALETTE = {
    "under": ("C0261B", "FDEDED"),
    "gap": ("C0261B", "FDEDED"),
    "arithmetic": ("C0261B", "FDEDED"),
    "over": ("345494", "EAEFF8"),
    "unit": ("B45309", "FBF2DF"),
    "close": ("0F7A62", "E6F6F0"),
}

LIGHT_PALETTE = {
    "red": ("S1", "C0261B", "FDEDED"),
    "amber": ("S2", "B45309", "FBF2DF"),
    "green": ("S3", "0F7A62", "E6F6F0"),
}

LABELS = {
    "en": {
        "brand": "Kapital Bank · FHN Smeta Yoxlama",
        "title": "Estimate Verification Report",
        "subtitle": "Independent FHN norm & pricing audit",
        "generated": "Generated",
        "estimate": "Estimate File",
        "price_book": "Reference Book",
        "index_factor": "Price Index",
        "risk_code": "Risk Rating",
        "contractor_total": "Contractor Total",
        "reference_total": "FHN Reference Total",
        "difference": "Overall Deviation",
        "line_count": "Checked Lines",
        "finding": "Executive Finding",
        "decision": "Analyst Decision",
        "decision_none": "Pending analyst sign-off",
        "cost_parts": "Reference Cost Breakdown (AZN)",
        "wage": "Wages",
        "machine": "Machinery",
        "material": "Materials",
        "overhead": "Overhead",
        "profit": "Profit",
        "other": "Manual",
        "lines_section": "Line-by-Line Audit Schedule",
        "summary_sheet": "Executive Summary",
        "lines_sheet": "Line Items",
        "issues_title": "Audit Findings Summary",
        "waiting": "Awaiting confirmation",
        "confirmed": "Confirmed",
        "needs_review": "Needs review",
        "light_note": {"red": "Act", "amber": "Check", "green": "Within band"},
        "decision_map": {"accept": "Accepted", "query": "Sent for Query", "reject": "Rejected"},
        "flags": {
            "under": "Underpriced",
            "over": "Overpriced",
            "close": "Within band",
            "gap": "Missing price",
            "unit": "Unit mismatch",
            "arithmetic": "Math error",
        },
        "cols": ["#", "Code", "Work Description", "Unit", "Qty", "Contractor", "Reference", "Gap %", "Status"],
        "xlsx_cols": ["#", "Code", "Work Description", "Section", "Unit", "Qty", "Contractor Rate", "Reference Rate", "Contractor Amount", "Reference Amount", "Gap %", "Status", "Match"],
        "footer": "Kapital Bank · FHN Smeta Yoxlama · Confidential Audit Report",
    },
    "az": {
        "brand": "Kapital Bank · FHN Smeta Yoxlama",
        "title": "Smeta Yoxlama Hesabatı",
        "subtitle": "FHN normativ və qiymət auditi",
        "generated": "Tarix",
        "estimate": "Smeta Faylı",
        "price_book": "İstinad Bazası",
        "index_factor": "Qiymət İndeksi",
        "risk_code": "Risk Kodu",
        "contractor_total": "Podratçı Cəmi",
        "reference_total": "FHN İstinad Cəmi",
        "difference": "Ümumi Fərq",
        "line_count": "Yoxlanan Sətirlər",
        "finding": "Ümumi Nəticə",
        "decision": "Analitik Qərarı",
        "decision_none": "Qərar gözlənilir",
        "cost_parts": "İstinad Xərc Tərkibi (AZN)",
        "wage": "Əməkhaqqı",
        "machine": "Maşın-mexanizm",
        "material": "Material",
        "overhead": "Üstəlik xərc",
        "profit": "Smeta gəliri",
        "other": "Əl ilə",
        "lines_section": "Sətir-sətir Yoxlama Cədvəli",
        "summary_sheet": "Ümumi Xülasə",
        "lines_sheet": "İş Sətirləri",
        "issues_title": "Tapıntıların Xülasəsi",
        "waiting": "Təsdiq gözləyir",
        "confirmed": "Təsdiqlənib",
        "needs_review": "Baxılmalıdır",
        "light_note": {"red": "Tədbir gör", "amber": "Yoxla", "green": "Hədd daxilində"},
        "decision_map": {"accept": "Qəbul edilib", "query": "Sorğu göndərilib", "reject": "Rədd edilib"},
        "flags": {
            "under": "Aşağı qiymət",
            "over": "Yuxarı qiymət",
            "close": "Hədd daxilində",
            "gap": "Qiymət yoxdur",
            "unit": "Vahid fərqi",
            "arithmetic": "Hesab səhvi",
        },
        "cols": ["#", "Kod", "İşin Təsviri", "Vahid", "Miqdar", "Podratçı", "İstinad", "Fərq %", "Status"],
        "xlsx_cols": ["#", "Kod", "İşin Təsviri", "Bölmə", "Vahid", "Miqdar", "Podratçı Qiyməti", "İstinad Qiyməti", "Podratçı Məbləği", "İstinad Məbləği", "Fərq %", "Status", "Uyğunluq"],
        "footer": "Kapital Bank · FHN Smeta Yoxlama · Məxfi Audit Hesabatı",
    },
}

TEMPLATE_HEADER = ["code", "work", "unit", "qty", "contractor_rate"]
TEMPLATE_SAMPLE = [
    ["01-01-001-01", "Excavation by excavator", "m3", "1200", "8.50"],
    ["06-01-001-01", "Blinding concrete", "m3", "80", "160.00"],
    ["", "Plastering", "m2", "300", "22.00"],
]


def _lang_dict(lang: str) -> tuple[str, dict]:
    code = "az" if str(lang or "").lower().startswith("az") else "en"
    return code, LABELS[code]


def _fmt_money(val) -> str:
    if val in (None, ""):
        return "—"
    try:
        return f"{float(val):,.2f}"
    except (TypeError, ValueError):
        return str(val)


def _fmt_num(val) -> float | None:
    if val in (None, ""):
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _fmt_pct(val) -> str:
    if val in (None, ""):
        return "—"
    try:
        n = float(val)
        return f"+{n:.1f}%" if n > 0 else f"{n:.1f}%"
    except (TypeError, ValueError):
        return str(val)


def _extract_meta(snapshot: dict, lang: str) -> dict:
    lcode, L = _lang_dict(lang)
    score = snapshot.get("score") or {}
    light = score.get("light") or "amber"
    code_lbl, light_fg, light_bg = LIGHT_PALETTE.get(light, LIGHT_PALETTE["amber"])
    lines = snapshot.get("lines") or []
    waiting = sum(1 for ln in lines if ln.get("match") == "needs_review")
    decision = snapshot.get("decision") or {}
    choice = decision.get("choice") or ""
    dec_label = L["decision_map"].get(choice, L["decision_none"])
    dec_parts = [dec_label]
    if decision.get("by"):
        dec_parts.append(str(decision["by"]))
    if decision.get("note"):
        dec_parts.append(f'"{decision["note"]}"')
    return {
        "lang": lcode,
        "L": L,
        "title": snapshot.get("title_az") if lcode == "az" else snapshot.get("title_en") or snapshot.get("title_az") or "Estimate",
        "sentence": score.get("sentence_az") if lcode == "az" else score.get("sentence_en") or "",
        "notice": snapshot.get("notice_az") if lcode == "az" else snapshot.get("notice_en") or "",
        "light": light,
        "code_lbl": code_lbl,
        "light_fg": light_fg,
        "light_bg": light_bg,
        "light_note": L["light_note"].get(light, ""),
        "contractor_total": score.get("contractor_total") or "0.00",
        "reference_total": score.get("reference_total") or "0.00",
        "deviation_pct": score.get("deviation_pct"),
        "parts": score.get("parts") or {},
        "price_book": snapshot.get("price_book") or "NK 150 / 25.05.2021",
        "index_factor": snapshot.get("index_factor") or "1.0000",
        "lines": lines,
        "waiting": waiting,
        "decision_text": " · ".join(dec_parts),
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%d.%m.%Y %H:%M UTC"),
    }


# ---------------------------------------------------------------- CSV

def template_csv() -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(TEMPLATE_HEADER)
    writer.writerows(TEMPLATE_SAMPLE)
    return buffer.getvalue().encode("utf-8-sig")


def report_csv(snapshot: dict, lang: str = "en") -> bytes:
    m = _extract_meta(snapshot, lang)
    L = m["L"]
    lcode = m["lang"]
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(L["xlsx_cols"])
    for idx, ln in enumerate(m["lines"], start=1):
        name = ln.get("name_az") if lcode == "az" else ln.get("name_en")
        section = ln.get("section_az") if lcode == "az" else ln.get("section_en")
        flag_lbl = L["flags"].get(ln.get("flag") or "", ln.get("flag") or "")
        match_lbl = L["confirmed"] if ln.get("match") == "confirmed" else L["needs_review"]
        writer.writerow([
            idx,
            ln.get("code") or "",
            name or "",
            section or "",
            ln.get("unit") or "",
            ln.get("qty") or "",
            ln.get("contractor_rate") if ln.get("contractor_rate") is not None else "",
            ln.get("reference_rate") or "",
            ln.get("contractor_amount") if ln.get("contractor_amount") is not None else "",
            ln.get("reference_amount") or "",
            ln.get("deviation_pct") if ln.get("deviation_pct") is not None else "",
            flag_lbl,
            match_lbl,
        ])
    return buffer.getvalue().encode("utf-8-sig")


# ---------------------------------------------------------------- XLSX

def _xlsx_template(header, rows, title) -> bytes:
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = title[:31]
    thin = Side(style="thin", color=LINE_HEX)
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    head_fill = PatternFill("solid", fgColor=BRAND_HEX)
    head_font = Font(name="Segoe UI", bold=True, color="FFFFFF", size=10)
    body_font = Font(name="Segoe UI", color=INK_HEX, size=10)
    sheet.append(header)
    sheet.row_dimensions[1].height = 24
    for cell in sheet[1]:
        cell.fill = head_fill
        cell.font = head_font
        cell.alignment = Alignment(vertical="center", horizontal="left")
        cell.border = border
    for row in rows:
        sheet.append(row)
    for r in sheet.iter_rows(min_row=2):
        for cell in r:
            cell.font = body_font
            cell.border = border
    for column in sheet.columns:
        width = max((len(str(cell.value)) for cell in column if cell.value is not None), default=12)
        sheet.column_dimensions[column[0].column_letter].width = min(46, width + 4)
    sheet.freeze_panes = "A2"
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def template_xlsx() -> bytes:
    return _xlsx_template(TEMPLATE_HEADER, TEMPLATE_SAMPLE, "Template")


def report_xlsx(snapshot: dict, lang: str = "en") -> bytes:
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    m = _extract_meta(snapshot, lang)
    L = m["L"]
    lcode = m["lang"]

    book = openpyxl.Workbook()
    thin = Side(style="thin", color=LINE_HEX)
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    # ---------- Sheet 1: Executive Summary ----------
    ws = book.active
    ws.title = L["summary_sheet"][:31]
    ws.views.sheetView[0].showGridLines = False

    ws.merge_cells("A1:E1")
    ws["A1"] = L["brand"]
    ws["A1"].font = Font(name="Segoe UI", bold=True, size=10, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=BRAND_HEX)
    ws["A1"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws.row_dimensions[1].height = 24

    ws.merge_cells("A2:E2")
    ws["A2"] = f"{L['title']} — {m['title']}"
    ws["A2"].font = Font(name="Segoe UI", bold=True, size=15, color=INK_HEX)
    ws["A2"].alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[2].height = 30

    ws.merge_cells("A3:E3")
    ws["A3"] = f"{L['generated']}: {m['generated_at']}   |   {L['price_book']}: {m['price_book']}   |   {L['index_factor']}: × {m['index_factor']}"
    ws["A3"].font = Font(name="Segoe UI", size=9.5, color=MUTED_HEX)
    ws.row_dimensions[3].height = 20

    # KPI Summary block
    kpi_headers = [L["contractor_total"], L["reference_total"], L["difference"], L["risk_code"], L["line_count"]]
    kpi_vals = [
        _fmt_num(m["contractor_total"]),
        _fmt_num(m["reference_total"]),
        (_fmt_num(m["deviation_pct"]) / 100.0) if _fmt_num(m["deviation_pct"]) is not None else "—",
        f"{m['code_lbl']} · {m['light_note']}",
        f"{len(m['lines'])} ({m['waiting']} {L['waiting'].lower()})" if m["waiting"] else len(m["lines"]),
    ]
    ws.row_dimensions[5].height = 22
    ws.row_dimensions[6].height = 28
    for col_i, (h_lbl, val) in enumerate(zip(kpi_headers, kpi_vals), start=1):
        hc = ws.cell(row=5, column=col_i, value=h_lbl)
        hc.font = Font(name="Segoe UI", bold=True, size=9, color=MUTED_HEX)
        hc.fill = PatternFill("solid", fgColor=PANEL_HEX)
        hc.alignment = Alignment(vertical="center", horizontal="center")
        hc.border = border

        vc = ws.cell(row=6, column=col_i, value=val)
        vc.font = Font(name="Segoe UI", bold=True, size=12, color=m["light_fg"] if col_i in (3, 4) else INK_HEX)
        vc.fill = PatternFill("solid", fgColor=m["light_bg"] if col_i == 4 else "FFFFFF")
        vc.alignment = Alignment(vertical="center", horizontal="center")
        vc.border = border
        if col_i in (1, 2) and isinstance(val, float):
            vc.number_format = '#,##0.00 "AZN"'
        elif col_i == 3 and isinstance(val, float):
            vc.number_format = "+0.0%;-0.0%;0.0%"

    # Executive finding & decision
    ws.merge_cells("A8:E8")
    ws["A8"] = f"{L['finding']}: {m['sentence']}"
    ws["A8"].font = Font(name="Segoe UI", bold=True, size=10.5, color=INK_HEX)
    ws["A8"].fill = PatternFill("solid", fgColor=m["light_bg"])
    ws["A8"].alignment = Alignment(vertical="center", wrap_text=True, indent=1)
    ws.row_dimensions[8].height = 28
    for c in range(1, 6):
        ws.cell(row=8, column=c).border = border

    ws.merge_cells("A9:E9")
    ws["A9"] = f"{L['decision']}: {m['decision_text']}"
    ws["A9"].font = Font(name="Segoe UI", size=10, color=MUTED_HEX)
    ws["A9"].fill = PatternFill("solid", fgColor="FFFFFF")
    ws["A9"].alignment = Alignment(vertical="center", wrap_text=True, indent=1)
    ws.row_dimensions[9].height = 24
    for c in range(1, 6):
        ws.cell(row=9, column=c).border = border

    # Cost Breakdown Table
    ws.merge_cells("A11:E11")
    ws["A11"] = L["cost_parts"]
    ws["A11"].font = Font(name="Segoe UI", bold=True, size=10.5, color=INK_HEX)
    ws.row_dimensions[11].height = 22
    parts = m["parts"]
    part_cols = [
        (L["wage"], _fmt_num(parts.get("wage")) or 0.0),
        (L["machine"], _fmt_num(parts.get("machine")) or 0.0),
        (L["material"], _fmt_num(parts.get("material")) or 0.0),
        (L["overhead"], _fmt_num(parts.get("overhead")) or 0.0),
        (L["profit"], _fmt_num(parts.get("profit")) or 0.0),
    ]
    ws.row_dimensions[12].height = 20
    ws.row_dimensions[13].height = 24
    for col_i, (plbl, pval) in enumerate(part_cols, start=1):
        c1 = ws.cell(row=12, column=col_i, value=plbl)
        c1.font = Font(name="Segoe UI", bold=True, size=9, color=MUTED_HEX)
        c1.fill = PatternFill("solid", fgColor=PANEL_HEX)
        c1.alignment = Alignment(horizontal="center", vertical="center")
        c1.border = border
        c2 = ws.cell(row=13, column=col_i, value=pval)
        c2.font = Font(name="Segoe UI", bold=True, size=10.5, color=INK_HEX)
        c2.number_format = "#,##0.00"
        c2.alignment = Alignment(horizontal="center", vertical="center")
        c2.border = border

    # Issue breakdown
    ws.merge_cells("A15:E15")
    ws["A15"] = L["issues_title"]
    ws["A15"].font = Font(name="Segoe UI", bold=True, size=10.5, color=INK_HEX)
    ws.row_dimensions[15].height = 22
    issue_keys = ["under", "over", "gap", "arithmetic", "close"]
    ws.row_dimensions[16].height = 20
    ws.row_dimensions[17].height = 24
    for col_i, fk in enumerate(issue_keys, start=1):
        cnt = sum(1 for ln in m["lines"] if ln.get("flag") == fk)
        fg, bg = STATUS_PALETTE.get(fk, (INK_HEX, PANEL_HEX))
        c1 = ws.cell(row=16, column=col_i, value=L["flags"].get(fk, fk))
        c1.font = Font(name="Segoe UI", bold=True, size=9, color=MUTED_HEX)
        c1.fill = PatternFill("solid", fgColor=PANEL_HEX)
        c1.alignment = Alignment(horizontal="center", vertical="center")
        c1.border = border
        c2 = ws.cell(row=17, column=col_i, value=cnt)
        c2.font = Font(name="Segoe UI", bold=True, size=11, color=fg if cnt else MUTED_HEX)
        c2.fill = PatternFill("solid", fgColor=bg if cnt else "FFFFFF")
        c2.alignment = Alignment(horizontal="center", vertical="center")
        c2.border = border

    if m["notice"]:
        ws.merge_cells("A19:E19")
        ws["A19"] = m["notice"]
        ws["A19"].font = Font(name="Segoe UI", italic=True, size=8.5, color=MUTED_HEX)

    for col_letter, width in [("A", 24), ("B", 24), ("C", 22), ("D", 22), ("E", 24)]:
        ws.column_dimensions[col_letter].width = width

    # ---------- Sheet 2: Line Items ----------
    wl = book.create_sheet(title=L["lines_sheet"][:31])
    wl.append(L["xlsx_cols"])
    wl.row_dimensions[1].height = 26
    head_fill = PatternFill("solid", fgColor=BRAND_HEX)
    head_font = Font(name="Segoe UI", bold=True, size=9.5, color="FFFFFF")
    for cell in wl[1]:
        cell.fill = head_fill
        cell.font = head_font
        cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
        cell.border = border

    zebra_fill = PatternFill("solid", fgColor=ZEBRA_HEX)
    white_fill = PatternFill("solid", fgColor="FFFFFF")
    body_font = Font(name="Segoe UI", size=9.5, color=INK_HEX)

    for idx, ln in enumerate(m["lines"], start=1):
        name = ln.get("name_az") if lcode == "az" else ln.get("name_en")
        section = ln.get("section_az") if lcode == "az" else ln.get("section_en")
        flag = ln.get("flag") or "close"
        flag_lbl = L["flags"].get(flag, flag)
        match_lbl = L["confirmed"] if ln.get("match") == "confirmed" else L["needs_review"]
        dev_val = _fmt_num(ln.get("deviation_pct"))
        row_vals = [
            idx,
            ln.get("code") or "",
            name or "",
            section or "",
            ln.get("unit") or "",
            _fmt_num(ln.get("qty")),
            _fmt_num(ln.get("contractor_rate")),
            _fmt_num(ln.get("reference_rate")),
            _fmt_num(ln.get("contractor_amount")),
            _fmt_num(ln.get("reference_amount")),
            (dev_val / 100.0) if dev_val is not None else None,
            flag_lbl,
            match_lbl,
        ]
        wl.append(row_vals)
        r_idx = idx + 1
        wl.row_dimensions[r_idx].height = 20
        base_fill = zebra_fill if idx % 2 == 0 else white_fill
        for c_i in range(1, len(row_vals) + 1):
            cell = wl.cell(row=r_idx, column=c_i)
            cell.font = body_font
            cell.fill = base_fill
            cell.border = border
            if c_i in (1, 5, 12, 13):
                cell.alignment = Alignment(vertical="center", horizontal="center")
            elif c_i in (6, 7, 8, 9, 10, 11):
                cell.alignment = Alignment(vertical="center", horizontal="right")
            else:
                cell.alignment = Alignment(vertical="center", horizontal="left", wrap_text=(c_i == 3))
            if c_i == 6 and isinstance(cell.value, float):
                cell.number_format = "#,##0.##"
            elif c_i in (7, 8, 9, 10) and isinstance(cell.value, float):
                cell.number_format = "#,##0.00"
            elif c_i == 11 and isinstance(cell.value, float):
                cell.number_format = "+0.0%;-0.0%;0.0%"
        fg, bg = STATUS_PALETTE.get(flag, (INK_HEX, ZEBRA_HEX))
        st_cell = wl.cell(row=r_idx, column=12)
        st_cell.font = Font(name="Segoe UI", bold=True, size=9, color=fg)
        st_cell.fill = PatternFill("solid", fgColor=bg)

    widths = [6, 14, 42, 18, 9, 10, 15, 15, 16, 16, 11, 15, 14]
    for i, w in enumerate(widths, start=1):
        wl.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w
    wl.freeze_panes = "A2"
    wl.auto_filter.ref = f"A1:M{len(m['lines']) + 1}"

    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


# ---------------------------------------------------------------- DOCX

def _set_cell_bg(cell, hex_color: str) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), hex_color)
    tcPr.append(shd)


def _set_cell_margins(cell, top=80, bottom=80, left=110, right=110) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        tcMar.append(el)
    tcPr.append(tcMar)


def _set_table_borders(table, color=LINE_HEX) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    tblPr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{side}")
        b.set(qn("w:val"), "single")
        b.set(qn("w:sz"), "4")
        b.set(qn("w:space"), "0")
        b.set(qn("w:color"), color)
        borders.append(b)
    tblPr.append(borders)


def template_docx() -> bytes:
    import docx
    from docx.shared import Inches, Pt, RGBColor

    document = docx.Document()
    for sec in document.sections:
        sec.top_margin = Inches(0.6)
        sec.bottom_margin = Inches(0.6)
        sec.left_margin = Inches(0.6)
        sec.right_margin = Inches(0.6)
    p = document.add_paragraph()
    r = p.add_run("Kapital Bank · Estimate Upload Template")
    r.bold = True
    r.font.size = Pt(15)
    r.font.color.rgb = RGBColor.from_string(BRAND_HEX)

    table = document.add_table(rows=1, cols=len(TEMPLATE_HEADER))
    _set_table_borders(table)
    for i, lbl in enumerate(TEMPLATE_HEADER):
        c = table.rows[0].cells[i]
        _set_cell_bg(c, BRAND_HEX)
        _set_cell_margins(c)
        run = c.paragraphs[0].add_run(lbl)
        run.bold = True
        run.font.size = Pt(9.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    for row in TEMPLATE_SAMPLE:
        cells = table.add_row().cells
        for i, val in enumerate(row):
            _set_cell_margins(cells[i])
            run = cells[i].paragraphs[0].add_run(str(val))
            run.font.size = Pt(9.5)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def report_docx(snapshot: dict, lang: str = "en") -> bytes:
    import docx
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Inches, Pt, RGBColor

    m = _extract_meta(snapshot, lang)
    L = m["L"]
    lcode = m["lang"]

    document = docx.Document()
    for sec in document.sections:
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = Inches(11.69), Inches(8.27)
        sec.top_margin = Inches(0.55)
        sec.bottom_margin = Inches(0.55)
        sec.left_margin = Inches(0.55)
        sec.right_margin = Inches(0.55)
        footer_p = sec.footer.paragraphs[0]
        footer_p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        fr = footer_p.add_run(f"{L['footer']}   |   {m['generated_at']}")
        fr.font.size = Pt(8)
        fr.font.color.rgb = RGBColor.from_string(MUTED_HEX)

    # Brand eyebrow + document title
    p_brand = document.add_paragraph()
    p_brand.paragraph_format.space_after = Pt(2)
    rb = p_brand.add_run(L["brand"].upper())
    rb.bold = True
    rb.font.size = Pt(9)
    rb.font.color.rgb = RGBColor.from_string(BRAND_HEX)

    p_title = document.add_paragraph()
    p_title.paragraph_format.space_after = Pt(3)
    rt = p_title.add_run(f"{L['title']} — {m['title']}")
    rt.bold = True
    rt.font.size = Pt(16)
    rt.font.color.rgb = RGBColor.from_string(INK_HEX)

    p_meta = document.add_paragraph()
    p_meta.paragraph_format.space_after = Pt(10)
    rm = p_meta.add_run(f"{L['generated']}: {m['generated_at']}   •   {L['price_book']}: {m['price_book']}   •   {L['index_factor']}: × {m['index_factor']}")
    rm.font.size = Pt(8.5)
    rm.font.color.rgb = RGBColor.from_string(MUTED_HEX)

    # 4-column KPI strip table
    kpi_tbl = document.add_table(rows=2, cols=4)
    _set_table_borders(kpi_tbl)
    kpis = [
        (L["contractor_total"], f"{_fmt_money(m['contractor_total'])} AZN", INK_HEX, "FFFFFF"),
        (L["reference_total"], f"{_fmt_money(m['reference_total'])} AZN", INK_HEX, "FFFFFF"),
        (L["difference"], _fmt_pct(m["deviation_pct"]), m["light_fg"], "FFFFFF"),
        (L["risk_code"], f"{m['code_lbl']} · {m['light_note']}", m["light_fg"], m["light_bg"]),
    ]
    for i, (klbl, kval, fg, bg) in enumerate(kpis):
        c0 = kpi_tbl.rows[0].cells[i]
        _set_cell_bg(c0, PANEL_HEX)
        _set_cell_margins(c0, top=60, bottom=40, left=100, right=100)
        r0 = c0.paragraphs[0].add_run(klbl)
        r0.bold = True
        r0.font.size = Pt(8.5)
        r0.font.color.rgb = RGBColor.from_string(MUTED_HEX)

        c1 = kpi_tbl.rows[1].cells[i]
        _set_cell_bg(c1, bg)
        _set_cell_margins(c1, top=70, bottom=70, left=100, right=100)
        r1 = c1.paragraphs[0].add_run(kval)
        r1.bold = True
        r1.font.size = Pt(12)
        r1.font.color.rgb = RGBColor.from_string(fg)

    # Finding + Decision callout
    sp = document.add_paragraph()
    sp.paragraph_format.space_before = Pt(4)
    sp.paragraph_format.space_after = Pt(4)

    call_tbl = document.add_table(rows=1, cols=1)
    _set_table_borders(call_tbl, color=m["light_fg"])
    cc = call_tbl.rows[0].cells[0]
    _set_cell_bg(cc, m["light_bg"])
    _set_cell_margins(cc, top=90, bottom=90, left=140, right=140)
    cp1 = cc.paragraphs[0]
    cp1.paragraph_format.space_after = Pt(3)
    rc1 = cp1.add_run(f"{L['finding']}: ")
    rc1.bold = True
    rc1.font.size = Pt(9.5)
    rc1.font.color.rgb = RGBColor.from_string(m["light_fg"])
    rc2 = cp1.add_run(m["sentence"])
    rc2.bold = True
    rc2.font.size = Pt(9.5)
    rc2.font.color.rgb = RGBColor.from_string(INK_HEX)

    cp2 = cc.add_paragraph()
    cp2.paragraph_format.space_after = Pt(0)
    rd1 = cp2.add_run(f"{L['decision']}: ")
    rd1.bold = True
    rd1.font.size = Pt(9)
    rd1.font.color.rgb = RGBColor.from_string(MUTED_HEX)
    rd2 = cp2.add_run(m["decision_text"])
    rd2.font.size = Pt(9)
    rd2.font.color.rgb = RGBColor.from_string(INK_HEX)

    # Line items heading
    lh = document.add_paragraph()
    lh.paragraph_format.space_before = Pt(10)
    lh.paragraph_format.space_after = Pt(4)
    rlh = lh.add_run(f"{L['lines_section']} ({len(m['lines'])})")
    rlh.bold = True
    rlh.font.size = Pt(11)
    rlh.font.color.rgb = RGBColor.from_string(INK_HEX)

    # Branded line table
    cols = L["cols"]
    tbl = document.add_table(rows=1, cols=len(cols))
    _set_table_borders(tbl)
    col_widths = [Inches(0.38), Inches(1.05), Inches(3.85), Inches(0.55), Inches(0.68), Inches(0.95), Inches(0.95), Inches(0.75), Inches(1.15)]
    for i, label in enumerate(cols):
        cell = tbl.rows[0].cells[i]
        cell.width = col_widths[i]
        _set_cell_bg(cell, BRAND_HEX)
        _set_cell_margins(cell, top=70, bottom=70, left=70, right=70)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT if i in (4, 5, 6, 7) else WD_ALIGN_PARAGRAPH.LEFT
        run = p.add_run(label)
        run.bold = True
        run.font.size = Pt(8.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    for idx, ln in enumerate(m["lines"], start=1):
        name = ln.get("name_az") if lcode == "az" else ln.get("name_en")
        flag = ln.get("flag") or "close"
        fg, bg = STATUS_PALETTE.get(flag, (INK_HEX, ZEBRA_HEX))
        vals = [
            str(idx),
            ln.get("code") or "",
            name or "",
            ln.get("unit") or "",
            str(ln.get("qty") or ""),
            _fmt_money(ln.get("contractor_rate")),
            _fmt_money(ln.get("reference_rate")),
            _fmt_pct(ln.get("deviation_pct")),
            L["flags"].get(flag, flag),
        ]
        cells = tbl.add_row().cells
        row_bg = ZEBRA_HEX if idx % 2 == 0 else "FFFFFF"
        for i, val in enumerate(vals):
            cells[i].width = col_widths[i]
            _set_cell_bg(cells[i], bg if i == 8 else row_bg)
            _set_cell_margins(cells[i], top=55, bottom=55, left=70, right=70)
            p = cells[i].paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT if i in (4, 5, 6, 7) else WD_ALIGN_PARAGRAPH.LEFT
            run = p.add_run(val)
            run.font.size = Pt(8.5)
            if i == 8:
                run.bold = True
                run.font.color.rgb = RGBColor.from_string(fg)
            elif i == 7 and flag in ("under", "gap", "arithmetic"):
                run.bold = True
                run.font.color.rgb = RGBColor.from_string(fg)
            else:
                run.font.color.rgb = RGBColor.from_string(INK_HEX)

    if m["notice"]:
        pn = document.add_paragraph()
        pn.paragraph_format.space_before = Pt(8)
        rn = pn.add_run(m["notice"])
        rn.italic = True
        rn.font.size = Pt(8)
        rn.font.color.rgb = RGBColor.from_string(MUTED_HEX)

    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


# ---------------------------------------------------------------- PDF

_PDF_FONTS_READY: tuple[str, str, bool] | None = None


def _ensure_pdf_fonts() -> tuple[str, str, bool]:
    """Register Unicode TTF Regular/Bold fonts so Azerbaijani & Cyrillic render cleanly."""
    global _PDF_FONTS_READY
    if _PDF_FONTS_READY is not None:
        return _PDF_FONTS_READY
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    candidates = [
        (r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\segoeuib.ttf"),
        (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\arialbd.ttf"),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
        ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"),
        ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    ]
    for reg_path, bold_path in candidates:
        if os.path.isfile(reg_path):
            try:
                pdfmetrics.registerFont(TTFont("SmetaSans", reg_path))
                if os.path.isfile(bold_path):
                    pdfmetrics.registerFont(TTFont("SmetaSansBold", bold_path))
                    _PDF_FONTS_READY = ("SmetaSans", "SmetaSansBold", True)
                else:
                    _PDF_FONTS_READY = ("SmetaSans", "SmetaSans", True)
                return _PDF_FONTS_READY
            except Exception:
                continue
    _PDF_FONTS_READY = ("Helvetica", "Helvetica-Bold", False)
    return _PDF_FONTS_READY


def _pdf_safe(text: str, has_unicode: bool) -> str:
    raw = str(text or "")
    if not has_unicode:
        for src, dst in (("Ə", "E"), ("ə", "e"), ("Ö", "O"), ("ö", "o"), ("Ü", "U"), ("ü", "u"),
                         ("Ğ", "G"), ("ğ", "g"), ("İ", "I"), ("ı", "i"), ("Ş", "S"), ("ş", "s"),
                         ("Ç", "C"), ("ç", "c"), ("—", "-"), ("−", "-"), ("•", "-"), ("×", "x")):
            raw = raw.replace(src, dst)
    return xml_escape(raw)


def template_pdf() -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    reg, bold, has_uni = _ensure_pdf_fonts()
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), leftMargin=32, rightMargin=32, topMargin=32, bottomMargin=36, title="Estimate Template")
    title_st = ParagraphStyle("T", fontName=bold, fontSize=16, textColor=colors.HexColor(f"#{BRAND_HEX}"))
    cell_st = ParagraphStyle("C", fontName=reg, fontSize=9, leading=12, textColor=colors.HexColor(f"#{INK_HEX}"))
    head_st = ParagraphStyle("H", fontName=bold, fontSize=9, leading=12, textColor=colors.white)

    data = [[Paragraph(_pdf_safe(c, has_uni), head_st) for c in TEMPLATE_HEADER]]
    for row in TEMPLATE_SAMPLE:
        data.append([Paragraph(_pdf_safe(c, has_uni), cell_st) for c in row])
    tbl = Table(data, colWidths=[110, 340, 70, 90, 120], repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(f"#{BRAND_HEX}")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor(f"#{ZEBRA_HEX}")]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor(f"#{LINE_HEX}")),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    doc.build([Paragraph(_pdf_safe("Kapital Bank · Estimate Upload Template", has_uni), title_st), Spacer(1, 14), tbl])
    return out.getvalue()


def report_pdf(snapshot: dict, lang: str = "en") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER, TA_RIGHT
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    reg, bold, has_uni = _ensure_pdf_fonts()
    m = _extract_meta(snapshot, lang)
    L = m["L"]
    lcode = m["lang"]

    page_w, page_h = landscape(A4)  # 841.89 x 595.28 pt
    margin_x = 30
    usable_w = page_w - 2 * margin_x  # ~781.89 pt

    out = io.BytesIO()
    doc = SimpleDocTemplate(
        out,
        pagesize=landscape(A4),
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=36,
        bottomMargin=36,
        title=f"{L['title']} - {m['title']}",
    )

    c_brand = colors.HexColor(f"#{BRAND_HEX}")
    c_ink = colors.HexColor(f"#{INK_HEX}")
    c_muted = colors.HexColor(f"#{MUTED_HEX}")
    c_line = colors.HexColor(f"#{LINE_HEX}")
    c_zebra = colors.HexColor(f"#{ZEBRA_HEX}")
    c_panel = colors.HexColor(f"#{PANEL_HEX}")
    c_light_fg = colors.HexColor(f"#{m['light_fg']}")
    c_light_bg = colors.HexColor(f"#{m['light_bg']}")

    st_eyebrow = ParagraphStyle("Eyebrow", fontName=bold, fontSize=8.5, leading=11, textColor=colors.white)
    st_date = ParagraphStyle("Date", fontName=reg, fontSize=8.5, leading=11, textColor=colors.HexColor("#FFD8DC"), alignment=TA_RIGHT)
    st_title = ParagraphStyle("Title", fontName=bold, fontSize=16, leading=20, textColor=c_ink)
    st_sub = ParagraphStyle("Sub", fontName=reg, fontSize=8.5, leading=12, textColor=c_muted)
    st_kpi_lbl = ParagraphStyle("KpiLbl", fontName=bold, fontSize=7.5, leading=10, textColor=c_muted)
    st_kpi_val = ParagraphStyle("KpiVal", fontName=bold, fontSize=12.5, leading=16, textColor=c_ink)
    st_kpi_accent = ParagraphStyle("KpiAcc", fontName=bold, fontSize=12.5, leading=16, textColor=c_light_fg)
    st_call_head = ParagraphStyle("CallH", fontName=bold, fontSize=9.5, leading=13, textColor=c_ink)
    st_call_sub = ParagraphStyle("CallS", fontName=reg, fontSize=8.5, leading=12, textColor=c_muted)
    st_sec = ParagraphStyle("Sec", fontName=bold, fontSize=10.5, leading=14, textColor=c_ink)
    st_th = ParagraphStyle("TH", fontName=bold, fontSize=8, leading=10, textColor=colors.white)
    st_th_r = ParagraphStyle("THR", fontName=bold, fontSize=8, leading=10, textColor=colors.white, alignment=TA_RIGHT)
    st_td = ParagraphStyle("TD", fontName=reg, fontSize=8, leading=10.5, textColor=c_ink)
    st_td_r = ParagraphStyle("TDR", fontName=reg, fontSize=8, leading=10.5, textColor=c_ink, alignment=TA_RIGHT)
    st_td_c = ParagraphStyle("TDC", fontName=reg, fontSize=8, leading=10.5, textColor=c_muted, alignment=TA_CENTER)
    st_part_lbl = ParagraphStyle("PL", fontName=bold, fontSize=7.5, leading=10, textColor=c_muted, alignment=TA_CENTER)
    st_part_val = ParagraphStyle("PV", fontName=bold, fontSize=9.5, leading=12, textColor=c_ink, alignment=TA_CENTER)
    st_notice = ParagraphStyle("Notice", fontName=reg, fontSize=7.5, leading=10, textColor=c_muted)

    flow = []

    # 1. Branded Crimson Top Banner
    banner = Table(
        [[Paragraph(_pdf_safe(L["brand"].upper(), has_uni), st_eyebrow),
          Paragraph(_pdf_safe(f"{L['generated']}: {m['generated_at']}", has_uni), st_date)]],
        colWidths=[usable_w * 0.62, usable_w * 0.38],
    )
    banner.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), c_brand),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    flow.append(banner)
    flow.append(Spacer(1, 10))

    # 2. Title + metadata subtitle
    flow.append(Paragraph(_pdf_safe(f"{L['title']} — {m['title']}", has_uni), st_title))
    flow.append(Spacer(1, 2))
    meta_line = f"{L['price_book']}: {m['price_book']}   •   {L['index_factor']}: × {m['index_factor']}   •   {L['line_count']}: {len(m['lines'])}"
    if m["waiting"]:
        meta_line += f" ({m['waiting']} {L['waiting'].lower()})"
    flow.append(Paragraph(_pdf_safe(meta_line, has_uni), st_sub))
    flow.append(Spacer(1, 10))

    # 3. 4-Card Executive KPI Strip
    kpi_w = usable_w / 4.0
    kpi_tbl = Table(
        [
            [
                Paragraph(_pdf_safe(L["contractor_total"].upper(), has_uni), st_kpi_lbl),
                Paragraph(_pdf_safe(L["reference_total"].upper(), has_uni), st_kpi_lbl),
                Paragraph(_pdf_safe(L["difference"].upper(), has_uni), st_kpi_lbl),
                Paragraph(_pdf_safe(L["risk_code"].upper(), has_uni), st_kpi_lbl),
            ],
            [
                Paragraph(_pdf_safe(f"{_fmt_money(m['contractor_total'])} AZN", has_uni), st_kpi_val),
                Paragraph(_pdf_safe(f"{_fmt_money(m['reference_total'])} AZN", has_uni), st_kpi_val),
                Paragraph(_pdf_safe(_fmt_pct(m["deviation_pct"]), has_uni), st_kpi_accent),
                Paragraph(_pdf_safe(f"{m['code_lbl']} · {m['light_note']}", has_uni), st_kpi_accent),
            ],
        ],
        colWidths=[kpi_w, kpi_w, kpi_w, kpi_w],
    )
    kpi_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (2, 1), c_panel),
        ("BACKGROUND", (3, 0), (3, 1), c_light_bg),
        ("BOX", (0, 0), (0, 1), 0.6, c_line),
        ("BOX", (1, 0), (1, 1), 0.6, c_line),
        ("BOX", (2, 0), (2, 1), 0.6, c_line),
        ("BOX", (3, 0), (3, 1), 0.8, c_light_fg),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
        ("TOPPADDING", (0, 1), (-1, 1), 2),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
    ]))
    flow.append(kpi_tbl)
    flow.append(Spacer(1, 8))

    # 4. Executive Finding & Decision Callout
    callout = Table(
        [
            [Paragraph(f"<b>{_pdf_safe(L['finding'], has_uni)}:</b> {_pdf_safe(m['sentence'], has_uni)}", st_call_head)],
            [Paragraph(f"<b>{_pdf_safe(L['decision'], has_uni)}:</b> {_pdf_safe(m['decision_text'], has_uni)}", st_call_sub)],
        ],
        colWidths=[usable_w],
    )
    callout.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), c_light_bg),
        ("LINEBEFORE", (0, 0), (0, -1), 3.5, c_light_fg),
        ("BOX", (0, 0), (-1, -1), 0.5, c_line),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
        ("TOPPADDING", (0, 1), (-1, 1), 2),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
    ]))
    flow.append(callout)
    flow.append(Spacer(1, 8))

    # 5. Cost Breakdown Bar
    parts = m["parts"]
    part_items = [
        (L["wage"], _fmt_money(parts.get("wage") or 0)),
        (L["machine"], _fmt_money(parts.get("machine") or 0)),
        (L["material"], _fmt_money(parts.get("material") or 0)),
        (L["overhead"], _fmt_money(parts.get("overhead") or 0)),
        (L["profit"], _fmt_money(parts.get("profit") or 0)),
    ]
    pw = usable_w / 5.0
    part_tbl = Table(
        [
            [Paragraph(_pdf_safe(lbl.upper(), has_uni), st_part_lbl) for lbl, _ in part_items],
            [Paragraph(_pdf_safe(f"{val} AZN", has_uni), st_part_val) for _, val in part_items],
        ],
        colWidths=[pw] * 5,
    )
    part_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), c_panel),
        ("BACKGROUND", (0, 1), (-1, 1), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, c_line),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    flow.append(part_tbl)
    flow.append(Spacer(1, 12))

    # 6. Line-by-Line Audit Table
    flow.append(Paragraph(_pdf_safe(f"{L['lines_section']} ({len(m['lines'])})", has_uni), st_sec))
    flow.append(Spacer(1, 5))

    cols = L["cols"]
    col_widths = [24, 68, 286, 40, 48, 76, 76, 58, 105.8]  # sum ~= 781.8 pt
    header_row = [
        Paragraph(_pdf_safe(lbl, has_uni), st_th_r if i in (4, 5, 6, 7) else st_th)
        for i, lbl in enumerate(cols)
    ]
    rows_data = [header_row]
    extra_styles = []

    for idx, ln in enumerate(m["lines"], start=1):
        name = ln.get("name_az") if lcode == "az" else ln.get("name_en")
        flag = ln.get("flag") or "close"
        fg_hex, bg_hex = STATUS_PALETTE.get(flag, (INK_HEX, ZEBRA_HEX))
        st_badge = ParagraphStyle(
            f"SB{flag}",
            fontName=bold,
            fontSize=7.5,
            leading=10,
            textColor=colors.HexColor(f"#{fg_hex}"),
            alignment=TA_CENTER,
        )
        st_dev = ParagraphStyle(
            f"SD{flag}",
            fontName=bold if flag in ("under", "gap", "arithmetic", "over") else reg,
            fontSize=8,
            leading=10.5,
            textColor=colors.HexColor(f"#{fg_hex}") if flag in ("under", "gap", "arithmetic", "over") else c_ink,
            alignment=TA_RIGHT,
        )
        rows_data.append([
            Paragraph(str(idx), st_td_c),
            Paragraph(_pdf_safe(ln.get("code") or "", has_uni), st_td),
            Paragraph(_pdf_safe(name or "", has_uni), st_td),
            Paragraph(_pdf_safe(ln.get("unit") or "", has_uni), st_td_c),
            Paragraph(_pdf_safe(str(ln.get("qty") or ""), has_uni), st_td_r),
            Paragraph(_pdf_safe(_fmt_money(ln.get("contractor_rate")), has_uni), st_td_r),
            Paragraph(_pdf_safe(_fmt_money(ln.get("reference_rate")), has_uni), st_td_r),
            Paragraph(_pdf_safe(_fmt_pct(ln.get("deviation_pct")), has_uni), st_dev),
            Paragraph(_pdf_safe(L["flags"].get(flag, flag), has_uni), st_badge),
        ])
        extra_styles.append(("BACKGROUND", (8, idx), (8, idx), colors.HexColor(f"#{bg_hex}")))

    table = Table(rows_data, colWidths=col_widths, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), c_brand),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, c_zebra]),
        ("LINEBELOW", (0, 0), (-1, 0), 1.0, colors.HexColor(f"#{BRAND_DARK_HEX}")),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, c_line),
        ("BOX", (0, 0), (-1, -1), 0.6, c_line),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 7),
        ("TOPPADDING", (0, 1), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        *extra_styles,
    ]))
    flow.append(table)

    if m["notice"]:
        flow.append(Spacer(1, 10))
        flow.append(Paragraph(_pdf_safe(m["notice"], has_uni), st_notice))

    footer_txt = _pdf_safe(L["footer"], has_uni)

    def _draw_footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setStrokeColor(c_line)
        canvas.setLineWidth(0.5)
        canvas.line(margin_x, 26, page_w - margin_x, 26)
        canvas.setFont(reg, 7.5)
        canvas.setFillColor(c_muted)
        canvas.drawString(margin_x, 15, footer_txt)
        canvas.drawRightString(page_w - margin_x, 15, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(flow, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return out.getvalue()


FORMATS = {
    "csv": ("text/csv; charset=utf-8", "csv"),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
    "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
    "pdf": ("application/pdf", "pdf"),
}

TEMPLATE_BUILDERS = {"csv": template_csv, "xlsx": template_xlsx, "docx": template_docx, "pdf": template_pdf}
REPORT_BUILDERS = {"csv": report_csv, "xlsx": report_xlsx, "docx": report_docx, "pdf": report_pdf}

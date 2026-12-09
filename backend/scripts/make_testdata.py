from pathlib import Path
import csv

from openpyxl import Workbook
from docx import Document
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4

out = Path(__file__).resolve().parents[1] / "testdata"
out.mkdir(exist_ok=True)

rows = [
    ["Code", "Work", "Unit", "Qty", "Rate", "Amount"],
    ["01-01-001-01", "Excavation by excavator", "m³", 400, 8.5, 3400],
    ["06-01-001-01", "Blinding concrete", "m³", 60, 126, 7560],
    ["11-01-001-01", "Plastering", "m²", 300, 22, 6600],
    ["12-01-003-01", "Roof membrane", "m²", 180, 24, 4320],
    ["08-01-002-01", "Brick masonry", "m³", 90, 95, 8550],
]

with open(out / "eu-estimate.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f, delimiter=";")
    for r in rows:
        w.writerow(r)

az = [
    ["Kod", "İşin adı", "Vahid", "Miqdar", "Qiymət", "Məbləğ"],
    ["01-01-021-01", "Xəndək qazılması", "m³", 120, 12.5, 1500],
    ["06-01-015-01", "Bünövrə betonu", "m³", 40, 140, 5600],
    ["11-01-018-01", "Daxili boya", "m²", 500, 8.2, 4100],
]
with open(out / "az-estimate.csv", "w", newline="", encoding="utf-8-sig") as f:
    w = csv.writer(f)
    for r in az:
        w.writerow(r)

wb = Workbook()
ws = wb.active
ws.title = "BOQ"
for r in rows:
    ws.append(r)
ws2 = wb.create_sheet("Summary")
ws2.append(["Total", 3400 + 7560 + 6600 + 4320 + 8550])
wb.save(out / "harbour-boq.xlsx")

# Second workbook with more lines
wb2 = Workbook()
ws = wb2.active
ws.title = "Works"
ws.append(["Description", "Uom", "Quantity", "Unit Price", "Total"])
extra = [
    ("Compaction of fill", "m³", 200, 7.5, 1500),
    ("Foundation concrete", "m³", 55, 155, 8525),
    ("Formwork installation", "m²", 900, 16, 14400),
    ("Interior paint", "m²", 700, 6.5, 4550),
    ("Ceramic floor tile", "m²", 320, 28, 8960),
    ("Power cable", "m", 1500, 4.2, 6300),
    ("Door installation", "əd", 24, 110, 2640),
]
for row in extra:
    ws.append(list(row))
wb2.save(out / "fitout-package.xlsx")

doc = Document()
doc.add_heading("Contractor estimate", 0)
t = doc.add_table(rows=1, cols=6)
for i, h in enumerate(rows[0]):
    t.rows[0].cells[i].text = str(h)
for r in rows[1:]:
    cells = t.add_row().cells
    for i, v in enumerate(r):
        cells[i].text = str(v)
doc.save(out / "contractor-estimate.docx")

pdf = canvas.Canvas(str(out / "scanlike-estimate.pdf"), pagesize=A4)
y = 800
pdf.setFont("Helvetica-Bold", 12)
pdf.drawString(40, y, "Estimate lines")
y -= 24
pdf.setFont("Helvetica", 9)
pdf.drawString(40, y, "Work | Unit | Qty | Rate | Amount")
y -= 16
for r in rows[1:]:
    pdf.drawString(40, y, f"{r[1]} | {r[2]} | {r[3]} | {r[4]} | {r[5]}")
    y -= 14
pdf.save()

(out / "messy.txt").write_text(
    "Excavation by excavator m3 250 9.10 2275\n"
    "Blinding concrete m3 40 130 5200\n"
    "Formwork installation m2 800 18 14400\n",
    encoding="utf-8",
)

print("wrote", [p.name for p in sorted(out.iterdir())])

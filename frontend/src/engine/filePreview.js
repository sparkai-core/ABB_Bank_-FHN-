/**
 * Local file preview builder & multi-signal line-to-source matcher.
 * Handles .xlsx, .xlsm, .xls (HTML fallback), .csv, .txt, .docx, and .pdf
 * plus edge cases: duplicate descriptions, edited lines, manually added lines,
 * multi-sheet workbooks, scanned PDFs, and missing source blobs.
 */

import { inspectFile, buildLocalDocPreview } from "./extract.js";

const FOLD = { ə: "e", ö: "o", ü: "u", ğ: "g", ş: "s", ç: "c", ı: "i", ё: "е" };

export const normText = (value) => String(value ?? "")
  .replace(/İ/g, "i")
  .replace(/I/g, "i")
  .toLowerCase()
  .replace(/[əöüğşçıё]/g, (c) => FOLD[c] || c)
  .replace(/[^0-9a-zа-я]+/g, " ")
  .trim();

const tokensOf = (value) => {
  const clean = normText(value);
  if (!clean) return [];
  return clean.split(/\s+/).filter((w) => w.length > 1);
};

const extractNumbers = (value) => {
  const raw = String(value ?? "");
  const hits = raw.match(/\d+(?:[.,\s]\d+)*/g) || [];
  const out = [];
  for (const h of hits) {
    let s = h.replace(/\s+/g, "");
    const c = s.lastIndexOf(",");
    const d = s.lastIndexOf(".");
    if (c >= 0 && d >= 0) s = c > d ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (c >= 0) s = s.replace(",", ".");
    const n = Number(s);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
};

const closeNum = (a, b) => {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a === 0 && b === 0) return true;
  const tol = Math.max(0.02, Math.abs(b) * 0.005);
  return Math.abs(a - b) <= tol;
};

/**
 * Score how well a source row/text matches an estimate review line.
 * Uses original values if the analyst edited qty/rate so highlighting never drifts.
 */
const scoreMatch = (line, candidateText, candidateCells = null) => {
  const targetName = line.source_name || line.name_en || line.name_az || "";
  const targetNorm = normText(targetName);
  const candNorm = normText(candidateText);
  if (!targetNorm || !candNorm) return 0;

  let score = 0;

  // Exact or substring description match
  if (candNorm === targetNorm) {
    score += 120;
  } else if (candNorm.includes(targetNorm)) {
    score += 95;
  } else if (targetNorm.length >= 6 && targetNorm.includes(candNorm) && candNorm.length >= 6) {
    score += 65;
  } else {
    const tTokens = tokensOf(targetName);
    const cSet = new Set(tokensOf(candidateText));
    if (tTokens.length && cSet.size) {
      const shared = tTokens.filter((w) => cSet.has(w)).length;
      const recall = shared / tTokens.length;
      const precision = shared / cSet.size;
      if (recall >= 0.4) {
        score += Math.round(recall * 60 + precision * 20);
      } else if (shared >= 2) {
        score += Math.round(recall * 40);
      }
    }
  }

  // Exact norm code match (only if the code actually appeared in the file or cell)
  if (line.code && candNorm.includes(normText(line.code))) {
    score += 28;
  }

  if (score < 20) return score;

  // Numeric corroboration (qty, contractor_rate, contractor_amount) using pre-edit originals when present
  const origQty = Number(line.original?.qty ?? line.qty);
  const origRate = line.original?.contractor_rate != null
    ? Number(line.original.contractor_rate)
    : (line.contractor_rate != null ? Number(line.contractor_rate) : null);
  const origAmt = line.original?.contractor_amount != null
    ? Number(line.original.contractor_amount)
    : (line.contractor_amount != null ? Number(line.contractor_amount) : null);

  const nums = candidateCells
    ? candidateCells.flatMap((c) => extractNumbers(c))
    : extractNumbers(candidateText);

  if (nums.length) {
    if (Number.isFinite(origQty) && origQty > 0 && nums.some((n) => closeNum(n, origQty))) score += 16;
    if (origRate != null && Number.isFinite(origRate) && nums.some((n) => closeNum(n, origRate))) score += 22;
    if (origAmt != null && Number.isFinite(origAmt) && nums.some((n) => closeNum(n, origAmt))) score += 14;
  }

  return score;
};

const occurrenceRankOf = (line, allLines) => {
  const key = normText(line.source_name || line.name_en || line.name_az || "");
  if (!key) return 0;
  let rank = 0;
  for (const item of allLines || []) {
    if (item.id === line.id) break;
    if (normText(item.source_name || item.name_en || item.name_az || "") === key) {
      rank += 1;
    }
  }
  return rank;
};

const pickBestCandidate = (candidates, rank) => {
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.order - b.order);
  const top = candidates[0].score;
  if (top < 32) return null;
  // Tie-break near-identical matches (duplicate descriptions) using occurrence rank
  const tied = candidates
    .filter((c) => c.score >= top - 6)
    .sort((a, b) => a.order - b.order);
  return tied[Math.min(rank, tied.length - 1)] || candidates[0];
};

/**
 * Locate where `line` appears in a structured preview (spreadsheet, docx, text) or PDF text index.
 * Returns null if not found, or:
 *  - { status: "added" }
 *  - { status: "found", mode: "spreadsheet", sheetIndex, sheetName, rowIdx, rowNumber, exact }
 *  - { status: "found", mode: "text", lineNumber, exact }
 *  - { status: "found", mode: "docx", blockIndex, rowIndex?, label, exact }
 *  - { status: "found", mode: "pdf", page, lineIndex, bbox, text, exact }
 */
export const findLineMatch = (line, allLines, preview, pdfPages = null) => {
  if (!line) return null;
  if (line.added_by) return { status: "added" };

  const rank = occurrenceRankOf(line, allLines);
  const loc = line.source_loc || null;

  // --- PDF visual text layer matching ---
  if (pdfPages && Array.isArray(pdfPages) && pdfPages.length) {
    const candidates = [];
    let order = 0;
    for (const pg of pdfPages) {
      for (let li = 0; li < (pg.lines || []).length; li += 1) {
        const entry = pg.lines[li];
        let s = scoreMatch(line, entry.text);
        if (loc?.page && Number(loc.page) === pg.page && s >= 25) {
          s += 24;
        }
        if (s >= 28) {
          candidates.push({
            score: s,
            order,
            page: pg.page,
            lineIndex: li,
            bbox: entry.bbox,
            text: entry.text,
            exact: Boolean(loc?.page && Number(loc.page) === pg.page && s >= 90),
          });
        }
        order += 1;
      }
    }
    const best = pickBestCandidate(candidates, rank);
    if (best) {
      return {
        status: "found",
        mode: "pdf",
        page: best.page,
        lineIndex: best.lineIndex,
        bbox: best.bbox,
        text: best.text,
        exact: best.exact,
      };
    }
    return { status: "not_found", mode: "pdf", fallbackPage: loc?.page || null };
  }

  if (!preview) return null;

  // --- Plain Text mode ---
  if (preview.mode === "text" && Array.isArray(preview.lines)) {
    if (loc?.row != null) {
      const hit = preview.lines.find((l) => Number(l.number) === Number(loc.row));
      if (hit && (scoreMatch(line, hit.text) >= 20 || !normText(line.name_en || line.name_az))) {
        return { status: "found", mode: "text", lineNumber: hit.number, exact: true };
      }
    }
    const candidates = [];
    preview.lines.forEach((entry, order) => {
      const s = scoreMatch(line, entry.text);
      if (s >= 28) candidates.push({ score: s, order, lineNumber: entry.number });
    });
    const best = pickBestCandidate(candidates, rank);
    if (best) return { status: "found", mode: "text", lineNumber: best.lineNumber, exact: false };
    return { status: "not_found", mode: "text" };
  }

  // --- Word (.docx) mode ---
  if (preview.mode === "docx" && Array.isArray(preview.blocks)) {
    // Priority 1: exact table + row_index or paragraph index
    if (loc?.table != null && loc?.row != null) {
      const bIdx = preview.blocks.findIndex((b) => b.type === "table" && Number(b.table_index) === Number(loc.table));
      if (bIdx >= 0) {
        const blk = preview.blocks[bIdx];
        const rIdx = (blk.rows || []).findIndex((r) => Number(r.row_index) === Number(loc.row));
        if (rIdx >= 0) {
          const rowText = (blk.rows[rIdx].cells || []).join(" ");
          if (scoreMatch(line, rowText, blk.rows[rIdx].cells) >= 18) {
            return {
              status: "found",
              mode: "docx",
              blockIndex: bIdx,
              rowIdx: rIdx,
              rowNumber: blk.rows[rIdx].row_index,
              label: `Table ${blk.table_index} · Row ${blk.rows[rIdx].row_index}`,
              exact: true,
            };
          }
        }
      }
    }
    const candidates = [];
    let order = 0;
    preview.blocks.forEach((blk, bIdx) => {
      if (blk.type === "paragraph") {
        const s = scoreMatch(line, blk.text);
        if (s >= 28) {
          candidates.push({
            score: s,
            order,
            blockIndex: bIdx,
            rowIdx: null,
            rowNumber: blk.index,
            label: `Paragraph ${blk.index}`,
          });
        }
        order += 1;
      } else if (blk.type === "table") {
        (blk.rows || []).forEach((r, rIdx) => {
          const rowText = (r.cells || []).join(" ");
          const s = scoreMatch(line, rowText, r.cells);
          if (s >= 28) {
            candidates.push({
              score: s,
              order,
              blockIndex: bIdx,
              rowIdx: rIdx,
              rowNumber: r.row_index,
              label: `Table ${blk.table_index} · Row ${r.row_index}`,
            });
          }
          order += 1;
        });
      }
    });
    const best = pickBestCandidate(candidates, rank);
    if (best) {
      return {
        status: "found",
        mode: "docx",
        blockIndex: best.blockIndex,
        rowIdx: best.rowIdx,
        rowNumber: best.rowNumber,
        label: best.label,
        exact: false,
      };
    }
    return { status: "not_found", mode: "docx" };
  }

  // --- Spreadsheet / CSV / PDF-table fallback mode ---
  const sheets = preview.sheets || [];
  if (!sheets.length) return { status: "not_found", mode: "spreadsheet" };

  // Priority 1: Exact sheet + row number from source_loc
  if (loc?.row != null) {
    const targetSheetIdx = loc.sheet
      ? sheets.findIndex((s) => s.name === loc.sheet)
      : 0;
    const trySheets = targetSheetIdx >= 0 ? [targetSheetIdx] : sheets.map((_, i) => i);
    for (const sIdx of trySheets) {
      const sheet = sheets[sIdx];
      const nums = sheet.row_numbers || [];
      const rIdx = nums.length
        ? nums.findIndex((n) => Number(n) === Number(loc.row))
        : Number(loc.row) - 1;
      if (rIdx >= 0 && rIdx < (sheet.rows || []).length) {
        const cells = sheet.rows[rIdx];
        const joined = cells.join(" ");
        if (scoreMatch(line, joined, cells) >= 18 || !normText(line.name_en || line.name_az)) {
          return {
            status: "found",
            mode: "spreadsheet",
            sheetIndex: sIdx,
            sheetName: sheet.name,
            rowIdx: rIdx,
            rowNumber: nums[rIdx] ?? (rIdx + 1),
            exact: true,
          };
        }
      }
    }
  }

  // Priority 2: Multi-signal search across all sheets
  const candidates = [];
  let order = 0;
  sheets.forEach((sheet, sIdx) => {
    const nums = sheet.row_numbers || [];
    (sheet.rows || []).forEach((cells, rIdx) => {
      const joined = cells.join(" ");
      let s = scoreMatch(line, joined, cells);
      if (loc?.sheet && sheet.name === loc.sheet && s >= 25) s += 15;
      if (s >= 28) {
        candidates.push({
          score: s,
          order,
          sheetIndex: sIdx,
          sheetName: sheet.name,
          rowIdx: rIdx,
          rowNumber: nums[rIdx] ?? (rIdx + 1),
        });
      }
      order += 1;
    });
  });

  const best = pickBestCandidate(candidates, rank);
  if (best) {
    return {
      status: "found",
      mode: "spreadsheet",
      sheetIndex: best.sheetIndex,
      sheetName: best.sheetName,
      rowIdx: best.rowIdx,
      rowNumber: best.rowNumber,
      exact: false,
    };
  }

  return { status: "not_found", mode: "spreadsheet" };
};

/**
 * Reverse lookup for bidirectional click: given a clicked row in the Original File,
 * find the matching review line in `allLines`.
 */
export const findReviewLineForRow = ({ sheetName, rowNumber, tableIndex, text, cells }, allLines) => {
  if (!Array.isArray(allLines) || !allLines.length) return null;
  // Exact source_loc match first
  if (rowNumber != null) {
    const exact = allLines.find((line) => {
      const loc = line.source_loc;
      if (!loc || Number(loc.row) !== Number(rowNumber)) return false;
      if (tableIndex != null && loc.table != null) return Number(loc.table) === Number(tableIndex);
      if (sheetName && loc.sheet) return loc.sheet === sheetName;
      return true;
    });
    if (exact) return exact;
  }
  const joined = text || (cells || []).join(" ");
  if (!joined.trim()) return null;
  let best = null;
  let bestScore = 34;
  for (const line of allLines) {
    if (line.added_by) continue;
    const s = scoreMatch(line, joined, cells || null);
    if (s > bestScore) {
      bestScore = s;
      best = line;
    }
  }
  return best;
};

/**
 * Local browser-side preview builder (used in IndexedDB/offline mode).
 */
export const buildLocalPreview = async (filename, bytes) => {
  if (buildLocalDocPreview) {
    return buildLocalDocPreview(filename, bytes);
  }
  const info = await inspectFile(filename, bytes);
  return {
    filename,
    kind: info.kind,
    mode: info.kind === "pdf" ? "pdf" : "spreadsheet",
    sheets: (info.sheets || []).map((s) => ({
      name: s.name,
      rows: s.table || [],
      row_numbers: (s.table || []).map((_, i) => i + 1),
      header_at: s.headerAt ?? -1,
      total_rows: (s.table || []).length,
      truncated: false,
    })),
  };
};

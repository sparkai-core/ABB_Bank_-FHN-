import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  FileSpreadsheet,
  FileText,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Table2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { attachOriginalFile, getOriginalFile, getOriginalPreview } from "./engine/activeStore.js";
import { buildLocalPreview, findLineMatch, findReviewLineForRow } from "./engine/filePreview.js";
import { saveBlob } from "./api/client.js";

const colLetter = (index) => {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

const MAX_PDF_INDEX_PAGES = 100;
const INITIAL_SHEET_ROWS = 400;

/**
 * Extracts grouped visual lines + PDF-space bounding boxes for text highlighting.
 */
const extractPageLines = async (page, pageNo) => {
  const content = await page.getTextContent();
  const items = (content.items || [])
    .filter((item) => item.str && item.str.trim())
    .map((item) => {
      const tx = item.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.hypot(tx[2], tx[3]) || Math.abs(tx[0]) || 10;
      return {
        str: item.str,
        x: tx[4],
        y: tx[5],
        w: Math.max(item.width || 0, fontSize * 0.4),
        h: Math.max(item.height || 0, fontSize),
        size: fontSize,
      };
    });
  if (!items.length) return { page: pageNo, lines: [], itemCount: 0 };

  // Sort top-to-bottom (PDF Y grows upwards), left-to-right
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const grouped = [];
  for (const item of items) {
    const tol = Math.max(2.5, item.size * 0.45);
    const hit = grouped.find((g) => Math.abs(g.y - item.y) <= tol);
    if (hit) hit.items.push(item);
    else grouped.push({ y: item.y, items: [item] });
  }

  const lines = grouped.map((g) => {
    g.items.sort((a, b) => a.x - b.x);
    let text = "";
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let prevEnd = null;
    for (const it of g.items) {
      if (prevEnd != null && it.x - prevEnd > it.size * 0.18 && !text.endsWith(" ")) {
        text += " ";
      }
      text += it.str;
      prevEnd = it.x + it.w;
      minX = Math.min(minX, it.x);
      minY = Math.min(minY, it.y - it.h * 0.2);
      maxX = Math.max(maxX, it.x + it.w);
      maxY = Math.max(maxY, it.y + it.h * 1.05);
    }
    return {
      text: text.trim(),
      bbox: [minX, minY, maxX, maxY], // [x1, y1, x2, y2] in PDF user space
    };
  }).filter((l) => l.text);

  return { page: pageNo, lines, itemCount: items.length };
};

export const OriginalFileViewer = ({
  review,
  selectedLine,
  selectSeq = 0,
  onSelectLine,
  onClose,
  expanded = false,
  onToggleExpand,
  text,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [noFile, setNoFile] = useState(false);
  const [preview, setPreview] = useState(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [sheetRowLimit, setSheetRowLimit] = useState(INITIAL_SHEET_ROWS);
  const [docSearch, setDocSearch] = useState("");
  const [jumpSeq, setJumpSeq] = useState(0);
  const [flashing, setFlashing] = useState(false);

  // PDF visual canvas state
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfNumPages, setPdfNumPages] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfZoom, setPdfZoom] = useState(1);
  const [pdfPagesIndex, setPdfPagesIndex] = useState([]);
  const [pdfScanned, setPdfScanned] = useState(false);
  const [pdfViewMode, setPdfViewMode] = useState("visual"); // "visual" | "table"
  const [pdfViewport, setPdfViewport] = useState(null);
  const [pdfRenderErr, setPdfRenderErr] = useState("");
  const [downloading, setDownloading] = useState(false);

  const bodyRef = useRef(null);
  const canvasRef = useRef(null);
  const pdfWrapRef = useRef(null);
  const highlightRef = useRef(null);
  const pdfDocRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(520);

  const filename = review?.title_en || review?.title_az || "estimate";
  const ext = (review?.kind || (filename.includes(".") ? filename.split(".").pop() : "") || "").toLowerCase();
  const isPdf = preview?.mode === "pdf" || ext === "pdf";

  const loadDocument = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    setNoFile(false);
    setPreview(null);
    setPdfPagesIndex([]);
    setPdfScanned(false);
    setPdfRenderErr("");
    setPdfViewMode("visual");
    setActiveSheet(0);
    setSheetRowLimit(INITIAL_SHEET_ROWS);
    setDocSearch("");

    if (pdfDocRef.current) {
      try { pdfDocRef.current.destroy(); } catch { /* ignore */ }
      pdfDocRef.current = null;
      setPdfDoc(null);
      setPdfNumPages(0);
    }

    if (!review?.id) {
      setNoFile(true);
      setLoading(false);
      return;
    }
    if (review.source === "sample" && !review.has_file && !review.can_remap) {
      setNoFile(true);
      setLoading(false);
      return;
    }

    try {
      let loadedPreview = null;
      try {
        loadedPreview = await getOriginalPreview(review.id);
      } catch (err) {
        if (err?.status === 404 && /original|storage|stored/i.test(err.message || "")) {
          if (!signal.aborted) {
            setNoFile(true);
            setLoading(false);
          }
          return;
        }
        // Fallback: if /file/preview is unavailable (e.g. older backend), fetch raw bytes and build preview locally
        try {
          const rawFallback = await getOriginalFile(review.id);
          if (rawFallback?.bytes?.length) {
            loadedPreview = await buildLocalPreview(rawFallback.filename || filename, rawFallback.bytes);
          } else {
            throw err;
          }
        } catch {
          if (err?.status === 404) {
            if (!signal.aborted) {
              setNoFile(true);
              setLoading(false);
            }
            return;
          }
          throw err;
        }
      }

      if (signal.aborted) return;
      if (!loadedPreview) {
        setNoFile(true);
        setLoading(false);
        return;
      }
      setPreview(loadedPreview);

      // Default to the sheet that matches review.reading.used_sheet when available
      const usedSheet = review.reading?.used_sheet;
      if (usedSheet && Array.isArray(loadedPreview.sheets)) {
        const idx = loadedPreview.sheets.findIndex((s) => s.name === usedSheet);
        if (idx >= 0) setActiveSheet(idx);
      }

      // If PDF, fetch raw bytes and initialize pdf.js visual canvas + text-box index
      if (loadedPreview.mode === "pdf" || ext === "pdf") {
        try {
          const raw = await getOriginalFile(review.id);
          if (signal.aborted) return;
          if (raw?.bytes?.length) {
            const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
            const workerMod = await import("pdfjs-dist/legacy/build/pdf.worker.mjs?url");
            pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
            const doc = await pdfjs.getDocument({ data: raw.bytes.slice(), isEvalSupported: false }).promise;
            if (signal.aborted) {
              doc.destroy();
              return;
            }
            pdfDocRef.current = doc;
            setPdfDoc(doc);
            setPdfNumPages(doc.numPages);
            setPdfPage(1);

            const maxPages = Math.min(doc.numPages, MAX_PDF_INDEX_PAGES);
            const indexed = [];
            let totalItems = 0;
            for (let p = 1; p <= maxPages; p += 1) {
              if (signal.aborted) return;
              const page = await doc.getPage(p);
              const res = await extractPageLines(page, p);
              totalItems += res.itemCount;
              indexed.push(res);
            }
            if (signal.aborted) return;
            setPdfPagesIndex(indexed);
            setPdfScanned(totalItems === 0 || Boolean(loadedPreview.is_scanned));
          } else if (loadedPreview.sheets?.length) {
            setPdfViewMode("table");
          } else {
            setPdfRenderErr(text.docPdfFallback);
          }
        } catch (pdfErr) {
          if (signal.aborted) return;
          if (loadedPreview.sheets?.length) {
            setPdfViewMode("table");
          } else {
            setPdfRenderErr(pdfErr instanceof Error ? pdfErr.message : text.docPdfFallback);
          }
        }
      }
      if (!signal.aborted) setLoading(false);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : text.docLoadError);
      setLoading(false);
    }
  }, [review?.id, review?.source, review?.has_file, review?.can_remap, review?.reading?.used_sheet, ext, text.docLoadError, text.docPdfFallback]);

  useEffect(() => {
    const controller = new AbortController();
    loadDocument(controller.signal);
    return () => {
      controller.abort();
      if (pdfDocRef.current) {
        try { pdfDocRef.current.destroy(); } catch { /* ignore */ }
        pdfDocRef.current = null;
      }
    };
  }, [loadDocument]);

  // Observe PDF container width for sharp fit-to-width rendering
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 120) setContainerWidth(Math.floor(w - 28));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, isPdf, pdfViewMode]);

  // Compute match for currently selected review line
  const match = useMemo(() => {
    if (!selectedLine) return null;
    const lines = review?.lines || [];
    const tableMatch = findLineMatch(selectedLine, lines, preview, null);
    if (isPdf && pdfPagesIndex.length) {
      const visual = findLineMatch(selectedLine, lines, preview, pdfPagesIndex);
      if (visual?.status === "found" && visual.bbox?.length === 4) return visual;
    }
    return tableMatch;
  }, [selectedLine, review?.lines, preview, isPdf, pdfPagesIndex]);

  // Auto-switch sheet or PDF page and expand row window when selected line changes
  useEffect(() => {
    if (!isPdf || !match || match.status !== "found") return;
    if (match.mode === "spreadsheet" && pdfViewMode !== "table") setPdfViewMode("table");
    if (match.mode === "pdf" && pdfViewMode !== "visual") setPdfViewMode("visual");
  }, [isPdf, match, pdfViewMode]);

  useEffect(() => {
    if (!match) return;
    if (match.status === "found" && match.mode === "spreadsheet") {
      if (match.sheetIndex !== activeSheet) setActiveSheet(match.sheetIndex);
      if (match.rowIdx >= sheetRowLimit) setSheetRowLimit(match.rowIdx + 120);
    } else if (match.mode === "pdf") {
      const targetPage = match.status === "found" ? match.page : match.fallbackPage;
      if (targetPage && targetPage >= 1 && targetPage <= (pdfNumPages || 1) && targetPage !== pdfPage) {
        setPdfPage(targetPage);
      }
    }
  }, [match, activeSheet, sheetRowLimit, pdfNumPages, pdfPage]);

  // Render active PDF page to canvas
  useEffect(() => {
    if (!pdfDoc || !isPdf || pdfViewMode !== "visual") return undefined;
    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pdfPage);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.5, Math.min(2.2, containerWidth / baseViewport.width));
        const scale = fitScale * pdfZoom;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
        if (!cancelled) setPdfViewport(viewport);
      } catch (err) {
        if (!cancelled && err?.name !== "RenderingCancelledException") {
          setPdfRenderErr(err instanceof Error ? err.message : text.docPdfFallback);
        }
      }
    })();

    return () => {
      cancelled = true;
      try { renderTask?.cancel(); } catch { /* ignore */ }
    };
  }, [pdfDoc, pdfPage, pdfZoom, containerWidth, isPdf, pdfViewMode, text.docPdfFallback]);

  // Scroll the original-file pane itself, centering the highlighted row smoothly + flash pulse.
  const scrollToHighlight = useCallback(() => {
    const node = highlightRef.current;
    const scroller = bodyRef.current;
    if (!node || !scroller) return;
    const nodeRect = node.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    const top = nodeRect.top - box.top + scroller.scrollTop - (scroller.clientHeight * 0.42) + (nodeRect.height / 2);
    scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!match || match.status !== "found") return undefined;
    setFlashing(true);
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        scrollToHighlight();
      });
    });
    const backup = window.setTimeout(() => scrollToHighlight(), 130);
    const stopFlash = window.setTimeout(() => setFlashing(false), 720);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(backup);
      window.clearTimeout(stopFlash);
    };
  }, [match, activeSheet, pdfPage, pdfViewport, selectSeq, jumpSeq, sheetRowLimit, scrollToHighlight]);

  // Compute CSS rectangle for PDF highlight overlay
  const pdfHighlightStyle = useMemo(() => {
    if (!pdfViewport || !match || match.status !== "found" || match.mode !== "pdf") return null;
    if (match.page !== pdfPage || !match.bbox) return null;
    const rect = pdfViewport.convertToViewportRectangle(match.bbox);
    const left = Math.min(rect[0], rect[2]);
    const top = Math.min(rect[1], rect[3]);
    const width = Math.abs(rect[2] - rect[0]);
    const height = Math.abs(rect[3] - rect[1]);
    return {
      left: `${Math.max(0, left - 5)}px`,
      top: `${Math.max(0, top - 3)}px`,
      width: `${Math.max(24, width + 10)}px`,
      height: `${Math.max(16, height + 6)}px`,
    };
  }, [pdfViewport, match, pdfPage]);

  const handleDownloadOriginal = async () => {
    if (!review?.id || downloading) return;
    setDownloading(true);
    try {
      const file = await getOriginalFile(review.id);
      if (file?.blob) saveBlob(file.blob, file.filename || filename);
    } catch {
      // keep silent; button returns to idle
    } finally {
      setDownloading(false);
    }
  };

  // Build readable location pill
  const matchPill = useMemo(() => {
    if (!selectedLine) return null;
    if (!match) return null;
    if (match.status === "added") return { tone: "info", label: text.docAddedLine };
    if (match.status === "found") {
      if (match.mode === "spreadsheet") {
        const prefix = (preview?.sheets?.length || 0) > 1 ? `${match.sheetName} · ` : "";
        return { tone: "hit", label: `${prefix}${text.docRow} ${match.rowNumber}` };
      }
      if (match.mode === "pdf") {
        return { tone: "hit", label: `${text.docPage} ${match.page}` };
      }
      if (match.mode === "docx") {
        return { tone: "hit", label: match.label };
      }
      if (match.mode === "text") {
        return { tone: "hit", label: `${text.docLine} ${match.lineNumber}` };
      }
    }
    if (isPdf && pdfScanned) return { tone: "warn", label: text.docScannedShort };
    return { tone: "muted", label: text.docNotMatched };
  }, [selectedLine, match, preview?.sheets?.length, isPdf, pdfScanned, text]);

  const currentSheet = preview?.sheets?.[activeSheet] || null;
  const searchLower = docSearch.trim().toLowerCase();

  const maxCols = useMemo(() => {
    if (!currentSheet?.rows?.length) return 0;
    return currentSheet.rows.slice(0, 200).reduce((m, r) => Math.max(m, r.length), 0);
  }, [currentSheet]);

  const handleSourceRowClick = (payload) => {
    if (!onSelectLine) return;
    const hit = findReviewLineForRow(payload, review?.lines || []);
    if (hit) onSelectLine(hit, { fromViewer: true });
  };

  return (
    <aside className={`doc-pane${expanded ? " is-expanded" : ""}`} aria-label={text.docTitle}>
      <header className="doc-head">
        <div className="doc-head-main">
          <span className={`kind-badge kind-${ext === "xls" || ext === "xlsm" ? "xlsx" : (ext || "file")}`}>
            {(ext || "FILE").toUpperCase()}
          </span>
          <div className="doc-title-wrap">
            <strong title={filename}>{filename}</strong>
            <span className="doc-sub">{text.docTitle}</span>
          </div>
        </div>
        <div className="doc-head-actions">
          {!noFile ? (
            <button
              type="button"
              className="doc-icon-btn"
              onClick={handleDownloadOriginal}
              disabled={downloading}
              title={text.docDownload}
              aria-label={text.docDownload}
            >
              <Download size={14} />
            </button>
          ) : null}
          {onToggleExpand ? (
            <button
              type="button"
              className="doc-icon-btn"
              onClick={onToggleExpand}
              title={expanded ? text.docCollapse : text.docExpand}
              aria-label={expanded ? text.docCollapse : text.docExpand}
            >
              {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              className="doc-icon-btn"
              onClick={onClose}
              title={text.docHide}
              aria-label={text.docHide}
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
      </header>

      {!loading && !error && !noFile ? (
        <div className="doc-toolbar">
          <div className="doc-status-group">
            {matchPill ? (
              <span className={`doc-pill tone-${matchPill.tone}`}>
                {matchPill.label}
              </span>
            ) : (
              <span className="doc-pill tone-muted">{text.docClickPrompt}</span>
            )}
            {selectedLine?.original ? (
              <span className="doc-pill tone-warn">{text.docEditedBadge}</span>
            ) : null}
            {match?.status === "found" ? (
              <button
                type="button"
                className="doc-mini-btn"
                onClick={() => setJumpSeq((n) => n + 1)}
                title={text.docJump}
              >
                <Crosshair size={12} /> {text.docJump}
              </button>
            ) : null}
          </div>

          <div className="doc-controls">
            {isPdf && pdfDoc ? (
              <>
                {preview?.sheets?.length ? (
                  <button
                    type="button"
                    className={`doc-mini-btn${pdfViewMode === "table" ? " on" : ""}`}
                    onClick={() => setPdfViewMode((m) => (m === "visual" ? "table" : "visual"))}
                  >
                    {pdfViewMode === "visual" ? <Table2 size={12} /> : <FileText size={12} />}
                    {pdfViewMode === "visual" ? text.docTableView : text.docVisualView}
                  </button>
                ) : null}
                {pdfViewMode === "visual" ? (
                  <>
                    <div className="doc-pager">
                      <button
                        type="button"
                        className="doc-icon-btn"
                        disabled={pdfPage <= 1}
                        onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                        aria-label="Previous page"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <span>{pdfPage} / {pdfNumPages}</span>
                      <button
                        type="button"
                        className="doc-icon-btn"
                        disabled={pdfPage >= pdfNumPages}
                        onClick={() => setPdfPage((p) => Math.min(pdfNumPages, p + 1))}
                        aria-label="Next page"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                    <div className="doc-zoom">
                      <button
                        type="button"
                        className="doc-icon-btn"
                        onClick={() => setPdfZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                        aria-label="Zoom out"
                      >
                        <ZoomOut size={13} />
                      </button>
                      <button
                        type="button"
                        className="doc-zoom-val"
                        onClick={() => setPdfZoom(1)}
                        title="Reset zoom"
                      >
                        {Math.round(pdfZoom * 100)}%
                      </button>
                      <button
                        type="button"
                        className="doc-icon-btn"
                        onClick={() => setPdfZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                        aria-label="Zoom in"
                      >
                        <ZoomIn size={13} />
                      </button>
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <label className="doc-search">
                <Search size={12} />
                <input
                  type="search"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder={text.docSearchPh}
                />
              </label>
            )}
          </div>
        </div>
      ) : null}

      {/* Multi-sheet tab strip for Excel / multi-table views */}
      {!loading && !error && !noFile && (!isPdf || pdfViewMode === "table") && preview?.mode !== "docx" && preview?.mode !== "text" && (preview?.sheets?.length || 0) > 1 ? (
        <div className="doc-sheets" role="tablist">
          {preview.sheets.map((s, idx) => {
            const hasHit = match?.status === "found" && match.mode === "spreadsheet" && match.sheetIndex === idx;
            return (
              <button
                key={`${s.name}-${idx}`}
                type="button"
                role="tab"
                aria-selected={activeSheet === idx}
                className={`doc-sheet-tab${activeSheet === idx ? " on" : ""}${hasHit ? " has-hit" : ""}`}
                onClick={() => { setActiveSheet(idx); setSheetRowLimit(INITIAL_SHEET_ROWS); }}
              >
                <FileSpreadsheet size={12} />
                <span>{s.name}</span>
                <em>{s.total_rows ?? s.rows.length}</em>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="doc-body" ref={bodyRef}>
        {loading ? (
          <div className="doc-skeleton" aria-busy="true" aria-label={text.docLoading}>
            <div className="skel-bar w-60" />
            <div className="skel-table">
              {Array.from({ length: 10 }, (_, idx) => (
                <div className="skel-row" key={idx}>
                  <span className="skel-cell w-10" />
                  <span className="skel-cell w-50" />
                  <span className="skel-cell w-20" />
                  <span className="skel-cell w-20" />
                </div>
              ))}
            </div>
          </div>
        ) : noFile ? (
          <div className="doc-state">
            <FileText size={26} />
            <strong>{text.docUnavailableTitle}</strong>
            <p>{review?.source === "sample" ? text.docSampleNote : text.docUnavailableNote}</p>
            {review?.source !== "sample" && review?.id ? (
              <label className="btn btn-primary doc-attach">
                <Upload size={14} /> {text.docAttach}
                <input
                  type="file"
                  accept=".xlsx,.xlsm,.xls,.csv,.txt,.pdf,.docx"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setLoading(true);
                    setError("");
                    try {
                      await attachOriginalFile(review.id, file);
                      await loadDocument(new AbortController().signal);
                    } catch (err) {
                      setLoading(false);
                      setError(err instanceof Error ? err.message : text.docLoadError);
                    }
                  }}
                />
              </label>
            ) : null}
          </div>
        ) : error ? (
          <div className="doc-state is-error">
            <AlertCircle size={24} />
            <strong>{text.docLoadError}</strong>
            <p>{error}</p>
            <div className="doc-state-actions">
              <button type="button" className="btn btn-ghost" onClick={() => loadDocument(new AbortController().signal)}>
                <RefreshCw size={14} /> {text.docRetry}
              </button>
              <button type="button" className="btn btn-ghost" onClick={handleDownloadOriginal}>
                <Download size={14} /> {text.docDownload}
              </button>
            </div>
          </div>
        ) : isPdf && pdfViewMode === "visual" ? (
          <div className="doc-pdf-stage">
            {pdfScanned ? (
              <div className="doc-banner">
                <AlertCircle size={14} />
                <span>{text.docScannedNotice}</span>
              </div>
            ) : null}
            {pdfRenderErr ? (
              <div className="doc-state">
                <AlertCircle size={22} />
                <p>{pdfRenderErr}</p>
                <button type="button" className="btn btn-ghost" onClick={handleDownloadOriginal}>
                  <Download size={14} /> {text.docDownload}
                </button>
              </div>
            ) : (
              <div className="doc-pdf-page" ref={pdfWrapRef}>
                <canvas ref={canvasRef} className="doc-pdf-canvas" />
                {pdfHighlightStyle ? (
                  <div
                    ref={highlightRef}
                    className={`doc-pdf-highlight${flashing ? " is-flash" : ""}`}
                    style={pdfHighlightStyle}
                    title={selectedLine?.name_en || selectedLine?.name_az || ""}
                  />
                ) : null}
              </div>
            )}
          </div>
        ) : preview?.mode === "docx" ? (
          <div className="doc-paper">
            {(preview.blocks || []).map((blk, bIdx) => {
              if (blk.type === "paragraph") {
                const isHit = match?.status === "found" && match.mode === "docx" && match.blockIndex === bIdx && match.rowIdx == null;
                const isSearchHit = searchLower && blk.text.toLowerCase().includes(searchLower);
                const isHeading = /head|title/i.test(blk.style || "");
                return (
                  <p
                    key={`p-${bIdx}`}
                    ref={isHit ? highlightRef : null}
                    className={`doc-para${isHeading ? " is-heading" : ""}${isHit ? ` is-highlight${flashing ? " is-flash" : ""}` : ""}${isSearchHit ? " is-search" : ""}`}
                    onClick={() => handleSourceRowClick({ rowNumber: blk.index, text: blk.text })}
                  >
                    {blk.text}
                  </p>
                );
              }
              return (
                <div className="doc-word-table-wrap" key={`t-${bIdx}`}>
                  <table className="doc-grid doc-word-table">
                    <tbody>
                      {(blk.rows || []).map((r, rIdx) => {
                        const isHit = match?.status === "found" && match.mode === "docx" && match.blockIndex === bIdx && match.rowIdx === rIdx;
                        const isSearchHit = searchLower && r.cells.some((c) => String(c).toLowerCase().includes(searchLower));
                        return (
                          <tr
                            key={`r-${rIdx}`}
                            ref={isHit ? highlightRef : null}
                            className={`${rIdx === 0 ? "is-header" : ""}${isHit ? ` is-highlight${flashing ? " is-flash" : ""}` : ""}${isSearchHit ? " is-search" : ""}`}
                            onClick={() => handleSourceRowClick({ tableIndex: blk.table_index, rowNumber: r.row_index, cells: r.cells })}
                          >
                            <td className="doc-rownum">{r.row_index}</td>
                            {r.cells.map((cell, cIdx) => <td key={cIdx}>{cell}</td>)}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        ) : preview?.mode === "text" ? (
          <div className="doc-text-view">
            {(preview.lines || []).map((entry) => {
              const isHit = match?.status === "found" && match.mode === "text" && match.lineNumber === entry.number;
              const isSearchHit = searchLower && entry.text.toLowerCase().includes(searchLower);
              return (
                <div
                  key={entry.number}
                  ref={isHit ? highlightRef : null}
                  className={`doc-text-line${isHit ? ` is-highlight${flashing ? " is-flash" : ""}` : ""}${isSearchHit ? " is-search" : ""}`}
                  onClick={() => handleSourceRowClick({ rowNumber: entry.number, text: entry.text })}
                >
                  <span className="doc-rownum">{entry.number}</span>
                  <code>{entry.text || " "}</code>
                </div>
              );
            })}
            {preview.truncated ? (
              <div className="doc-trunc-note">{text.docTruncated}</div>
            ) : null}
          </div>
        ) : currentSheet ? (
          <div className="doc-sheet-wrap">
            <table className="doc-grid">
              <thead>
                <tr>
                  <th className="doc-rownum">#</th>
                  {Array.from({ length: maxCols }, (_, i) => (
                    <th key={i}>{colLetter(i)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {currentSheet.rows.slice(0, sheetRowLimit).map((cells, rIdx) => {
                  const rowNum = currentSheet.row_numbers?.[rIdx] ?? (rIdx + 1);
                  const isHeader = currentSheet.header_at === rIdx;
                  const isHit = match?.status === "found" && match.mode === "spreadsheet" && match.sheetIndex === activeSheet && match.rowIdx === rIdx;
                  const isSearchHit = searchLower && cells.some((c) => String(c).toLowerCase().includes(searchLower));
                  return (
                    <tr
                      key={`sr-${rIdx}`}
                      ref={isHit ? highlightRef : null}
                      className={`${isHeader ? "is-header" : ""}${isHit ? ` is-highlight${flashing ? " is-flash" : ""}` : ""}${isSearchHit ? " is-search" : ""}`}
                      onClick={() => handleSourceRowClick({ sheetName: currentSheet.name, rowNumber: rowNum, cells })}
                    >
                      <td className="doc-rownum">{rowNum}</td>
                      {Array.from({ length: maxCols }, (_, cIdx) => (
                        <td key={cIdx}>{cells[cIdx] ?? ""}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {currentSheet.rows.length > sheetRowLimit ? (
              <div className="doc-more-rows">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setSheetRowLimit((n) => n + 400)}
                >
                  {text.showMore(Math.min(400, currentSheet.rows.length - sheetRowLimit))}
                </button>
              </div>
            ) : null}
            {currentSheet.truncated ? (
              <div className="doc-trunc-note">{text.docTruncated}</div>
            ) : null}
          </div>
        ) : (
          <div className="doc-state">
            <FileText size={24} />
            <strong>{text.docUnavailableTitle}</strong>
            <p>{text.docUnavailableNote}</p>
          </div>
        )}
      </div>
    </aside>
  );
};

export default OriginalFileViewer;

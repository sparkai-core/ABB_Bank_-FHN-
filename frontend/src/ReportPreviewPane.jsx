import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { copy, money, signed } from "./copy.js";
import { fetchReportPdfBytes, openProject, usingCloudStore } from "./engine/activeStore.js";

const codeClass = (light) => (light === "red" ? "s1" : light === "amber" ? "s2" : "s3");

export const ReportPreviewPane = ({
  projectId,
  summaryItem,
  currentReview,
  lang,
  onOpenReview,
  onDownload,
  busyKey,
  expanded = false,
  onToggleExpand,
  onClose,
}) => {
  const text = copy[lang];
  const [snap, setSnap] = useState(() => (currentReview?.id === projectId ? currentReview : null));
  const [loading, setLoading] = useState(() => currentReview?.id !== projectId);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("styled"); // "styled" | "pdf"
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  // Live PDF canvas preview state
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfNumPages, setPdfNumPages] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfZoom, setPdfZoom] = useState(1);
  const pdfDocRef = useRef(null);
  const canvasRef = useRef(null);
  const bodyRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(640);

  // Load full estimate snapshot for the selected report
  useEffect(() => {
    let alive = true;
    setError("");
    setPdfError("");
    setPdfPage(1);
    if (pdfDocRef.current) {
      try { pdfDocRef.current.destroy(); } catch { /* ignore */ }
      pdfDocRef.current = null;
      setPdfDoc(null);
      setPdfNumPages(0);
    }

    if (!projectId) {
      setSnap(null);
      setLoading(false);
      return undefined;
    }
    if (currentReview?.id === projectId && Array.isArray(currentReview.lines)) {
      setSnap(currentReview);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    Promise.resolve(openProject(projectId))
      .then((data) => {
        if (!alive) return;
        if (data) setSnap(data);
        else setError(text.docUnavailableNote);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : text.apiDown);
        setLoading(false);
      });
    return () => { alive = false; };
  }, [projectId, currentReview, text.apiDown, text.docUnavailableNote]);

  // Load actual generated PDF binary when user switches to "PDF Preview" tab
  const loadPdf = useCallback(async () => {
    if (!projectId || tab !== "pdf") return;
    setPdfLoading(true);
    setPdfError("");
    if (pdfDocRef.current) {
      try { pdfDocRef.current.destroy(); } catch { /* ignore */ }
      pdfDocRef.current = null;
      setPdfDoc(null);
      setPdfNumPages(0);
    }
    try {
      let bytes = null;
      if (usingCloudStore()) {
        bytes = await fetchReportPdfBytes(projectId, lang);
      } else if (snap) {
        const { buildReportPdf } = await import("./engine/reportPdf.js");
        bytes = await buildReportPdf(snap, lang, null);
      }
      if (!bytes?.length) throw new Error(text.docPdfFallback);
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const workerMod = await import("pdfjs-dist/legacy/build/pdf.worker.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
      const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
      pdfDocRef.current = doc;
      setPdfDoc(doc);
      setPdfNumPages(doc.numPages);
      setPdfPage(1);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : text.docPdfFallback);
    } finally {
      setPdfLoading(false);
    }
  }, [projectId, tab, lang, snap, text.docPdfFallback]);

  useEffect(() => {
    if (tab === "pdf" && !pdfDoc && !pdfLoading && !pdfError) {
      loadPdf();
    }
  }, [tab, pdfDoc, pdfLoading, pdfError, loadPdf]);

  // Cleanup PDF on unmount
  useEffect(() => () => {
    if (pdfDocRef.current) {
      try { pdfDocRef.current.destroy(); } catch { /* ignore */ }
      pdfDocRef.current = null;
    }
  }, []);

  // Measure container width for crisp PDF scaling
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 160) setContainerWidth(Math.floor(w - 36));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, loading]);

  // Render active PDF page to canvas
  useEffect(() => {
    if (tab !== "pdf" || !pdfDoc) return undefined;
    let cancelled = false;
    let task = null;
    (async () => {
      try {
        const page = await pdfDoc.getPage(pdfPage);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.5, Math.min(2.2, containerWidth / base.width));
        const viewport = page.getViewport({ scale: fitScale * pdfZoom });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        task = page.render({ canvasContext: ctx, viewport });
        await task.promise;
      } catch (err) {
        if (!cancelled && err?.name !== "RenderingCancelledException") {
          setPdfError(err instanceof Error ? err.message : text.docPdfFallback);
        }
      }
    })();
    return () => {
      cancelled = true;
      try { task?.cancel(); } catch { /* ignore */ }
    };
  }, [tab, pdfDoc, pdfPage, pdfZoom, containerWidth, text.docPdfFallback]);

  const title = snap
    ? (lang === "az" ? snap.title_az : snap.title_en)
    : (summaryItem ? (lang === "az" ? summaryItem.title_az : summaryItem.title_en) : "");
  const light = snap?.score?.light || summaryItem?.light || "amber";
  const allLines = snap?.lines || [];
  const waitingCount = useMemo(() => allLines.filter((l) => l.match === "needs_review").length, [allLines]);
  const flaggedLines = useMemo(
    () => allLines.filter((l) => ["under", "over", "gap", "arithmetic", "unit"].includes(l.flag) || l.match === "needs_review"),
    [allLines],
  );
  const shownLines = onlyFlagged ? flaggedLines : allLines;

  const parts = snap?.score?.parts || {};
  const partEntries = [
    { key: "wage", label: text.wage, val: Number(parts.wage) || 0, color: "#b61d29" },
    { key: "machine", label: text.machine, val: Number(parts.machine) || 0, color: "#e0a63c" },
    { key: "material", label: text.material, val: Number(parts.material) || 0, color: "#41619e" },
    { key: "overhead", label: text.overhead, val: Number(parts.overhead) || 0, color: "#158a6b" },
    { key: "profit", label: text.profit, val: Number(parts.profit) || 0, color: "#5b4b8a" },
  ];
  const partTotal = partEntries.reduce((s, p) => s + p.val, 0) || 1;
  const decisionChoice = snap?.decision?.choice || summaryItem?.decision || "";
  const decisionLabel = decisionChoice ? (text.decided[decisionChoice] || decisionChoice) : text.reportsNone;

  return (
    <aside className={`report-preview-pane${expanded ? " is-expanded" : ""}`} aria-label={text.reportPreviewTitle}>
      <header className="rp-head">
        <div className="rp-head-main">
          <span className={`code-pill ${codeClass(light)}`}>{text.light[light]}</span>
          <div className="rp-title-wrap">
            <strong title={title}>{title}</strong>
            <span>{text.reportPreviewSub}</span>
          </div>
        </div>
        <div className="rp-head-actions">
          {onOpenReview && projectId ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenReview(projectId)}>
              <ShieldCheck size={14} /> {text.nav.review}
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
            <button type="button" className="doc-icon-btn" onClick={onClose} title={text.dismiss} aria-label={text.dismiss}>
              <X size={14} />
            </button>
          ) : null}
        </div>
      </header>

      <div className="rp-toolbar">
        <div className="seg block">
          <button type="button" className={tab === "styled" ? "on" : ""} onClick={() => setTab("styled")}>
            <FileText size={13} /> {text.reportStyledView}
          </button>
          <button type="button" className={tab === "pdf" ? "on" : ""} onClick={() => setTab("pdf")}>
            <Download size={13} /> {text.reportPdfView}
          </button>
        </div>

        <div className="rp-toolbar-right">
          {tab === "pdf" && pdfDoc ? (
            <>
              <div className="doc-pager">
                <button type="button" className="doc-icon-btn" disabled={pdfPage <= 1} onClick={() => setPdfPage((p) => Math.max(1, p - 1))} aria-label="Previous page">
                  <ChevronLeft size={13} />
                </button>
                <span>{pdfPage} / {pdfNumPages}</span>
                <button type="button" className="doc-icon-btn" disabled={pdfPage >= pdfNumPages} onClick={() => setPdfPage((p) => Math.min(pdfNumPages, p + 1))} aria-label="Next page">
                  <ChevronRight size={13} />
                </button>
              </div>
              <div className="doc-zoom">
                <button type="button" className="doc-icon-btn" onClick={() => setPdfZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out">
                  <ZoomOut size={13} />
                </button>
                <button type="button" className="doc-zoom-val" onClick={() => setPdfZoom(1)}>{Math.round(pdfZoom * 100)}%</button>
                <button type="button" className="doc-icon-btn" onClick={() => setPdfZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in">
                  <ZoomIn size={13} />
                </button>
              </div>
            </>
          ) : null}
          {summaryItem && onDownload ? (
            <div className="export-group" role="group" aria-label={text.exportLabel}>
              <span className="export-label" aria-hidden="true"><Download size={13} /></span>
              {["pdf", "xlsx", "docx", "csv"].map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={busyKey === `${summaryItem.id}:${fmt}`}
                  onClick={() => onDownload(summaryItem, fmt)}
                >
                  {busyKey === `${summaryItem.id}:${fmt}` ? "…" : fmt.toUpperCase()}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="rp-body" ref={bodyRef}>
        {loading ? (
          <div className="doc-skeleton" aria-busy="true">
            <div className="skel-bar w-60" />
            <div className="rp-skel-kpis">
              {[0, 1, 2, 3].map((k) => <div className="skeleton-card" key={k} style={{ height: 74 }} />)}
            </div>
            <div className="skel-table">
              {Array.from({ length: 8 }, (_, idx) => (
                <div className="skel-row" key={idx}>
                  <span className="skel-cell w-10" />
                  <span className="skel-cell w-50" />
                  <span className="skel-cell w-20" />
                  <span className="skel-cell w-20" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="doc-state is-error">
            <AlertCircle size={24} />
            <strong>{text.docLoadError}</strong>
            <p>{error}</p>
          </div>
        ) : tab === "pdf" ? (
          <div className="doc-pdf-stage">
            {pdfLoading ? (
              <div className="doc-state">
                <span className="spinner dark" />
                <p>{text.reportBuildingPdf}</p>
              </div>
            ) : pdfError ? (
              <div className="doc-state is-error">
                <AlertCircle size={24} />
                <strong>{text.docPdfFallback}</strong>
                <p>{pdfError}</p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={loadPdf}>
                  <RefreshCw size={13} /> {text.docRetry}
                </button>
              </div>
            ) : (
              <div className="doc-pdf-page">
                <canvas ref={canvasRef} className="doc-pdf-canvas" />
              </div>
            )}
          </div>
        ) : snap ? (
          <div className="rp-sheet">
            <div className="rp-sheet-banner">
              <div className="rp-sheet-brand">
                <strong>KAPITAL BANK</strong>
                <span>{text.product}</span>
              </div>
              <span className={`rp-sheet-code ${codeClass(light)}`}>
                {text.light[light]} · {text.lightNote[light]}
              </span>
            </div>

            <div className="rp-sheet-title">
              <h2>{title}</h2>
              <p>
                {snap.price_book || "NK 150 / 25.05.2021"} · {text.indexShort} × {Number(snap.index_factor || 1).toFixed(4)} · {allLines.length} {text.lines}
                {waitingCount ? ` (${waitingCount} ${text.waitingShort})` : ""}
              </p>
            </div>

            <div className="rp-kpis">
              <div className="rp-kpi">
                <span>{text.contractor}</span>
                <b>{money(snap.score?.contractor_total)} <small>AZN</small></b>
              </div>
              <div className="rp-kpi">
                <span>{text.reference}</span>
                <b>{money(snap.score?.reference_total)} <small>AZN</small></b>
              </div>
              <div className="rp-kpi">
                <span>{text.difference}</span>
                <b className={Number(snap.score?.deviation_pct) < 0 ? "risk-red" : Number(snap.score?.deviation_pct) > 15 ? "risk-amber" : "risk-green"}>
                  {signed(snap.score?.deviation_pct)}
                </b>
              </div>
              <div className={`rp-kpi is-tone ${codeClass(light)}`}>
                <span>{text.reportsDecision}</span>
                <b>{decisionLabel}</b>
              </div>
            </div>

            <div className={`rp-finding ${codeClass(light)}`}>
              <strong>{lang === "az" ? snap.score?.sentence_az : snap.score?.sentence_en}</strong>
              {snap.decision?.by || snap.decision?.note ? (
                <p>
                  {snap.decision?.by ? `${snap.decision.by}` : ""}
                  {snap.decision?.by && snap.decision?.note ? " — " : ""}
                  {snap.decision?.note || ""}
                </p>
              ) : null}
            </div>

            <div className="rp-parts">
              <div className="rp-parts-bar" aria-hidden="true">
                {partEntries.map((p) => (
                  p.val > 0 ? <i key={p.key} style={{ width: `${(p.val / partTotal) * 100}%`, background: p.color }} /> : null
                ))}
              </div>
              <div className="rp-parts-legend">
                {partEntries.map((p) => (
                  <div key={p.key}>
                    <i style={{ background: p.color }} />
                    <span>{p.label}</span>
                    <b>{money(p.val)}</b>
                  </div>
                ))}
              </div>
            </div>

            <div className="rp-lines-head">
              <h3>{text.lineItems} ({shownLines.length})</h3>
              <div className="seg block">
                <button type="button" className={!onlyFlagged ? "on" : ""} onClick={() => setOnlyFlagged(false)}>
                  {text.focusAll} <em>{allLines.length}</em>
                </button>
                <button type="button" className={onlyFlagged ? "on" : ""} onClick={() => setOnlyFlagged(true)}>
                  {text.reportFlaggedOnly} <em>{flaggedLines.length}</em>
                </button>
              </div>
            </div>

            <div className="rp-table-wrap">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{text.work}</th>
                    <th>{text.unit}</th>
                    <th className="num">{text.qty}</th>
                    <th className="num">{text.theirRate}</th>
                    <th className="num">{text.refRate}</th>
                    <th className="num">{text.deviation}</th>
                    <th>{text.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {shownLines.slice(0, 150).map((ln, idx) => (
                    <tr key={ln.id}>
                      <td className="muted">{idx + 1}</td>
                      <td>
                        <span className="rp-code">{ln.code}</span>
                        <span className="rp-name">{lang === "az" ? ln.name_az : ln.name_en}</span>
                      </td>
                      <td>{ln.unit}</td>
                      <td className="num">{ln.qty}</td>
                      <td className="num">{ln.gap ? "0.00" : money(ln.contractor_rate)}</td>
                      <td className="num">{money(ln.reference_rate)}</td>
                      <td className={`num ${ln.flag === "under" || ln.flag === "gap" || ln.flag === "arithmetic" ? "risk-red" : ""}`}>
                        {ln.deviation_pct != null ? signed(ln.deviation_pct) : "—"}
                      </td>
                      <td>
                        <span className={`tag tag-${ln.flag}`}>{text.flags[ln.flag]}</span>
                      </td>
                    </tr>
                  ))}
                  {!shownLines.length ? (
                    <tr><td colSpan={8} className="empty-row">{text.noLines}</td></tr>
                  ) : null}
                </tbody>
              </table>
              {shownLines.length > 150 ? (
                <p className="rp-more-note">{text.showingOf(150, shownLines.length)}</p>
              ) : null}
            </div>

            {snap.notice_en || snap.notice_az ? (
              <p className="rp-notice">{lang === "az" ? snap.notice_az : snap.notice_en}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
};

export default ReportPreviewPane;

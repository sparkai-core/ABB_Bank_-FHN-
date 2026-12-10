/** Cloud-backed store matching the FastAPI routers contract. */
import { api, apiConfigured, ApiError, saveBlob } from "../api/client.js";

export const cloudReady = () => apiConfigured;

const _previewCache = new Map();
const _fileCache = new Map();
let _compareCache = null;
let _compareCacheAt = 0;

export const invalidateCaches = (projectId = null) => {
  _compareCache = null;
  _compareCacheAt = 0;
  if (projectId) {
    _previewCache.delete(projectId);
    _fileCache.delete(projectId);
  } else {
    _previewCache.clear();
    _fileCache.clear();
  }
};

export const initStore = async () => {};

export const snapshot = async (projectId) => {
  if (!projectId) {
    const list = await api.get("/api/estimates");
    const first = list.estimates?.[0];
    if (!first) {
      return {
        id: null,
        title_en: "",
        title_az: "",
        projects: [],
        lines: [],
        score: {
          light: "amber",
          contractor_total: "0.00",
          reference_total: "0.00",
          deviation_pct: null,
          sentence_en: "Upload an estimate to begin.",
          sentence_az: "Başlamaq üçün smeta yükləyin.",
          empty: true,
        },
        decision: null,
        scope: [],
        norm_choices: [],
      };
    }
    return api.get(`/api/estimates/${first.id}`);
  }
  return api.get(`/api/estimates/${projectId}`);
};

export const openProject = async (projectId) => api.get(`/api/estimates/${projectId}`);

export const uploadProject = async ({ filename, bytes, override = null }) => {
  const form = new FormData();
  form.append("file", new File([bytes], filename));
  if (override) form.append("override", JSON.stringify(override));
  const data = await api.post("/api/estimates", form);
  invalidateCaches(data?.id);
  return data;
};

export const confirmLine = async (lineId, code, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/lines/${lineId}/confirm`, { code });
};

export const confirmMatches = async (minConfidence, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/confirm-all`, { min_confidence: minConfidence });
};

export const confirmAll = async (projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/confirm-all`, { min_confidence: 0 });
};

export const setManualRate = async (lineId, rate, reason, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/lines/${lineId}/manual`, { rate: Number(rate), reason });
};

export const clearManualRate = async () => null;

export const editLine = async (lineId, patch, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/lines/${lineId}/edit`, patch);
};

export const setGap = async (lineId, required, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/lines/${lineId}/gap`, { required });
};

export const decide = async (choice, note, projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/decision`, { choice, note });
};

export const removeProject = async (projectId) => {
  await api.del(`/api/estimates/${projectId}`);
  invalidateCaches(projectId);
  return snapshot();
};

export const clearUploads = async () => snapshot();
export const resetSample = async () => snapshot();

const mapPool = async (items, limit, worker) => {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      await worker(item);
    }
  });
  await Promise.all(runners);
};

const slowExtractedRows = async () => {
  const list = await api.get("/api/estimates");
  const rows = [];
  await mapPool(list.estimates || [], 3, async (item) => {
    const snap = await api.get(`/api/estimates/${item.id}`);
    for (const line of snap.lines || []) {
      rows.push({
        ...line,
        project_id: item.id,
        project_en: item.title_en,
        project_az: item.title_az,
        file_kind: item.kind,
      });
    }
  });
  return rows;
};

export const extractedRows = async () => {
  try {
    const data = await api.get("/api/estimates/lines");
    if (Array.isArray(data?.lines)) return data.lines;
  } catch {
    // The current live API has no /lines route and answers with an error.
  }
  return slowExtractedRows();
};

const slowCompareBoard = async () => {
  const list = await api.get("/api/estimates");
  const files = [];
  await mapPool(list.estimates || [], 3, async (item) => {
    const snap = await api.get(`/api/estimates/${item.id}`);
    files.push({
      id: item.id,
      title_en: item.title_en,
      title_az: item.title_az,
      kind: item.kind,
      score: snap.score,
      lines: snap.lines,
    });
  });
  const grouped = new Map();
  files.forEach((file) => {
    (file.lines || []).forEach((line) => {
      if (!line.code) return;
      if (!grouped.has(line.code)) {
        grouped.set(line.code, {
          code: line.code,
          name_en: line.name_en,
          name_az: line.name_az,
          unit: line.unit,
          reference_rate: Number(line.reference_rate) || 0,
          offers: {},
        });
      }
      grouped.get(line.code).offers[file.id] = {
        rate: line.contractor_rate == null ? null : Number(line.contractor_rate),
        deviation: line.deviation_pct,
        flag: line.flag,
      };
    });
  });
  const rows = [...grouped.values()].map((row) => {
    const rates = Object.values(row.offers).map((offer) => offer.rate).filter((rate) => rate != null);
    const lowest = rates.length ? Math.min(...rates) : null;
    const ref = row.reference_rate;
    const spread = rates.length > 1 && ref
      ? Number((((Math.max(...rates) - lowest) / ref) * 100).toFixed(1))
      : null;
    return { ...row, lowest, spread };
  }).sort((a, b) => (b.spread || 0) - (a.spread || 0));
  return { files: files.map(({ lines, ...file }) => file), rows };
};

export const compareBoard = async (force = false) => {
  const now = Date.now();
  if (!force && _compareCache && now - _compareCacheAt < 30000) {
    return _compareCache;
  }
  let board;
  try {
    board = await api.get("/api/estimates/compare");
    if (!board || !Array.isArray(board.files) || !Array.isArray(board.rows)) throw new Error("compare shape");
  } catch {
    board = await slowCompareBoard();
  }
  _compareCache = board;
  _compareCacheAt = Date.now();
  return board;
};

export const reportCsv = async (projectId) => {
  const { blob } = await api.download(`/api/estimates/${projectId}/report?format=csv`);
  return blob.text();
};

export const reportText = async () => "";

export const downloadBlob = (filename, text, type = "text/plain") => {
  saveBlob(new Blob([text], { type }), filename);
};

export const downloadReport = async (projectId, fmt = "xlsx", lang = "en") => {
  const { blob, filename } = await api.download(`/api/estimates/${projectId}/report?format=${fmt}&lang=${lang}`);
  saveBlob(blob, filename);
};

export const fetchReportPdfBytes = async (projectId, lang = "en") => {
  const { blob } = await api.download(`/api/estimates/${projectId}/report?format=pdf&lang=${lang}`);
  return new Uint8Array(await blob.arrayBuffer());
};

export const downloadTemplate = async (fmt = "xlsx") => {
  const { blob, filename } = await api.download(`/api/template?format=${fmt}`);
  saveBlob(blob, filename);
};

export const inspectProject = async (projectId) => api.post(`/api/estimates/${projectId}/inspect-stored`);
export const inspectBytes = async (filename, bytes) => {
  const form = new FormData();
  form.append("file", new File([bytes], filename));
  return api.post("/api/estimates/inspect", form);
};

export const rereadProject = async (projectId, override) => {
  invalidateCaches(projectId);
  return api.post(`/api/estimates/${projectId}/remap`, {
    header_at: override.headerAt ?? override.header_at,
    header_map: override.headerMap ?? override.header_map,
    sheet: override.sheet,
  });
};

let _normCache = null;
let _normCacheAt = 0;

export const listReferencePrices = async () => {
  const result = await api.get("/api/reference-prices");
  _normCache = result.prices || [];
  _normCacheAt = Date.now();
  return result;
};

export const searchNorms = async (query, limit = 8) => {
  const now = Date.now();
  if (!_normCache || now - _normCacheAt > 30000) {
    const result = await api.get(`/api/reference-prices`);
    _normCache = result.prices || [];
    _normCacheAt = now;
  }
  const q = String(query || "").trim().toLowerCase();
  const all = _normCache;
  if (!q) return all.slice(0, limit);
  const words = q.split(/\s+/).filter(Boolean);
  return all
    .map((norm) => {
      const hay = `${norm.code} ${norm.name_en} ${norm.name_az}`.toLowerCase();
      const score = (norm.code.startsWith(q) ? 10 : 0) + words.filter((word) => hay.includes(word)).length;
      return { norm, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.norm);
};

export const runAiMatch = async (projectId) => {
  invalidateCaches();
  return api.post(`/api/estimates/${projectId}/match`, {});
};

export const hasFile = () => false;
export const dedupeProjects = async () => snapshot();
export const addLine = async () => null;
export const removeLine = async () => null;

export const getOriginalFile = async (projectId, force = false) => {
  if (!force && _fileCache.has(projectId)) return _fileCache.get(projectId);
  try {
    const { blob, filename } = await api.download(`/api/estimates/${projectId}/file/content`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const out = { blob, bytes, filename, type: blob.type || "" };
    _fileCache.set(projectId, out);
    return out;
  } catch (err) {
    // Fallback to signed URL endpoint if /file/content isn't available on an older deployment
    if (err instanceof ApiError && err.status === 404) {
      const signed = await api.get(`/api/estimates/${projectId}/file`);
      if (signed?.url) {
        const res = await fetch(signed.url);
        if (res.ok) {
          const blob = await res.blob();
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const out = { blob, bytes, filename: "estimate", type: blob.type || "" };
          _fileCache.set(projectId, out);
          return out;
        }
      }
    }
    throw err;
  }
};

export const getOriginalPreview = async (projectId, force = false) => {
  if (!force && _previewCache.has(projectId)) return _previewCache.get(projectId);
  const preview = await api.get(`/api/estimates/${projectId}/file/preview`);
  _previewCache.set(projectId, preview);
  return preview;
};

export const attachOriginalFile = async (projectId, file) => {
  const form = new FormData();
  form.append("file", file);
  const preview = await api.post(`/api/estimates/${projectId}/file`, form);
  invalidateCaches(projectId);
  _previewCache.set(projectId, preview);
  return preview;
};

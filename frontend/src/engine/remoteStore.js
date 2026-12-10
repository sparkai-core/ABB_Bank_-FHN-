/** Cloud-backed store matching the FastAPI routers contract. */
import { api, apiConfigured, saveBlob } from "../api/client.js";

export const cloudReady = () => apiConfigured;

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
  return api.post("/api/estimates", form);
};

export const confirmLine = async (lineId, code, projectId) =>
  api.post(`/api/estimates/${projectId}/lines/${lineId}/confirm`, { code });

export const confirmMatches = async (minConfidence, projectId) =>
  api.post(`/api/estimates/${projectId}/confirm-all`, { min_confidence: minConfidence });

export const confirmAll = async (projectId) =>
  api.post(`/api/estimates/${projectId}/confirm-all`, { min_confidence: 0 });

export const setManualRate = async (lineId, rate, reason, projectId) =>
  api.post(`/api/estimates/${projectId}/lines/${lineId}/manual`, { rate: Number(rate), reason });

export const clearManualRate = async () => null;

export const editLine = async (lineId, patch, projectId) =>
  api.post(`/api/estimates/${projectId}/lines/${lineId}/edit`, patch);

export const setGap = async (lineId, required, projectId) =>
  api.post(`/api/estimates/${projectId}/lines/${lineId}/gap`, { required });

export const decide = async (choice, note, projectId) =>
  api.post(`/api/estimates/${projectId}/decision`, { choice, note });

export const removeProject = async (projectId) => {
  await api.del(`/api/estimates/${projectId}`);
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

export const extractedRows = async () => {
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

export const compareBoard = async () => {
  const list = await api.get("/api/estimates");
  const files = [];
  for (const item of list.estimates || []) {
    const snap = await api.get(`/api/estimates/${item.id}`);
    files.push({
      id: item.id,
      title_en: item.title_en,
      title_az: item.title_az,
      kind: item.kind,
      score: snap.score,
      lines: snap.lines,
    });
  }
  const grouped = new Map();
  files.forEach((file) => {
    file.lines.forEach((line) => {
      if (!grouped.has(line.code)) {
        grouped.set(line.code, {
          code: line.code,
          name_en: line.name_en,
          name_az: line.name_az,
          unit: line.unit,
          reference_rate: Number(line.reference_rate),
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
    const spread = rates.length > 1 && row.reference_rate
      ? Number((((Math.max(...rates) - Math.min(...rates)) / row.reference_rate) * 100).toFixed(1))
      : null;
    return { ...row, lowest, spread };
  }).sort((a, b) => (b.spread || 0) - (a.spread || 0));
  return { files, rows };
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

export const rereadProject = async (projectId, override) =>
  api.post(`/api/estimates/${projectId}/remap`, {
    header_at: override.headerAt ?? override.header_at,
    header_map: override.headerMap ?? override.header_map,
    sheet: override.sheet,
  });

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

export const runAiMatch = async (projectId) => api.post(`/api/estimates/${projectId}/match`, {});

export const hasFile = () => false;
export const dedupeProjects = async () => snapshot();
export const addLine = async () => null;
export const removeLine = async () => null;

export const getOriginalFile = async (projectId) => {
  const { blob, filename } = await api.download(`/api/estimates/${projectId}/file/content`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { blob, bytes, filename, type: blob.type || "" };
};

export const getOriginalPreview = async (projectId) =>
  api.get(`/api/estimates/${projectId}/file/preview`);

/** Picks the cloud store when VITE_API_URL is set, otherwise the local IndexedDB store. */
import { apiConfigured } from "../api/client.js";
import * as local from "./store.js";
import * as remote from "./remoteStore.js";

let offlineFallback = false;
export const setOfflineFallback = (flag) => { offlineFallback = Boolean(flag); };
const useCloud = () => apiConfigured && !offlineFallback;

const pick = (name) => async (...args) => {
  const mod = useCloud() ? remote : local;
  const fn = mod[name];
  if (!fn) return null;
  return fn(...args);
};

export const initStore = pick("initStore");
export const snapshot = (...args) => (useCloud() ? remote.snapshot(...args) : local.snapshot(...args));
export const openProject = (...args) => (useCloud() ? remote.openProject(...args) : local.openProject(...args));
export const uploadProject = pick("uploadProject");
export const confirmLine = (...args) => (useCloud() ? remote.confirmLine(...args) : local.confirmLine(...args));
export const confirmMatches = (...args) => (useCloud() ? remote.confirmMatches(...args) : local.confirmMatches(...args));
export const confirmAll = (...args) => (useCloud() ? remote.confirmAll(...args) : local.confirmAll(...args));
export const setManualRate = (...args) => (useCloud() ? remote.setManualRate(...args) : local.setManualRate(...args));
export const clearManualRate = (...args) => (useCloud() ? remote.clearManualRate(...args) : local.clearManualRate(...args));
export const editLine = (...args) => (useCloud() ? remote.editLine(...args) : local.editLine(...args));
export const setGap = (...args) => (useCloud() ? remote.setGap(...args) : local.setGap(...args));
export const decide = (...args) => (useCloud() ? remote.decide(...args) : local.decide(...args));
export const removeProject = (...args) => (useCloud() ? remote.removeProject(...args) : local.removeProject(...args));
export const clearUploads = (...args) => (useCloud() ? remote.clearUploads(...args) : local.clearUploads(...args));
export const resetSample = (...args) => (useCloud() ? remote.resetSample(...args) : local.resetSample(...args));
export const extractedRows = (...args) => (useCloud() ? remote.extractedRows(...args) : local.extractedRows(...args));
export const compareBoard = (...args) => (useCloud() ? remote.compareBoard(...args) : local.compareBoard(...args));
export const reportCsv = (...args) => (useCloud() ? remote.reportCsv(...args) : local.reportCsv(...args));
export const reportText = (...args) => (useCloud() ? remote.reportText(...args) : local.reportText(...args));
export const downloadBlob = (...args) => (useCloud() ? remote.downloadBlob(...args) : local.downloadBlob(...args));
export const inspectProject = pick("inspectProject");
export const inspectBytes = pick("inspectBytes");
export const rereadProject = pick("rereadProject");
export const searchNorms = (...args) => (useCloud() ? remote.searchNorms(...args) : local.searchNorms(...args));
export const hasFile = (...args) => (useCloud() ? false : local.hasFile(...args));
export const dedupeProjects = (...args) => (useCloud() ? remote.dedupeProjects(...args) : local.dedupeProjects(...args));
export const addLine = (...args) => (useCloud() ? remote.addLine(...args) : local.addLine(...args));
export const removeLine = (...args) => (useCloud() ? remote.removeLine(...args) : local.removeLine(...args));
export const usingCloudStore = useCloud;
export const runAiMatch = (...args) => (useCloud() ? remote.runAiMatch(...args) : null);
export const listReferencePrices = () => (useCloud() ? remote.listReferencePrices() : null);
export const downloadTemplate = (...args) => remote.downloadTemplate(...args);
export const downloadReport = (...args) => remote.downloadReport(...args);
export const fetchReportPdfBytes = (...args) => (useCloud() ? remote.fetchReportPdfBytes(...args) : null);
export const getOriginalFile = (...args) => (useCloud() ? remote.getOriginalFile(...args) : local.getOriginalFile(...args));
export const getOriginalPreview = (...args) => (useCloud() ? remote.getOriginalPreview(...args) : local.getOriginalPreview(...args));
export const attachOriginalFile = (...args) => (useCloud() ? remote.attachOriginalFile(...args) : local.attachOriginalFile(...args));
export const clearStoreCaches = () => { remote.invalidateCaches?.(); };

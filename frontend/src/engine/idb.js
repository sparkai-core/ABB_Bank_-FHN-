// Minimal key value store on IndexedDB. Large estimates (thousands of lines) do not fit
// in localStorage, which browsers cap at about 5 MB per site.
const DB = "smeta";
const STORE = "kv";

let opening = null;
const open = () => {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
};

const run = async (mode, action) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Save was aborted"));
  });
};

export const idbGet = (key) => run("readonly", (store) => store.get(key));
export const idbSet = (key, value) => run("readwrite", (store) => store.put(value, key));

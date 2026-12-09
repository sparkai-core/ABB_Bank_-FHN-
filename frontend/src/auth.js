// Auth via Supabase. Falls back to the old local demo only when env is missing.
import { api, apiConfigured } from "./api/client.js";
import { supabase, supabaseConfigured } from "./api/supabase.js";

const SESSION = "smeta.session";
const USERS = "smeta.users";

export const DEMO = {
  name: "Kapital Admin",
  email: "admin@kapitalbank.az",
  password: "Admin123!",
};

const localRead = () => {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION) || "null");
  } catch {
    return null;
  }
};

const digest = async (text) => {
  const bytes = new TextEncoder().encode(`smeta:${text}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const currentUser = () => localRead();

export const fetchProfile = async () => {
  if (!apiConfigured || !supabaseConfigured) return localRead();
  try {
    const me = await api.get("/api/users/me");
    const session = {
      id: me.id,
      name: me.name,
      email: me.email,
      role: me.role,
      must_reset: me.must_reset,
    };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
    return session;
  } catch {
    return localRead();
  }
};

export const restoreSession = async () => {
  if (!supabaseConfigured || !supabase) return localRead();
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    sessionStorage.removeItem(SESSION);
    return null;
  }
  return fetchProfile();
};

export const login = async ({ email, password }) => {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (supabaseConfigured && supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) throw new Error("mismatch");
    const session = {
      id: data.user.id,
      name: data.user.user_metadata?.name || cleanEmail,
      email: cleanEmail,
      role: "analyst",
      must_reset: false,
    };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
    const profile = await fetchProfile();
    return profile || session;
  }

  const list = JSON.parse(localStorage.getItem(USERS) || "[]");
  const known = list.find((item) => item.email === cleanEmail);
  if (!known) throw new Error("mismatch");
  const hash = await digest(String(password || ""));
  if (known.hash !== hash && known.password !== password) throw new Error("mismatch");
  const session = { name: known.name || cleanEmail, email: cleanEmail, role: known.role || "analyst", must_reset: false };
  sessionStorage.setItem(SESSION, JSON.stringify(session));
  return session;
};

export const signup = async () => {
  throw new Error("disabled");
};

export const logout = async () => {
  sessionStorage.removeItem(SESSION);
  if (supabase) await supabase.auth.signOut();
};

export const renameUser = async (name) => {
  const session = currentUser();
  const nextName = String(name || "").trim();
  if (!session || !nextName) return session;
  if (apiConfigured) {
    try { await api.patch("/api/users/me", { name: nextName }); } catch { /* keep local */ }
  }
  const next = { ...session, name: nextName };
  sessionStorage.setItem(SESSION, JSON.stringify(next));
  return next;
};

/** First-login / admin-forced password change. */
export const completeReset = async (password) => {
  if (!supabaseConfigured || !supabase) throw new Error("API not configured");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
  if (apiConfigured) await api.post("/api/users/me/complete-reset", {});
  const profile = await fetchProfile();
  if (profile) return { ...profile, must_reset: false };
  const session = currentUser();
  const next = { ...session, must_reset: false };
  sessionStorage.setItem(SESSION, JSON.stringify(next));
  return next;
};

export const usingCloudAuth = () => supabaseConfigured && apiConfigured;

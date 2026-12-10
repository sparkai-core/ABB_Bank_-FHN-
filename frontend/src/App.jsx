import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  CircleHelp,
  Columns2,
  Cpu,
  Database,
  Download,
  Eye,
  FileText,
  LayoutDashboard,
  Lock,
  Pencil,
  Plus,
  Search,
  MessageSquare,
  Ban,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Upload,
  User,
  UserCheck,
  X,
  FileSpreadsheet,
  FolderKanban,
  GitCompare,
  ClipboardCheck,
  LogOut,
  Mail,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { copy, formatDate, money, signed } from "./copy.js";
import { DEMO, completeReset, currentUser, login, logout, renameUser, restoreSession, signup } from "./auth.js";
import { api, ApiError } from "./api/client.js";
import ProductPreview from "./ProductPreview.jsx";
import SignInSplash from "./SignInSplash.jsx";
import OriginalFileViewer from "./OriginalFileViewer.jsx";
import ReportPreviewPane from "./ReportPreviewPane.jsx";
import { PRICE_BOOK, SAMPLES, importNormPrices, listNorms, referenceRate, resetAllNorms, scopeMissing } from "./engine/catalog.js";
import { SOURCES, WAGE_RATES } from "./engine/sources.js";
import catalogue from "./engine/desn-catalogue.json";
import arxkomSmeta from "./engine/arxkom-smeta.json";
import { rateParts } from "./engine/pricing.js";
import { detectColumns, headerSignature, parseSheet, saveLayout } from "./engine/extract.js";
import { BASE_YEARS, DEFAULT_PREFS, OVERS, SEVERES, THEMES, UNDERS, YEARS, applyTheme, readPrefs, savePrefs } from "./engine/prefs.js";
import {
  clearUploads,
  clearStoreCaches,
  compareBoard,
  confirmLine,
  confirmMatches,
  initStore,
  decide,
  dedupeProjects,
  downloadBlob,
  extractedRows,
  hasFile,
  openProject,
  removeProject,
  reportCsv,
  resetSample,
  setGap,
  snapshot,
  uploadProject,
  inspectProject,
  inspectBytes,
  rereadProject,
  addLine,
  clearManualRate,
  confirmAll,
  editLine,
  listReferencePrices,
  removeLine,
  runAiMatch,
  searchNorms,
  setManualRate,
  setOfflineFallback,
  usingCloudStore,
} from "./engine/activeStore.js";

const toast = (message) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("smeta-toast", { detail: message }));
};

const Toaster = () => {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const onToast = (event) => {
      const id = Date.now() + Math.random();
      setItems((list) => [...list.slice(-2), { id, message: event.detail }]);
      window.setTimeout(() => setItems((list) => list.filter((item) => item.id !== id)), 2600);
    };
    window.addEventListener("smeta-toast", onToast);
    return () => window.removeEventListener("smeta-toast", onToast);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div className="toast" key={item.id}><Check size={14} strokeWidth={3} /> {item.message}</div>
      ))}
    </div>
  );
};

const pct = (value) => (Number(value) < 0 ? `−${Math.abs(Number(value))}%` : `${value}%`);

const Amount = ({ value }) => (
  <span className="amt">{money(value)}<small>AZN</small></span>
);

const TrafficLight = ({ light }) => (
  <div className={`signal ${light}`} aria-hidden="true">
    <i className="r" /><i className="a" /><i className="g" />
  </div>
);

const greeting = (lang) => {
  const hour = new Date().getHours();
  if (lang === "az") return hour < 12 ? "Sabahınız xeyir" : hour < 18 ? "Günortanız xeyir" : "Axşamınız xeyir";
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
};

const codeClass = (light) => (light === "red" ? "s1" : light === "amber" ? "s2" : "s3");

const CodeMark = ({ light, text }) => (
  <span className={`code-mark ${codeClass(light)}`}>{text.light[light]}</span>
);

const Brand = ({ onDark = false, hint }) => (
  <div className={`brand${onDark ? " on-dark" : ""}`}>
    <img src="/kapital-mark.svg" alt="" width="36" height="36" />
    <div>
      <strong>Kapital Bank</strong>
      <span>{hint}</span>
    </div>
  </div>
);

const Loader = ({ lang }) => (
  <div className="loader">
    <div className="loader-stage">
      <Brand onDark hint={copy[lang].product} />
      <ProductPreview pose="read" lang={lang} captions={copy[lang].readingSteps} />
    </div>
  </div>
);

const LANG_KEY = "smeta.lang";
const readLang = () => (localStorage.getItem(LANG_KEY) === "az" ? "az" : "en");

const Auth = ({ mode, lang, setLang, onMode, onEnter, onDone }) => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [who, setWho] = useState("");
  const creating = mode === "signup";
  const text = copy[lang].auth;

  const finish = async (session) => {
    setWho(session?.name || "");
    setAccepted(true);
    onEnter(session);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!motion) await new Promise((resolve) => { window.setTimeout(resolve, 2600); });
    onDone();
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const session = creating ? await signup({ name, email, password }) : await login({ email, password });
      await finish(session);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      const known = { exists: text.errExists, mismatch: text.errMatch, disabled: text.errDisabled };
      setError(known[code] || text.errGeneric);
      setBusy(false);
    }
  };

  return (
    <div className={`login${accepted ? " is-open" : ""}`}>
      <div className="login-shell">
        <section className={`login-art${accepted ? " is-open" : ""}`}>
          {accepted ? (
            <SignInSplash hello={greeting(lang)} name={(who || "").split(" ")[0]} sub={copy[lang].preparing} />
          ) : (
            <>
              <Brand onDark hint={copy[lang].product} />
              <div className="login-pitch">
                <h1>{copy[lang].loginHead}</h1>
                <ul>
                  {copy[lang].principles.map((item) => (
                    <li key={item}><span><Check size={12} strokeWidth={3} /></span>{item}</li>
                  ))}
                </ul>
              </div>
              <ProductPreview lang={lang} captions={copy[lang].scene} />
              <p className="login-art-foot">{copy[lang].independent}</p>
            </>
          )}
        </section>
        <section className="login-form">
          {!accepted && setLang ? (
            <div className="auth-lang" role="group" aria-label={copy[lang].language}>
              {[["en", "EN"], ["az", "AZ"]].map(([code, label]) => (
                <button key={code} type="button" className={lang === code ? "on" : ""} onClick={() => setLang(code)}>{label}</button>
              ))}
            </div>
          ) : null}
          <div key={mode} className="auth-panel">
            <div>
              <h2>{creating ? text.create : text.signIn}</h2>
              {creating ? <p className="lede">{text.createLead}</p> : null}
            </div>
            <form className="form" onSubmit={submit}>
              {error ? <div className="banner" role="alert">{error}</div> : null}
              {creating ? (
                <label className="field">
                  <span>{text.name}</span>
                  <input className="input" required value={name} onChange={(event) => setName(event.target.value)} placeholder={text.namePh} />
                </label>
              ) : null}
              <label className="field">
                <span>{text.email}</span>
                <div className="input-group">
                  <Mail size={15} />
                  <input className="input" type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" />
                </div>
              </label>
              {(
                <label className="field">
                  <span>{text.password}</span>
                  <div className="password-wrap">
                    <input className="input" type={show ? "text" : "password"} required minLength={creating ? 8 : 1} autoComplete={creating ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={creating ? text.passwordPh : ""} />
                    <button type="button" onClick={() => setShow((value) => !value)}>{show ? text.hide : text.show}</button>
                  </div>
                </label>
              )}
              {creating ? null : (
                <button
                  type="button"
                  className="demo-link"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setEmail(DEMO.email);
                    setPassword(DEMO.password);
                    setBusy(true);
                    login(DEMO).then(finish).catch(() => { setError(text.errGeneric); setBusy(false); });
                  }}
                >
                  <div>
                    {text.demo}
                    <span>{DEMO.email}</span>
                  </div>
                  <ArrowRight size={15} />
                </button>
              )}
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                {busy ? <span className="spinner" /> : null}
                {busy ? text.wait : creating ? text.create : text.signIn}
                {busy ? null : <ArrowRight size={16} />}
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
};

// Shown on first sign in (or after an admin password reset) to set a new password.
const FirstReset = ({ lang, setLang, onDone, onLogout }) => {
  const text = copy[lang].auth;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (password.length < 8) { setError(text.resetShort); return; }
    if (password !== confirm) { setError(text.resetMismatch); return; }
    setError("");
    setBusy(true);
    try {
      const next = await completeReset(password);
      onDone(next);
    } catch {
      setError(text.errGeneric);
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <div className="login-shell">
        <section className="login-art">
          <Brand onDark hint={copy[lang].product} />
          <div className="login-pitch"><h1>{text.resetTitle}</h1><p className="lede">{text.resetLead}</p></div>
          <p className="login-art-foot">{copy[lang].independent}</p>
        </section>
        <section className="login-form">
          {setLang ? (
            <div className="auth-lang" role="group" aria-label={copy[lang].language}>
              {[["en", "EN"], ["az", "AZ"]].map(([code, label]) => (
                <button key={code} type="button" className={lang === code ? "on" : ""} onClick={() => setLang(code)}>{label}</button>
              ))}
            </div>
          ) : null}
          <div className="auth-panel">
            <div><h2>{text.resetTitle}</h2><p className="lede">{text.resetLead}</p></div>
            <form className="form" onSubmit={submit}>
              {error ? <div className="banner" role="alert">{error}</div> : null}
              <label className="field"><span>{text.newPassword}</span>
                <div className="password-wrap">
                  <input className="input" type={show ? "text" : "password"} required minLength={8} autoComplete="new-password" placeholder={text.passwordPh} value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" onClick={() => setShow((value) => !value)}>{show ? text.hide : text.show}</button>
                </div>
              </label>
              <label className="field"><span>{text.confirmPassword}</span>
                <div className="password-wrap">
                  <input className="input" type={show ? "text" : "password"} required minLength={8} autoComplete="new-password" placeholder={text.passwordPh} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  <button type="button" onClick={() => setShow((value) => !value)}>{show ? text.hide : text.show}</button>
                </div>
              </label>
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                {busy ? <span className="spinner" /> : null}{busy ? text.wait : text.resetCta}
              </button>
            </form>
            <p className="switch-auth"><button type="button" onClick={onLogout}>{copy[lang].signOut}</button></p>
          </div>
        </section>
      </div>
    </div>
  );
};

const Deviation = ({ value, flag }) => {
  if (flag === "gap" || value === null || value === undefined) return <span className="muted" />;
  const number = Number(value);
  const width = `${(Math.min(Math.abs(number), 40) / 40) * 50}%`;
  const tone = Math.abs(number) <= 5 ? "ok" : number < 0 ? "neg" : "pos";
  return (
    <span className="dev">
      <span className="dev-track" aria-hidden="true">
        <span className={`dev-fill ${tone}`} style={{ width }} />
      </span>
      {signed(value)}
    </span>
  );
};

const needsPerson = (line) => line.match === "needs_review" || line.flag === "unit";

const FILTERS = {
  all: () => true,
  under: (line) => line.flag === "under",
  over: (line) => line.flag === "over",
  gap: (line) => line.flag === "gap",
  arithmetic: (line) => line.flag === "arithmetic",
  unmatched: (line) => line.match === "needs_review" && !line.coded && Number(line.confidence) < 0.5,
  wait: needsPerson,
};

const StatusCell = ({ line, text, onGap }) => (
  <div className="status-cell">
    <span className={`tag tag-${line.flag}`}>{text.flags[line.flag]}</span>
    {line.gap ? (
      <div className="pair" role="group" aria-label={text.flags.gap}>
        <button type="button" className={line.included ? "on" : ""} onClick={() => onGap(true)}>{text.required}</button>
        <button type="button" className={!line.included ? "on" : ""} onClick={() => onGap(false)}>{text.notNeeded}</button>
      </div>
    ) : null}
  </div>
);

// Typed norm search: code or words, in English or Azerbaijani.
const NormSearch = ({ text, lang, value, choices = null, onPick, autoFocus = false }) => {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [asyncResults, setAsyncResults] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const pool = Array.isArray(choices) && choices.length ? choices : (!usingCloudStore() ? listNorms() : []);

  useEffect(() => {
    if (!open || pool.length) return undefined;
    let alive = true;
    Promise.resolve(searchNorms(query, 8))
      .then((list) => { if (alive && Array.isArray(list)) setAsyncResults(list); })
      .catch(() => { if (alive) setAsyncResults([]); });
    return () => { alive = false; };
  }, [open, query, pool.length]);

  const localResults = (() => {
    if (!open || !pool.length) return [];
    const q = String(query || "").trim().toLowerCase();
    if (!q) return pool.slice(0, 8);
    const words = q.split(/\s+/).filter(Boolean);
    return pool
      .map((norm) => {
        const hay = `${norm.code || ""} ${norm.name_en || ""} ${norm.name_az || ""} ${norm.section_en || ""} ${norm.section_az || ""}`.toLowerCase();
        const codeHit = String(norm.code || "").toLowerCase().startsWith(q) ? 10 : 0;
        const hits = words.filter((word) => hay.includes(word)).length;
        return { norm, score: codeHit + hits };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((item) => item.norm);
  })();

  const results = pool.length ? localResults : asyncResults;
  const chosen = value
    ? (pool.find((norm) => norm.code === value)
      || asyncResults.find((norm) => norm.code === value)
      || listNorms().find((norm) => norm.code === value))
    : null;
  const label = (norm) => `${norm.code} — ${lang === "az" ? norm.name_az : norm.name_en}`;
  const pickNorm = (code) => {
    onPick(code);
    setOpen(false);
    setQuery("");
    setActiveIdx(0);
  };

  return (
    <div className="norm-search">
      <Search size={14} />
      <input
        value={open ? query : (chosen ? label(chosen) : (value || ""))}
        placeholder={text.searchNorm}
        autoFocus={autoFocus}
        onFocus={() => { setQuery(""); setActiveIdx(0); setOpen(true); }}
        onBlur={() => window.setTimeout(() => setOpen(false), 160)}
        onChange={(event) => { setQuery(event.target.value); setActiveIdx(0); }}
        onKeyDown={(event) => {
          if (!open) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (event.key === "Enter" && results[activeIdx]) {
            event.preventDefault();
            pickNorm(results[activeIdx].code);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
          }
        }}
        aria-label={text.searchNorm}
      />
      {open && query ? (
        <button type="button" className="norm-clear" aria-label={text.dismiss} onMouseDown={(event) => { event.preventDefault(); setQuery(""); setActiveIdx(0); }}>
          <X size={13} />
        </button>
      ) : null}
      {open ? (
        <ul className="norm-results" role="listbox">
          {results.length ? results.map((norm, idx) => (
            <li key={norm.code}>
              <button
                type="button"
                className={idx === activeIdx ? "active" : ""}
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseDown={(event) => { event.preventDefault(); pickNorm(norm.code); }}
              >
                <span className="code">{norm.code}</span>
                <b>{lang === "az" ? norm.name_az : norm.name_en}</b>
                <small>{norm.unit}</small>
              </button>
            </li>
          )) : <li className="norm-empty">{text.noNorm}</li>}
        </ul>
      ) : null}
    </div>
  );
};

// Match a line: pick a norm, or type a reference price with a reason.
const MatchFix = ({ line, text, lang, code, choices = null, onCode, onConfirm, onManual, onCancel = null, busy = false }) => {
  const [manual, setManual] = useState(false);
  const [price, setPrice] = useState("");
  const [reason, setReason] = useState("");
  const parsedPrice = Number(String(price).replace(",", "."));
  const ready = price !== "" && Number.isFinite(parsedPrice) && parsedPrice >= 0 && reason.trim().length > 0;
  const conf = Number(line.confidence);
  const pct = conf > 0 && conf <= 1 ? Math.round(conf * 100) : null;
  const band = conf >= 0.75 ? "hi" : conf >= 0.4 ? "mid" : "lo";
  return (
    <div className={`match-fix ai-fix b-${band}`}>
      <div className="ai-head">
        <span className="ai-badge"><Sparkles size={12} strokeWidth={2.2} /> {text.aiSuggestion}</span>
        <div className="ai-head-right">
          {!manual && pct != null ? <b className={`ai-conf c-${band}`}>{text.aiConfidence(pct)}</b> : null}
          {onCancel ? (
            <button type="button" className="icon-close" aria-label={text.mapCancel} onClick={onCancel}><X size={14} /></button>
          ) : null}
        </div>
      </div>
      <p className="ai-hint">{manual ? text.manualHint : text.confirmHint}</p>
      {!manual && line.ai_rationale ? <p className="ai-why">{line.ai_rationale}</p> : null}
      {manual ? (
        <form
          className="manual-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !busy) onManual(parsedPrice, reason.trim());
          }}
        >
          <input className="price-input" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder={text.manualPrice(line.unit)} aria-label={text.manualPrice(line.unit)} />
          <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder={text.manualReason} aria-label={text.manualReason} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || busy}><Check size={14} /> {text.save}</button>
        </form>
      ) : (
        <div className="ai-pick-row">
          <NormSearch text={text} lang={lang} value={code} choices={choices} onPick={onCode} />
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !code} onClick={onConfirm}><Check size={14} /> {text.confirm}</button>
        </div>
      )}
      <button type="button" className="link-btn small" onClick={() => setManual((v) => !v)}>{manual ? text.useNorm : text.enterPrice}</button>
    </div>
  );
};

// Correct quantity, unit or contractor price. The file's values stay on record.
const LineEditor = ({ line, text, onSave, onCancel, busy = false }) => {
  const [qty, setQty] = useState(String(line.qty ?? ""));
  const [unit, setUnit] = useState(String(line.unit ?? ""));
  const [rate, setRate] = useState(line.contractor_rate ?? "");
  const num = (v) => String(v).trim().replace(",", ".");
  const parsedQty = Number(num(qty));
  const parsedRate = String(rate).trim() === "" ? null : Number(num(rate));
  const valid = Number.isFinite(parsedQty) && parsedQty > 0 && (parsedRate === null || (Number.isFinite(parsedRate) && parsedRate >= 0));
  return (
    <form
      className="line-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !busy) onSave({ qty: parsedQty, unit: unit.trim(), contractor_rate: parsedRate });
      }}
    >
      <div className="line-editor-fields">
        <label><span>{text.qty}</span><input inputMode="decimal" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
        <label><span>{text.unit}</span><input value={unit} onChange={(event) => setUnit(event.target.value)} /></label>
        <label><span>{text.theirRate}</span><input inputMode="decimal" value={rate} placeholder={text.noPrice} onChange={(event) => setRate(event.target.value)} /></label>
      </div>
      <div className="line-editor-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>{text.mapCancel}</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!valid || busy}><Check size={14} /> {text.save}</button>
      </div>
    </form>
  );
};

// A line the contractor left out.
const AddLineForm = ({ text, lang, initial, onAdd, onCancel }) => {
  const [name, setName] = useState(initial?.name || "");
  const [code, setCode] = useState(initial?.code || "");
  const [unit, setUnit] = useState(initial?.unit || "");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [manual, setManual] = useState(false);
  const [refPrice, setRefPrice] = useState("");
  const num = (v) => String(v).replace(",", ".");
  const ready = name.trim() && Number(num(qty)) > 0 && (manual ? Number.isFinite(Number(num(refPrice))) && refPrice !== "" : Boolean(code));
  return (
    <section className="add-line">
      <h3>{text.addLineTitle}</h3>
      <p>{text.addLineLead}</p>
      <div className="add-grid">
        <label className="wide"><span>{text.work}</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder={text.addLineName} /></label>
        <label className="wide">
          <span>{manual ? text.manualPrice(unit || text.unit.toLowerCase()) : text.suggested}</span>
          {manual
            ? <input inputMode="decimal" value={refPrice} onChange={(event) => setRefPrice(event.target.value)} />
            : <NormSearch text={text} lang={lang} value={code} onPick={(picked) => { setCode(picked); const norm = listNorms().find((n) => n.code === picked); if (norm && !unit) setUnit(norm.unit); if (norm && !name) setName(lang === "az" ? norm.name_az : norm.name_en); }} />}
        </label>
        <label><span>{text.unit}</span><input value={unit} onChange={(event) => setUnit(event.target.value)} /></label>
        <label><span>{text.qty}</span><input inputMode="decimal" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
        <label><span>{text.theirRate}</span><input inputMode="decimal" value={rate} placeholder={text.noPrice} onChange={(event) => setRate(event.target.value)} /></label>
      </div>
      <div className="add-actions">
        <button type="button" className="link-btn small" onClick={() => setManual((v) => !v)}>{manual ? text.useNorm : text.enterPrice}</button>
        <span className="grow" />
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{text.mapCancel}</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!ready}
          onClick={() => onAdd({ name, code: manual ? "" : code, unit, qty: num(qty), contractor_rate: rate === "" ? null : num(rate), manual_rate: manual ? num(refPrice) : null })}
        >
          <Plus size={15} /> {text.addLine}
        </button>
      </div>
    </section>
  );
};

// Confirm every suggestion, after seeing how confident they are.
const ConfirmAllDialog = ({ review, text, onConfirm, onClose }) => {
  const waiting = review.lines.filter((line) => line.match === "needs_review");
  const clash = waiting.filter((line) => line.unit_clash).length;
  const usable = waiting.filter((line) => !line.unit_clash);
  const band = (min, max) => usable.filter((line) => Number(line.confidence) >= min && Number(line.confidence) < max).length;
  const rows = [
    { key: "high", label: text.bandHigh, n: band(0.6, 2) },
    { key: "mid", label: text.bandMid, n: band(0.3, 0.6) },
    { key: "low", label: text.bandLow, n: band(-1, 0.3) },
  ];
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={text.confirmAllTitle}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="confirm-dialog">
        <h2>{text.confirmAllTitle}</h2>
        <p>{text.confirmAllLead}</p>
        <ul className="bands">
          {rows.map((row) => (
            <li key={row.key} className={`b-${row.key}`}><i /><span>{row.label}</span><b>{row.n}</b></li>
          ))}
        </ul>
        {clash ? <p className="warn-line">{text.confirmAllClash(clash)}</p> : null}
        {rows[2].n ? <p className="warn-line">{text.confirmAllLow(rows[2].n)}</p> : null}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{text.mapCancel}</button>
          <button type="button" className="btn btn-primary" disabled={!usable.length} onClick={onConfirm}><Check size={15} /> {text.confirmAllGo(usable.length)}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

const MAP_FIELDS = ["work", "unit", "qty", "rate", "rateMaterial", "rateLabour", "amount", "code"];

const ReadingCard = ({ review, text, onAdjust }) => {
  const r = review.reading;
  if (!r) return null;
  if (!Array.isArray(r.sheets)) {
    return (
      <section className="reading-card t-info">
        <span className="reading-icon"><FileText size={16} /></span>
        <div className="reading-copy">
          <b>{text.readTitle}</b>
          <span>{text.readSummary(r.lines || 0, 1, Number(r.sheets) || 1)}.</span>
        </div>
        {review.can_remap && onAdjust ? <button type="button" className="btn btn-ghost" onClick={onAdjust}>{text.adjustColumns}</button> : null}
      </section>
    );
  }
  const used = r.sheets.filter((sheet) => sheet.included);
  const matched = used.filter((sheet) => sheet.status === "match").length;
  const stated = used.map((sheet) => sheet.largestStated).filter((v) => v != null);
  const message = r.status === "match" ? text.readMatch
    : r.status === "partial" ? text.readPartial(matched, used.length)
      : r.status === "mismatch" ? text.readMismatch(money(Math.max(...stated)))
        : text.readUnknown;
  const tone = r.status === "match" ? "ok" : r.status === "mismatch" ? "warn" : "info";
  return (
    <section className={`reading-card t-${tone}`}>
      <span className="reading-icon">{tone === "ok" ? <Check size={16} strokeWidth={3} /> : tone === "warn" ? <CircleHelp size={16} /> : <FileText size={16} />}</span>
      <div className="reading-copy">
        <b>{text.readTitle}</b>
        <span>{text.readSummary(r.lines, used.length, r.sheets.length)}. {text.readLines} <Amount value={r.linesTotal} />{r.charges ? <>, {text.readCharges.toLowerCase()} <Amount value={r.charges} /></> : null}.</span>
        <small>{message}</small>
      </div>
      {review.can_remap && onAdjust ? (
        <button type="button" className="btn btn-ghost" onClick={onAdjust}>{text.adjustColumns}</button>
      ) : null}
    </section>
  );
};

// Excel stores 125002.096 as 125002.09600000001; show it the way the analyst typed it.
const previewCell = (value) => {
  const text = String(value ?? "");
  return /^-?\d+\.\d{5,}$/.test(text.trim()) ? String(Math.round(Number(text) * 1e4) / 1e4) : text.slice(0, 60);
};

const invert = (headerMap) => Object.fromEntries(Object.entries(headerMap || {}).map(([field, column]) => [column, field]));

const MappingModal = ({ text, filename, inspection, failed, onApply, onClose }) => {
  const [active, setActive] = useState(() => Math.max(0, inspection.sheets.findIndex((sheet) => sheet.included)));
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState(() => {
    const initial = inspection.sheets.map((sheet) => ({
      included: sheet.included,
      headerAt: sheet.headerAt,
      headerMap: { ...(sheet.headerMap || {}) },
    }));
    // A file that read nothing has every sheet excluded; start from its largest sheet instead.
    if (!initial.some((item) => item.included) && initial.length) {
      const largest = inspection.sheets.reduce((best, sheet, index) => (sheet.table.length > inspection.sheets[best].table.length ? index : best), 0);
      initial[largest].included = true;
    }
    return initial;
  });
  const sheet = inspection.sheets[active];
  const current = config[active];
  const update = (patch) => setConfig((all) => all.map((item, index) => (index === active ? { ...item, ...patch } : item)));

  const stats = config.map((item, index) => {
    if (!item.included) return { lines: 0, total: 0 };
    const { lines } = parseSheet(inspection.sheets[index].table, { headerAt: item.headerAt, headerMap: item.headerMap });
    return { lines: lines.length, total: lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) };
  });
  const totalLines = stats.reduce((sum, item) => sum + item.lines, 0);
  const totalAmount = stats.reduce((sum, item) => sum + item.total, 0);
  const valid = config.some((item) => item.included)
    && config.every((item) => !item.included || (item.headerMap.work != null
      && (item.headerMap.rate != null || item.headerMap.amount != null || item.headerMap.rateMaterial != null || item.headerMap.rateLabour != null)));

  const preview = sheet.table.slice(0, 40);
  const width = Math.min(12, Math.max(1, ...preview.map((row) => row.length)));
  const byColumn = invert(current.headerMap);
  const setColumn = (column, field) => {
    const next = Object.fromEntries(Object.entries(current.headerMap).filter(([key, value]) => value !== column && key !== field));
    if (field) next[field] = column;
    // Setting columns on a sheet means the analyst wants it read.
    update({ headerMap: next, included: true });
  };
  const setHeader = (row) => {
    const at = Number(row);
    update({ headerAt: at, headerMap: at >= 0 ? detectColumns(sheet.table[at]) : {}, included: true });
  };

  const apply = async () => {
    setBusy(true);
    const override = { sheets: {} };
    inspection.sheets.forEach((item, index) => {
      const choice = config[index];
      override.sheets[item.name] = { include: choice.included, headerAt: choice.headerAt, headerMap: choice.headerMap };
      if (remember && choice.included && choice.headerAt >= 0) saveLayout(headerSignature(item.table[choice.headerAt]), choice.headerMap);
    });
    try {
      await onApply(override);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return createPortal(
    <div
      className="map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={text.mapTitle}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <div className="map-dialog">
        <header className="map-head">
          <div>
            <h2>{text.mapTitle}</h2>
            <p>{failed ? text.mapFailed : text.mapLead}</p>
            <small className="map-file"><FileText size={13} /> {filename}</small>
          </div>
          <button type="button" className="map-close" aria-label={text.mapCancel} onClick={onClose}><X size={16} /></button>
        </header>

        {inspection.sheets.length > 1 ? (
          <div className="map-tabs" role="tablist">
            {inspection.sheets.map((item, index) => (
              <button key={item.name} type="button" role="tab" aria-selected={index === active} className={`${index === active ? "on" : ""}${config[index].included ? " used" : ""}`} onClick={() => setActive(index)}>
                {config[index].included ? <Check size={12} strokeWidth={3} /> : null}
                {item.name}
                <em>{stats[index].lines}</em>
              </button>
            ))}
          </div>
        ) : null}

        <div className="map-controls">
          <label className="map-check">
            <input type="checkbox" checked={current.included} onChange={(event) => update({ included: event.target.checked })} />
            {text.mapInclude}
          </label>
          <label className="map-select">
            <span>{text.mapHeader}</span>
            <select value={current.headerAt} onChange={(event) => setHeader(event.target.value)}>
              <option value={-1}>{text.mapNoHeader}</option>
              {sheet.table.slice(0, 20).map((row, index) => (
                <option key={index} value={index}>{text.mapRow(index + 1)}: {row.filter((cell) => String(cell).trim()).slice(0, 3).join(" | ").slice(0, 60)}</option>
              ))}
            </select>
          </label>
          <span className="map-live">{text.mapLive(stats[active].lines, money(stats[active].total))}</span>
        </div>

        <div className="map-table-wrap">
          <table className="map-table">
            <thead>
              <tr>
                <th className="map-rownum" />
                {Array.from({ length: width }, (_, column) => (
                  <th key={column}>
                    <select value={byColumn[column] || ""} onChange={(event) => setColumn(column, event.target.value)} className={byColumn[column] ? "set" : ""}>
                      <option value="">{text.mapFields[""]}</option>
                      {MAP_FIELDS.map((field) => <option key={field} value={field}>{text.mapFields[field]}</option>)}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, index) => (
                <tr key={index} className={index === current.headerAt ? "is-header" : index < current.headerAt ? "is-above" : ""}>
                  <td className="map-rownum">{index + 1}</td>
                  {Array.from({ length: width }, (_, column) => (
                    <td key={column} className={byColumn[column] ? "mapped" : ""}>{previewCell(row[column])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="map-foot">
          <label className="map-check">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            {text.mapRemember}
          </label>
          <span className="map-total">{text.mapLive(totalLines, money(totalAmount))}</span>
          {!valid ? <span className="map-need">{text.mapNeed}</span> : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>{text.mapCancel}</button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={apply}>
            {busy ? <span className="spinner" /> : <Check size={15} />} {text.mapApply}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
};

const BULK_MIN = 0.6;

const FileProgress = ({ review, text, waiting, onBulk }) => {
  const bulk = review.lines.filter((line) => line.match === "needs_review" && !line.unit_clash && Number(line.confidence) >= BULK_MIN).length;
  const total = review.lines.length;
  const matched = review.lines.filter((line) => line.match === "confirmed").length;
  const flagged = review.lines.filter((line) => line.flag && line.flag !== "close").length + (review.scope?.length || 0);
  const choice = review.decision?.choice;
  const steps = [
    { label: text.progress[0], value: `${total} ${text.linesRead}`, done: total > 0 },
    { label: text.progress[1], value: `${matched} ${text.matchedOf} ${total}`, done: waiting === 0 },
    { label: text.progress[2], value: `${flagged} ${text.flagged}`, done: waiting === 0 },
    { label: text.progress[3], value: choice ? text.decided[choice] : text.pending, done: Boolean(choice) },
  ];
  const current = steps.findIndex((step) => !step.done);
  const hint = waiting ? text.nextConfirm(waiting) : choice ? text.nextExport : text.nextDecide;
  return (
    <section className="progress-card">
      <ol className="progress">
        {steps.map((step, index) => (
          <li key={step.label} className={step.done ? "done" : index === current ? "now" : ""}>
            <span className="dot">{step.done ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
            <div>
              <b>{step.label}</b>
              <small>{step.value}</small>
            </div>
          </li>
        ))}
      </ol>
      <div className="next-hint">
        <span className="eyebrow">{text.nextStep}</span>
        <span>{hint}</span>
        {waiting && bulk ? (
          <button type="button" className="btn btn-primary bulk-btn" onClick={() => onBulk(BULK_MIN)}>
            <Check size={14} /> {text.bulkConfirm(bulk, Math.round(BULK_MIN * 100))}
          </button>
        ) : null}
      </div>
    </section>
  );
};

const Review = ({ lang, review, setReview }) => {
  const text = copy[lang];
  const [note, setNote] = useState(review.decision?.note || "");
  const [codes, setCodes] = useState({});
  const [focus, setFocus] = useState("all");
  const [mapping, setMapping] = useState(null);
  const [editing, setEditing] = useState("");
  const [rematching, setRematching] = useState("");
  const [adding, setAdding] = useState(null);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const hasOriginal = Boolean(review.has_file || review.can_remap || review.source === "upload");
  const [showDoc, setShowDoc] = useState(() => hasOriginal && (typeof window === "undefined" || window.innerWidth >= 1040));
  const [docExpanded, setDocExpanded] = useState(false);
  const [selectedLineId, setSelectedLineId] = useState(() => review.lines?.[0]?.id || "");
  const [selectSeq, setSelectSeq] = useState(0);
  const rowRefs = useRef({});
  const focusLineInDoc = (lineId) => {
    setShowDoc(true);
    setSelectedLineId(lineId);
    setSelectSeq((n) => n + 1);
  };
  const PAGE = 200;
  const [limit, setLimit] = useState(PAGE);
  const name = (line) => (lang === "az" ? line.name_az : line.name_en);
  const actor = currentUser()?.name || "";
  const section = (line) => (lang === "az" ? line.section_az : line.section_en);
  const waiting = review.lines.filter((line) => line.match === "needs_review").length;
  const cloud = usingCloudStore();
  const apply = async (next) => {
    setActionBusy(true);
    try {
      const value = await next;
      if (value?.snapshot) setReview(value.snapshot);
      else if (value && typeof value === "object") setReview(value);
    } catch (err) {
      toast(err instanceof Error ? err.message : text.apiDown);
    } finally {
      setActionBusy(false);
    }
  };
  const scope = review.scope || [];
  const count = (id) => review.lines.filter(FILTERS[id]).length + (id === "gap" ? scope.length : 0);
  const visible = useMemo(() => review.lines.filter(FILTERS[focus]), [review.lines, focus]);
  const showScope = (focus === "all" || focus === "gap") && scope.length > 0;
  const choice = review.decision?.choice;
  const selectedLine = useMemo(
    () => review.lines.find((line) => line.id === selectedLineId) || visible[0] || null,
    [review.lines, selectedLineId, visible],
  );

  // Keep a valid line selected when filters or lines update
  useEffect(() => {
    if (!selectedLineId && visible[0]) {
      setSelectedLineId(visible[0].id);
    } else if (selectedLineId && !review.lines.some((l) => l.id === selectedLineId)) {
      setSelectedLineId(visible[0]?.id || "");
    }
  }, [review.lines, visible, selectedLineId]);

  // Keyboard ArrowUp / ArrowDown steps through lines and tracks the original-file highlight live
  useEffect(() => {
    if (!showDoc || !visible.length) return undefined;
    const onKey = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable) return;
      if (mapping || confirmingAll || adding) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const idx = visible.findIndex((l) => l.id === (selectedLine?.id || ""));
      const nextIdx = event.key === "ArrowDown"
        ? Math.min(visible.length - 1, idx < 0 ? 0 : idx + 1)
        : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextLine = visible[nextIdx];
      if (!nextLine) return;
      if (nextIdx >= limit) setLimit(nextIdx + PAGE);
      setSelectedLineId(nextLine.id);
      window.setTimeout(() => {
        rowRefs.current[nextLine.id]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 30);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDoc, visible, selectedLine?.id, limit, mapping, confirmingAll, adding]);

  const handleSelectFromViewer = (line) => {
    if (!line) return;
    if (!visible.some((item) => item.id === line.id)) {
      setFocus("all");
    }
    const allIdx = review.lines.findIndex((item) => item.id === line.id);
    if (allIdx >= limit) setLimit(allIdx + PAGE);
    setSelectedLineId(line.id);
    window.setTimeout(() => {
      rowRefs.current[line.id]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  const exportPdf = async () => {
    const { downloadReportPdf } = await import("./engine/reportPdf.js");
    await downloadReportPdf(review, lang);
  };

  return (
    <div className={`page${showDoc ? " page-split" : ""}`}>
      <header className="page-head">
        <div>
          <h1>{lang === "az" ? review.title_az : review.title_en}</h1>
          <p>{review.lines.length} {text.lines}{waiting ? `, ${waiting} ${text.waitingShort}` : ""}, {text.indexShort} × {Number(review.index_factor).toFixed(4)}</p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className={`btn ${showDoc ? "btn-soft-active" : "btn-ghost"}`}
            onClick={() => setShowDoc((v) => !v)}
          >
            <Columns2 size={15} /> {showDoc ? text.docHideBtn : text.docShowBtn}
          </button>
          {review.source === "sample" ? (
            <button type="button" className="btn btn-ghost" onClick={() => apply(resetSample())}>{text.reset}</button>
          ) : null}
          {cloud && waiting ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={aiBusy || actionBusy}
              onClick={async () => {
                setAiBusy(true);
                try {
                  const next = await runAiMatch(review.id);
                  if (next) {
                    setReview(next);
                    toast(text.aiMatchDone);
                  }
                } catch (err) {
                  toast(err instanceof Error ? err.message : text.apiDown);
                } finally {
                  setAiBusy(false);
                }
              }}
            >
              {aiBusy ? <span className="spinner dark" /> : <Sparkles size={15} />}
              {aiBusy ? text.aiMatching : text.runAiMatch}
            </button>
          ) : null}
          {waiting ? (
            <button type="button" className="btn btn-primary" disabled={actionBusy} onClick={() => setConfirmingAll(true)}>
              <Check size={15} /> {text.confirmAllButton}
            </button>
          ) : null}
          <div className="export-group" role="group" aria-label={text.exportLabel}>
            <span className="export-label" aria-hidden="true"><Download size={14} /></span>
            {["xlsx", "csv", "pdf", "docx"].map((fmt) => (
              <button
                key={fmt}
                type="button"
                className={fmt === "pdf" && choice ? "on" : ""}
                onClick={async () => {
                  try {
                    const { downloadReport } = await import("./engine/activeStore.js");
                    await downloadReport(review.id, fmt, lang);
                  } catch {
                    if (fmt === "csv") downloadBlob(`${review.title_en.replace(/\.(csv|txt|xlsx?|xlsm|pdf|docx?)$/i, "")} check.csv`, reportCsv(review.id), "text/csv");
                    else if (fmt === "pdf") exportPdf();
                    else toast(text.apiDown);
                  }
                }}
              >
                {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </header>

      <FileProgress
        review={review}
        text={text}
        waiting={waiting}
        onBulk={async (min) => {
          setActionBusy(true);
          try {
            const result = await confirmMatches(min, review.id, actor);
            if (result?.snapshot) {
              setReview(result.snapshot);
              toast(text.bulkDone(result.count));
            }
          } catch (err) {
            toast(err instanceof Error ? err.message : text.apiDown);
          } finally {
            setActionBusy(false);
          }
        }}
      />

      <ReadingCard
        review={review}
        text={text}
        onAdjust={review.can_remap ? async () => {
          try {
            const inspection = await inspectProject(review.id);
            if (inspection) setMapping({ inspection });
          } catch (err) {
            toast(err instanceof Error ? err.message : text.apiDown);
          }
        } : null}
      />
      {mapping ? (
        <MappingModal
          text={text}
          filename={lang === "az" ? review.title_az : review.title_en}
          inspection={mapping.inspection}
          onClose={() => setMapping(null)}
          onApply={async (override) => {
            try {
              const data = await rereadProject(review.id, override);
              if (data) {
                setReview(data);
                toast(text.remapped);
              }
              setMapping(null);
            } catch (err) {
              toast(err instanceof Error ? err.message : text.errGenericRead);
            }
          }}
        />
      ) : null}

      <section className="score">
        <div className="score-side">
          <TrafficLight light={review.score.light} />
          <div>
            <div className="eyebrow">{text.codeLabel}</div>
            <strong className={`score-code ${codeClass(review.score.light)}`}>{text.light[review.score.light]}</strong>
            <span>{text.lightNote[review.score.light]}</span>
          </div>
        </div>
        <div className="score-copy">
          <div className="eyebrow">{text.sample}</div>
          <h2>{lang === "az" ? review.score.sentence_az : review.score.sentence_en}</h2>
          {waiting ? <p className="wait">{text.waiting}</p> : null}
        </div>
        <div className="metrics">
          <div className="metric"><span>{text.contractor}</span><b><Amount value={review.score.contractor_total} /></b></div>
          <div className="metric"><span>{text.reference}</span><b><Amount value={review.score.reference_total} /></b></div>
          <div className="metric"><span>{text.difference}</span><b className={Number(review.score.deviation_pct) < 0 ? "risk-red" : ""}>{signed(review.score.deviation_pct)}</b></div>
        </div>
      </section>

      <section className="build">
        <div><span>{text.wage}</span><b>{money(review.score.parts?.wage)}</b></div>
        <div><span>{text.machine}</span><b>{money(review.score.parts?.machine)}</b></div>
        <div><span>{text.material}</span><b>{money(review.score.parts?.material)}</b></div>
        <div><span>{text.overhead}</span><b>{money(review.score.parts?.overhead)}</b></div>
        <div><span>{text.profit}</span><b>{money(review.score.parts?.profit)}</b></div>
        {Number(review.score.parts?.other) ? <div><span>{text.otherManual}</span><b>{money(review.score.parts?.other)}</b></div> : null}
      </section>

      <div className={`review-split${showDoc ? " is-open" : ""}${docExpanded ? " is-expanded" : ""}`}>
        <div className="table-card wide review-table-pane">
          <div className="table-head">
            <div className="table-head-title">
              <h2>{text.lineItems}</h2>
              {showDoc ? <span className="sync-hint">{text.docSyncHint}</span> : null}
            </div>
            <div className="seg block wrap filters">
            {[
              ["all", text.focusAll],
              ["under", text.issues.under],
              ["over", text.issues.over],
              ["gap", text.flags.gap],
              ["arithmetic", text.issues.arithmetic],
              ["unmatched", text.focusUnmatched],
              ["wait", text.focusWait],
            ].map(([id, label]) => {
              const n = count(id);
              if (id !== "all" && !n) return null;
              return (
                <button key={id} type="button" className={focus === id ? "on" : ""} onClick={() => { setFocus(id); setLimit(PAGE); }}>
                  {label} <em>{n}</em>
                </button>
              );
            })}
          </div>
        </div>
        <table className="lines-table">
          <colgroup>
            <col style={{ width: "36%" }} />
            <col style={{ width: "6%" }} />
            <col style={{ width: "8%" }} />
            <col style={{ width: "10%" }} />
            <col style={{ width: "10%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "17%" }} />
          </colgroup>
          <thead>
            <tr>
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
            {visible.slice(0, limit).map((line, index, list) => {
              const previous = list[index - 1];
              const showSection = !previous || previous.section_az !== line.section_az;
              return (
                <Fragment key={line.id}>
                  {showSection ? (
                    <tr className="section">
                      <td colSpan={7}>{section(line)}</td>
                    </tr>
                  ) : null}
                  <tr
                    ref={(el) => {
                      if (el) rowRefs.current[line.id] = el;
                      else delete rowRefs.current[line.id];
                    }}
                    className={`review-row${line.included ? "" : " out"}${line.match === "needs_review" ? " needs" : ""}${selectedLine?.id === line.id ? " is-selected" : ""}`}
                    onClick={(event) => {
                      if (event.target.closest("button, input, textarea, select, a, label")) return;
                      focusLineInDoc(line.id);
                    }}
                  >
                    <td>
                      <div className="row-code-line">
                        <span className="code">{line.code}</span>
                        {line.source_loc?.page ? (
                          <span className="src-badge">{text.docPageShort} {line.source_loc.page}</span>
                        ) : line.source_loc?.row != null ? (
                          <span className="src-badge">{text.docRow} {line.source_loc.row}</span>
                        ) : null}
                      </div>
                      <span className="work-name">{name(line)}</span>
                      {line.desn ? <span className="desn-ref">{line.desn.code}, {line.desn.title}</span> : null}
                      {line.unit_clash ? <span className="desn-ref">{line.unit} / {line.ref_unit}</span> : null}
                      {line.gap ? <span className="row-note">{text.missingRow}</span> : null}
                      {line.manual_rate != null ? (
                        <span className="row-note manual">
                          {text.manualNote(money(line.manual_rate), line.manual_reason)}
                          {!cloud ? (
                            <button type="button" className="link-btn small" onClick={() => apply(clearManualRate(line.id, review.id))}>{text.undo}</button>
                          ) : null}
                        </span>
                      ) : null}
                      {line.original ? (
                        <span className="row-note edited">{text.editedNote(line.edited_by, line.original.qty, line.original.unit, line.original.contractor_rate == null ? text.noPrice : money(line.original.contractor_rate))}</span>
                      ) : null}
                      {line.added_by ? (
                        <span className="row-note added">
                          {text.addedNote(line.added_by)}
                          <button type="button" className="link-btn small" onClick={() => { apply(removeLine(line.id, review.id)); toast(text.lineRemoved); }}>{text.removeProject}</button>
                        </span>
                      ) : null}
                      {line.confirmed_by && !line.added_by ? <span className="row-note ok"><Check size={12} /> {line.confirmed_by}</span> : null}
                      <div className="row-actions-bar">
                        <button
                          type="button"
                          className={`edit-btn${showDoc && selectedLine?.id === line.id ? " on" : ""}`}
                          onClick={() => focusLineInDoc(line.id)}
                          aria-label={text.docJump}
                        >
                          <Eye size={12} /> {text.docJump}
                        </button>
                        <button
                          type="button"
                          className={`edit-btn${editing === line.id ? " on" : ""}`}
                          onClick={() => {
                            if (editing === line.id) setEditing("");
                            else { setEditing(line.id); setRematching(""); }
                          }}
                          aria-label={text.editValues}
                        >
                          <Pencil size={12} /> {text.editValues}
                        </button>
                        {line.match !== "needs_review" ? (
                          <button
                            type="button"
                            className={`edit-btn${rematching === line.id ? " on" : ""}`}
                            onClick={() => {
                              if (rematching === line.id) setRematching("");
                              else { setRematching(line.id); setEditing(""); }
                            }}
                          >
                            <Sparkles size={12} /> {text.changeNorm}
                          </button>
                        ) : null}
                      </div>
                      {editing === line.id ? (
                        <LineEditor
                          line={line}
                          text={text}
                          busy={actionBusy}
                          onCancel={() => setEditing("")}
                          onSave={async (patch) => {
                            await apply(editLine(line.id, patch, review.id, actor));
                            setEditing("");
                            toast(text.lineEdited);
                          }}
                        />
                      ) : null}
                      {(line.match === "needs_review" || rematching === line.id) && editing !== line.id ? (
                        <MatchFix
                          line={line}
                          text={text}
                          lang={lang}
                          code={codes[line.id] || line.code}
                          choices={review.norm_choices}
                          busy={actionBusy}
                          onCancel={line.match !== "needs_review" ? () => setRematching("") : null}
                          onCode={(picked) => setCodes({ ...codes, [line.id]: picked })}
                          onConfirm={async () => {
                            await apply(confirmLine(line.id, codes[line.id] || line.code, review.id, actor));
                            setRematching("");
                            toast(text.toastConfirmed);
                          }}
                          onManual={async (price, reason) => {
                            await apply(setManualRate(line.id, price, reason, review.id, actor));
                            setRematching("");
                            toast(text.manualSaved);
                          }}
                        />
                      ) : null}
                    </td>
                    <td>{line.unit}</td>
                    <td className="num">{line.qty}</td>
                    <td className="num">{line.gap ? <span className="muted">0.00</span> : money(line.contractor_rate)}</td>
                    <td className="num">{money(line.reference_rate)}</td>
                    <td className="num"><Deviation value={line.deviation_pct} flag={line.flag} /></td>
                    <td><StatusCell line={line} text={text} onGap={(required) => apply(setGap(line.id, required, review.id))} /></td>
                  </tr>
                </Fragment>
              );
            })}
            {showScope ? (
              <>
                <tr className="section">
                  <td colSpan={7}>{text.scopeTitle}</td>
                </tr>
                {scope.map((item) => (
                  <tr key={`scope-${item.code}`} className="scope-row">
                    <td>
                      <span className="code">{item.code}</span>
                      <span className="work-name">{lang === "az" ? item.name_az : item.name_en}</span>
                      <span className="row-note">{text.scopeRow}</span>
                      {!cloud ? (
                        <button type="button" className="link-btn small" onClick={() => setAdding({ name: lang === "az" ? item.name_az : item.name_en, code: item.code, unit: item.unit })}><Plus size={12} /> {text.addAsMissing}</button>
                      ) : null}
                    </td>
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td><div className="status-cell"><span className="tag tag-gap">{text.flags.gap}</span></div></td>
                  </tr>
                ))}
              </>
            ) : null}
            {!visible.length && !showScope ? (
              <tr><td colSpan={7} className="empty-row">{text.noLines}</td></tr>
            ) : null}
          </tbody>
        </table>
        {!cloud ? (
          <div className="add-line-bar">
            <button type="button" className="btn btn-ghost" onClick={() => setAdding({})}><Plus size={15} /> {text.addLineTitle}</button>
          </div>
        ) : null}
        {adding && !cloud ? (
          <AddLineForm
            text={text}
            lang={lang}
            initial={adding}
            onCancel={() => setAdding(null)}
            onAdd={async (fields) => {
              try {
                const next = await addLine(fields, review.id, actor);
                if (next) {
                  setReview(next);
                  setAdding(null);
                  toast(text.lineAdded);
                }
              } catch (err) {
                toast(err instanceof Error ? err.message : text.apiDown);
              }
            }}
          />
        ) : null}
        {confirmingAll ? (
          <ConfirmAllDialog
            review={review}
            text={text}
            onClose={() => setConfirmingAll(false)}
            onConfirm={async () => {
              setActionBusy(true);
              try {
                const result = await confirmAll(review.id, actor);
                if (result?.snapshot) {
                  setReview(result.snapshot);
                  toast(text.bulkDone(result.count));
                }
              } catch (err) {
                toast(err instanceof Error ? err.message : text.apiDown);
              } finally {
                setActionBusy(false);
                setConfirmingAll(false);
              }
            }}
          />
        ) : null}
        {visible.length > limit ? (
          <div className="show-more">
            <span>{text.showingOf(limit, visible.length)}</span>
            <button type="button" className="btn btn-ghost" onClick={() => setLimit((n) => n + PAGE)}>{text.showMore(Math.min(PAGE, visible.length - limit))}</button>
            <button type="button" className="link-btn" onClick={() => setLimit(visible.length)}>{text.showAll}</button>
          </div>
        ) : null}
        </div>
        {showDoc ? (
          <OriginalFileViewer
            key={review.id}
            review={review}
            selectedLine={selectedLine}
            selectSeq={selectSeq}
            onSelectLine={handleSelectFromViewer}
            onClose={() => { setShowDoc(false); setDocExpanded(false); }}
            expanded={docExpanded}
            onToggleExpand={() => setDocExpanded((v) => !v)}
            text={text}
          />
        ) : null}
      </div>

      <section className="decision">
        <div className="decision-copy">
          <h2>{text.decisionTitle}</h2>
          <p>{text.decisionNote}</p>
          {review.decision ? (
            <p className="saved">
              <Check size={14} /> {text.decided[review.decision.choice] || review.decision.choice}
              {review.decision.by ? `, ${review.decision.by}` : ""}
              {review.decision.at ? `, ${formatDate(review.decision.at, lang, { time: true })}` : ""}
            </p>
          ) : null}
        </div>
        <div className="decision-form">
          <label htmlFor="note">{text.note}</label>
          <textarea id="note" rows={2} value={note} placeholder={text.notePh} onChange={(event) => setNote(event.target.value)} />
          {waiting ? <p className="warn-line">{text.unconfirmedWarn(waiting)}</p> : null}
          <div className="decision-buttons">
            <button type="button" className={`choice c-accept${choice === "accept" ? " on" : ""}`} onClick={() => { apply(decide("accept", note, review.id, actor)); toast(text.toastDecided); }}>
              <Check size={15} /> {text.accept}
            </button>
            <button type="button" className={`choice c-query${choice === "query" ? " on" : ""}`} onClick={() => { apply(decide("query", note, review.id, actor)); toast(text.toastDecided); }}>
              <MessageSquare size={15} /> {text.query}
            </button>
            <button type="button" className={`choice c-reject${choice === "reject" ? " on" : ""}`} onClick={() => { apply(decide("reject", note, review.id, actor)); toast(text.toastDecided); }}>
              <Ban size={15} /> {text.reject}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

const fileKind = (item) => {
  const name = String(item.title_en || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : "";
  if (["csv", "xlsx", "xls", "pdf", "docx", "txt"].includes(ext)) return ext === "xls" ? "xlsx" : ext;
  return "set";
};

const KindBadge = ({ item }) => {
  const kind = fileKind(item);
  return <span className={`kind-badge k-${kind}`}>{kind === "set" ? "FHN" : kind.toUpperCase()}</span>;
};

const DecisionPill = ({ choice, text }) => (
  <span className={`decision-pill d-${choice || "none"}`}>{text.decided[choice] || text.decided.none}</span>
);

const Tenders = ({ lang, review, onOpen, onUpload, onRemove, onClear }) => {
  const text = copy[lang];
  const cloud = usingCloudStore();
  const [reading, setReading] = useState(false);
  const [readingName, setReadingName] = useState("");
  const [fileError, setFileError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState("");
  const [mapping, setMapping] = useState(null);
  const fileRef = useRef(null);
  const projects = review.projects || [];
  const uploads = projects.filter((item) => item.source === "upload").length;
  const openCount = projects.filter((item) => !item.decision).length;
  const q = query.trim().toLowerCase();
  const shown = projects.filter((item) => {
    if (filter === "open" && item.decision) return false;
    if (filter === "done" && !item.decision) return false;
    if (q) {
      const hay = `${item.title_en || ""} ${item.title_az || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const takeBytes = async (filename, bytes) => {
    setFileError("");
    setReadingName(filename);
    setReading(true);
    try {
      await onUpload({ filename, bytes });
    } catch (err) {
      setReading(false);
      if (err?.code === "NO_LINES") {
        try {
          const inspection = await inspectBytes(filename, bytes);
          setMapping({ filename, bytes, inspection });
          return;
        } catch {
          // fall through to the message
        }
      }
      setFileError(err instanceof Error ? err.message : "Could not read the file");
    }
  };

  const takeFile = async (file) => {
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await takeBytes(file.name, new Uint8Array(buffer));
  };

  const pick = () => { if (!reading) fileRef.current?.click(); };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{text.nav.projects}</h1>
          <p>{projects.length} {text.journeyFiles}, {openCount} {text.filterOpen.toLowerCase()}</p>
        </div>
        <div className="head-actions">
          {!cloud && uploads ? (
            <button
              type="button"
              className={`btn ${asking === "all" ? "btn-danger" : "btn-ghost"}`}
              onBlur={() => setAsking("")}
              onClick={() => { if (asking === "all") { setAsking(""); onClear(); } else setAsking("all"); }}
            >
              <Trash2 size={15} /> {asking === "all" ? text.removeAsk : text.clearUploads}
            </button>
          ) : null}
        </div>
      </header>
      <input
        ref={fileRef}
        className="file-input"
        type="file"
        accept=".csv,.txt,.xlsx,.xlsm,.xls,.pdf,.docx,text/csv,text/plain,application/pdf"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          takeFile(file);
        }}
      />
      {reading ? createPortal(
        <div className="read-stage" role="status">
          <Brand onDark hint={copy[lang].product} />
          {readingName ? <p className="read-name"><FileText size={14} /> {readingName}</p> : null}
          <ProductPreview pose="read" lang={lang} captions={copy[lang].readingSteps} />
        </div>,
        document.body,
      ) : null}

      {mapping ? (
        <MappingModal
          text={text}
          filename={mapping.filename}
          inspection={mapping.inspection}
          failed
          onClose={() => setMapping(null)}
          onApply={async (override) => {
            setReadingName(mapping.filename);
            setReading(true);
            try {
              await onUpload({ filename: mapping.filename, bytes: mapping.bytes, override });
              setMapping(null);
            } catch (err) {
              setReading(false);
              toast(err instanceof Error ? err.message : text.errGenericRead);
            }
          }}
        />
      ) : null}

      <section className="upload">
        <div
          className={`upload-drop${dragOver ? " is-over" : ""}`}
          role="button"
          tabIndex={0}
          onClick={pick}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(); } }}
          onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            takeFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="upload-art" aria-hidden="true">
            <span className="mini k-xlsx">XLSX</span>
            <span className="mini k-pdf">PDF</span>
            <span className="mini k-csv">CSV</span>
            <span className="upload-arrow"><Upload size={18} /></span>
          </div>
          <strong>{reading ? text.reading : text.dropTitle}</strong>
          <p>{text.dropHelp}</p>
          <span className="btn btn-primary upload-btn"><FileSpreadsheet size={15} /> {text.browse}</span>
          <div className="format-row">
            {text.formats.map((format) => <span key={format}>{format}</span>)}
          </div>
          {fileError ? <div className="banner" role="alert">{fileError}</div> : null}
          <p className="privacy"><Lock size={13} /> {cloud ? text.privacyCloud : text.privacy}</p>
        </div>
        <aside className="upload-help">
          <h2>{text.fileNeeds}</h2>
          <ol className="column-list">
            {text.columns.map((name) => (
              <li key={name}><b>{name}</b></li>
            ))}
          </ol>
          <p className="help-note">{text.fileNeedsNote}</p>
          <div className="template-formats">
            <span>{text.template}</span>
            {["xlsx", "csv", "pdf", "docx"].map((fmt) => (
              <button
                key={fmt}
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  try {
                    const { downloadTemplate } = await import("./engine/activeStore.js");
                    await downloadTemplate(fmt);
                  } catch {
                    if (fmt === "csv") {
                      const link = document.createElement("a");
                      link.href = SAMPLES[0].file;
                      link.download = SAMPLES[0].filename;
                      link.click();
                    } else {
                      toast(text.apiDown);
                    }
                  }
                }}
              >
                <Download size={14} /> {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </aside>
      </section>

      <div className="list-head">
        <div className="seg block wrap">
          {[
            ["all", text.filterAll, projects.length],
            ["open", text.filterOpen, openCount],
            ["done", text.filterDone, projects.length - openCount],
          ].map(([id, label, count]) => (
            <button key={id} type="button" className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>
              {label} <em>{count}</em>
            </button>
          ))}
        </div>
        <div className="norm-filter">
          <Search size={14} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={text.filterProjects}
            aria-label={text.filterProjects}
          />
        </div>
      </div>

      {shown.length ? (
        <div className="project-grid">
          {shown.map((item) => (
            <div className={`card tender-card l-${item.light}`} key={item.id} onMouseLeave={() => { if (asking === item.id) setAsking(""); }}>
              <button type="button" className="tender-open" onClick={() => onOpen(item.id, "review")}>
                <div className="tender-top">
                  <KindBadge item={item} />
                  <div className="tender-name">
                    <h3 title={lang === "az" ? item.title_az : item.title_en}>{lang === "az" ? item.title_az : item.title_en}</h3>
                    <p>{item.lines} {text.lines}{item.waiting ? `, ${item.waiting} ${text.waitingShort}` : ""}</p>
                  </div>
                </div>
                <div className="tender-figure">
                  <div>
                    <strong>{item.deviation_pct == null ? "0.0%" : signed(item.deviation_pct)}</strong>
                    <small>{text.vsReference}</small>
                  </div>
                  <span className={`code-pill ${codeClass(item.light)}`}>{text.light[item.light]} {text.lightNote[item.light]}</span>
                </div>
                <div className="reasons">
                  {[
                    ["under", item.issues?.under],
                    ["arithmetic", item.issues?.arithmetic],
                    ["gap", item.issues?.gap],
                    ["over", item.issues?.over],
                  ].filter(([, n]) => n).map(([key, n]) => (
                    <span key={key} className={`reason r-${key}`}><i />{n} {n === 1 && text.reasonsOne?.[key] ? text.reasonsOne[key] : text.reasons[key]}</span>
                  ))}
                  {!item.issues?.under && !item.issues?.arithmetic && !item.issues?.gap && !item.issues?.over
                    ? <span className="reason r-clean"><i />{text.reasons.clean}</span> : null}
                </div>
                {item.decision ? <div className="tender-foot"><DecisionPill choice={item.decision} text={text} /></div> : null}
              </button>
              <div className="tender-actions">
                <button type="button" onClick={() => onOpen(item.id, "review")}><ShieldCheck size={14} /> {text.nav.review}</button>
                <button type="button" onClick={() => onOpen(item.id, "compare")}><GitCompare size={14} /> {text.nav.compare}</button>
              </div>
              {item.id !== "sample" ? (
                <button
                  type="button"
                  className={`tender-remove${asking === item.id ? " ask" : ""}`}
                  aria-label={text.removeProject}
                  onBlur={() => setAsking("")}
                  onClick={() => { if (asking === item.id) { setAsking(""); onRemove(item.id); } else setAsking(item.id); }}
                >
                  <Trash2 size={14} />{asking === item.id ? <span>{text.removeAsk}</span> : null}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : <div className="empty">{text.noFiles}</div>}
    </div>
  );
};

const Choice = ({ value, options, format, onPick }) => (
  <div className={`seg block n${options.length}`}>
    {options.map((option) => (
      <button key={option} type="button" className={String(value) === String(option) ? "on" : ""} onClick={() => onPick(option)}>
        {format(option)}
      </button>
    ))}
  </div>
);

const IndexPanel = ({ text, prefs, applyPrefs }) => {
  const [rate, setRate] = useState(String(prefs.annualIndex));
  const save = () => {
    applyPrefs({ annualIndex: Number(String(rate).replace(",", ".")) || 0 });
    toast(text.indexSaved);
  };
  const years = prefs.tenderYear - prefs.baseYear;
  return (
    <section id="settings-index" className="card settings-panel">
      <div className="settings-panel-head">
        <div>
          <h2>{text.indexTitle}</h2>
        </div>
        <span className="factor-pill">× {prefs.index.toFixed(4)}</span>
      </div>
      <div className="setting-row">
        <span>{text.baseYear}</span>
        <select className="select" value={prefs.baseYear} onChange={(event) => applyPrefs({ baseYear: Number(event.target.value) })}>
          {BASE_YEARS.map((year) => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>
      <div className="setting-row">
        <span>{text.tenderYear}</span>
        <select className="select" value={prefs.tenderYear} onChange={(event) => applyPrefs({ tenderYear: Number(event.target.value) })}>
          {YEARS.map((year) => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>
      <div className="setting-row">
        <span>{text.annualIndex}</span>
        <form className="rate-input" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <input className="input" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} onBlur={save} aria-label={text.annualIndex} />
          <em>% / {text.perYear}</em>
        </form>
      </div>
      <div className="setting-row">
        <span>{text.indexResult}</span>
        <div className="index-result">
          <b>× {prefs.index.toFixed(4)}</b>
          <small>(1 + {prefs.annualIndex}%) ^ {years}</small>
        </div>
      </div>
      <p className="setting-note">{text.indexNote}</p>
    </section>
  );
};

const SettingsPage = ({ lang, setLang, user, setUser, onLogout, setReview }) => {
  const text = copy[lang];
  const prefs = readPrefs();
  const cloud = usingCloudStore();
  const [name, setName] = useState(user.name);
  const [priceNote, setPriceNote] = useState("");
  const [activeSection, setActiveSection] = useState("account");
  const priceRef = useRef(null);
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "SY";
  const roleLabel = { admin: text.roleAdmin, viewer: text.roleViewer, analyst: text.roleAnalyst }[user.role] || text.roleAnalyst;
  const sections = [
    { id: "account", label: text.account, Icon: User },
    { id: "platform", label: text.platform, Icon: SlidersHorizontal },
    { id: "index", label: text.indexTitle, Icon: TrendingUp },
    { id: "rules", label: text.rulesTitle, Icon: ShieldCheck },
    ...(!cloud ? [{ id: "data", label: text.dataTitle, Icon: Database }] : []),
  ];

  const jumpTo = (id) => {
    setActiveSection(id);
    document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const applyPrefs = async (patch) => {
    savePrefs(patch);
    try {
      const next = await snapshot();
      if (next && typeof next === "object") setReview(next);
    } catch {
      // prefs already persisted locally
    }
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <h1>{text.settingsTitle}</h1>
          <p>{text.settingsLead}</p>
        </div>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={text.settingsTitle}>
          {sections.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={activeSection === id ? "active" : ""}
              onClick={() => jumpTo(id)}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>
        <div className="settings-stack">
          <section id="settings-account" className="card settings-panel">
            <div className="settings-panel-head">
              <div>
                <h2>{text.account}</h2>
                <p>{text.accountLead}</p>
              </div>
            </div>
            <div className="account-top">
              <span className="avatar person">{initials}</span>
              <div>
                <strong>{user.name}</strong>
                <span>{user.email}</span>
              </div>
              <span className="tag">{roleLabel}</span>
              <button type="button" className="btn btn-ghost" onClick={onLogout}><LogOut size={15} /> {text.signOut}</button>
            </div>
            <form
              className="name-row"
              onSubmit={async (event) => {
                event.preventDefault();
                const next = await renameUser(name);
                if (next) { setUser(next); toast(text.toastNamed); }
              }}
            >
              <label>
                <span>{text.displayName}</span>
                <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary">{text.saveName}</button>
            </form>
          </section>
          <section id="settings-platform" className="card settings-panel">
            <div className="settings-panel-head">
              <div>
                <h2>{text.platform}</h2>
                <p>{text.platformLead}</p>
              </div>
            </div>
            <div className="setting-row">
              <span>{text.appearance}</span>
              <Choice
                value={prefs.theme === "dark" ? "dark" : "light"}
                options={THEMES}
                format={(value) => (value === "dark" ? text.themeDark : text.themeLight)}
                onPick={(theme) => applyPrefs({ theme })}
              />
            </div>
            <div className="setting-row">
              <span>{text.language}</span>
              <Choice
                value={lang}
                options={["en", "az"]}
                format={(value) => (value === "az" ? text.azerbaijani : text.english)}
                onPick={setLang}
              />
            </div>
          </section>
          <IndexPanel text={text} prefs={prefs} applyPrefs={applyPrefs} />
          <section id="settings-rules" className="card settings-panel">
            <div className="settings-panel-head">
              <div>
                <h2>{text.rulesTitle}</h2>
                <p>{text.rulesLead}</p>
              </div>
            </div>
            <div className="setting-row">
              <span>{text.underLabel}</span>
              <Choice value={prefs.under} options={UNDERS} format={pct} onPick={(under) => applyPrefs({ under })} />
            </div>
            <div className="setting-row">
              <span>{text.overLabel}</span>
              <Choice value={prefs.over} options={OVERS} format={(value) => `+${value}%`} onPick={(over) => applyPrefs({ over })} />
            </div>
            <div className="setting-row">
              <span>{text.severeLabel}</span>
              <Choice value={prefs.severe} options={SEVERES} format={pct} onPick={(severe) => applyPrefs({ severe })} />
            </div>
            <div className="setting-row">
              <span>{text.issues.arithmetic}</span>
              <Choice value={prefs.redArithmetic} options={[true, false]} format={(value) => (String(value) === "true" ? text.on : text.off)} onPick={(redArithmetic) => applyPrefs({ redArithmetic })} />
            </div>
            <div className="setting-row">
              <span>{text.issues.gap}</span>
              <Choice value={prefs.redGap} options={[true, false]} format={(value) => (String(value) === "true" ? text.on : text.off)} onPick={(redGap) => applyPrefs({ redGap })} />
            </div>
            <div className="setting-row">
              <span>{text.scopeSetting}</span>
              <Choice value={prefs.scopeOn} options={[true, false]} format={(value) => (String(value) === "true" ? text.on : text.off)} onPick={(scopeOn) => applyPrefs({ scopeOn })} />
            </div>
            <div className="setting-row">
              <span>{text.reportSetting}</span>
              <Choice value={prefs.reportLines} options={["all", "flagged"]} format={(value) => (value === "flagged" ? text.reportFlagged : text.reportAll)} onPick={(reportLines) => applyPrefs({ reportLines })} />
            </div>
            <div className="settings-actions">
              <button type="button" className="btn btn-ghost" onClick={() => applyPrefs({
                under: DEFAULT_PREFS.under,
                over: DEFAULT_PREFS.over,
                severe: DEFAULT_PREFS.severe,
                redArithmetic: DEFAULT_PREFS.redArithmetic,
                redGap: DEFAULT_PREFS.redGap,
                scopeOn: DEFAULT_PREFS.scopeOn,
                reportLines: DEFAULT_PREFS.reportLines,
                workType: DEFAULT_PREFS.workType,
              })}>{text.resetRules}</button>
            </div>
          </section>
          {!cloud ? (
            <section id="settings-data" className="card settings-panel">
              <div className="settings-panel-head">
                <div>
                  <h2>{text.dataTitle}</h2>
                  <p>{text.dataLead}</p>
                </div>
              </div>
              <div className="settings-actions data-actions">
                <button type="button" className="btn btn-ghost" onClick={() => priceRef.current?.click()}><Upload size={15} /> {text.loadPrices}{priceNote ? ` (${priceNote})` : ""}</button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={async () => {
                    resetAllNorms();
                    setPriceNote("");
                    const next = await snapshot();
                    if (next && typeof next === "object") setReview(next);
                  }}
                >
                  <Database size={15} /> {text.resetBook}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-ghost-danger"
                  onClick={async () => {
                    const next = await clearUploads();
                    if (next && typeof next === "object") setReview(next);
                  }}
                >
                  <Trash2 size={15} /> {text.clearUploads}
                </button>
                <input
                  ref={priceRef}
                  className="file-input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const count = importNormPrices(await file.text());
                    setPriceNote(String(count));
                    toast(text.toastPrices);
                    const next = await snapshot();
                    if (next && typeof next === "object") setReview(next);
                  }}
                />
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};

const DataNotice = ({ text, cloud = false, onLoaded }) => {
  const pickRef = useRef(null);
  return (
    <section className="data-notice" role="note">
      <div className="data-notice-head">
        <span className="data-notice-icon"><CircleHelp size={18} /></span>
        <div>
          <h2>{text.dataNoticeTitle}</h2>
          <p>{text.dataNoticeLead}</p>
        </div>
      </div>
      <div className="data-notice-cols">
        <div>
          <span className="eyebrow">{text.dataReal}</span>
          <ul className="ticks ok">{text.dataRealList.map((item) => <li key={item}><Check size={13} strokeWidth={3} />{item}</li>)}</ul>
        </div>
        <div>
          <span className="eyebrow">{text.dataNeed}</span>
          <ul className="ticks need">{text.dataNeedList.map((item) => <li key={item}><ArrowRight size={13} strokeWidth={2.5} />{item}</li>)}</ul>
        </div>
      </div>
      <div className="data-notice-foot">
        <code>code, labor, machinist, machine, material</code>
        {cloud ? (
          <span className="meta">{text.cloudBookNote}</span>
        ) : (
          <>
            <button type="button" className="btn btn-primary" onClick={() => pickRef.current?.click()}><Upload size={15} /> {text.loadPrices}</button>
            <input
              ref={pickRef}
              className="file-input"
              type="file"
              accept=".csv,text/csv"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                const count = importNormPrices(await file.text());
                toast(`${text.toastPrices}: ${count}`);
                onLoaded();
              }}
            />
          </>
        )}
      </div>
    </section>
  );
};

const DatabasePage = ({ lang, onChange }) => {
  const text = copy[lang];
  const prefs = readPrefs();
  const cloud = usingCloudStore();
  const [query, setQuery] = useState("");
  const [cloudData, setCloudData] = useState(null);
  const [loading, setLoading] = useState(cloud);

  useEffect(() => {
    if (!cloud) return undefined;
    let alive = true;
    setLoading(true);
    Promise.resolve(listReferencePrices())
      .then((res) => { if (alive && res) setCloudData(res); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [cloud]);

  const baseNorms = cloudData?.prices?.length ? cloudData.prices : listNorms();
  const factor = cloudData?.index_factor ? Number(cloudData.index_factor) : prefs.index;
  const rows = baseNorms.map((norm) => {
    const parts = rateParts(Number(norm.labor || 0), Number(norm.machinist || 0), Number(norm.machine || 0), Number(norm.material || 0), prefs.workType, factor);
    return { ...norm, parts, rate: parts.total };
  });
  const q = query.trim().toLowerCase();
  const filtered = q
    ? rows.filter((row) => `${row.code} ${row.name_en || ""} ${row.name_az || ""} ${row.section_en || ""} ${row.section_az || ""}`.toLowerCase().includes(q))
    : rows;
  const sections = [...new Set(rows.map((row) => row.section_en || "Other"))].map((section) => {
    const items = rows.filter((row) => (row.section_en || "Other") === section);
    const totals = items.reduce((sum, row) => ({
      wage: sum.wage + row.parts.wage,
      machine: sum.machine + row.parts.machine,
      material: sum.material + row.parts.material,
      total: sum.total + row.parts.total,
    }), { wage: 0, machine: 0, material: 0, total: 0 });
    return {
      key: section,
      label: (lang === "az" ? items[0]?.section_az : items[0]?.section_en) || section,
      count: items.length,
      totals,
    };
  });
  const showNotice = !(cloudData?.prices?.length > 0 && cloudData.prices.every((p) => p.is_sample === false));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{text.catalogTitle}</h1>
          <p>{text.sourcesLead}</p>
        </div>
      </header>
      {showNotice ? <DataNotice text={text} cloud={cloud} onLoaded={onChange} /> : null}
      <div className="table-card">
        <div className="table-head">
          <h2>{text.sourcesTitle}</h2>
          <span className="meta">{SOURCES.length}</span>
        </div>
        <div className="source-list">
          {SOURCES.map((source) => (
            <article className="source-card" key={source.id}>
              <span className="source-prio">{source.priority}</span>
              <div>
                <a href={source.href} target="_blank" rel="noreferrer">{lang === "az" ? source.title_az : source.title_en}</a>
                <p className="source-name">{lang === "az" ? source.name_az : source.name_en}</p>
                <p className="source-provides">{lang === "az" ? source.provides_az : source.provides_en}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
      <div className="table-card">
        <div className="table-head">
          <h2>{text.desnTitle}</h2>
        </div>
        <table className="source-table desn-table">
          <tbody>
            {catalogue.map((item) => (
              <tr key={item.code}>
                <td><span className="code">{item.code}</span>{item.title}</td>
                <td>{item.approval}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-card">
        <div className="table-head">
          <h2>ARXKOM</h2>
          <span className="meta">{arxkomSmeta.length}</span>
        </div>
        <div className="source-list">
          {arxkomSmeta.map((item) => (
            <article className="source-card" key={item.href}>
              <span className="source-prio">P0</span>
              <div>
                <a href={item.href} target="_blank" rel="noreferrer">{item.title}</a>
              </div>
            </article>
          ))}
        </div>
      </div>
      <div className="table-card">
        <div className="table-head">
          <h2>{text.wageRates}</h2>
        </div>
        <table className="source-table">
          <thead>
            <tr>
              <th>{text.work}</th>
              <th className="num">{text.overhead}</th>
              <th className="num">{text.profit}</th>
            </tr>
          </thead>
          <tbody>
            {WAGE_RATES.map((row) => (
              <tr key={row.work_en}>
                <td>{lang === "az" ? row.work_az : row.work_en}</td>
                <td className="num">{row.overhead}%</td>
                <td className="num">{row.profit}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card settings-card">
        <div className="table-head bare">
          <h2>{text.sampleBook}</h2>
          <span className="meta">{rows.length} {text.lines}, {cloudData?.price_book || PRICE_BOOK}{loading ? ` · ${text.loading}` : ""}</span>
        </div>
        <div className="mix-legend">
          <span><i style={{ background: "var(--over)" }} />{text.wage}</span>
          <span><i style={{ background: "var(--ref-fill)" }} />{text.machine}</span>
          <span><i style={{ background: "var(--ok)" }} />{text.material}</span>
        </div>
        <div className="pattern-list">
          {sections.map((section) => {
            const base = section.totals.total || 1;
            return (
              <div className="pattern-row" key={section.key}>
                <strong>{section.label}</strong>
                <span className="pattern-track" aria-hidden="true">
                  <i className="wage" style={{ width: `${(section.totals.wage / base) * 100}%` }} />
                  <i className="machine" style={{ width: `${(section.totals.machine / base) * 100}%` }} />
                  <i className="material" style={{ width: `${(section.totals.material / base) * 100}%` }} />
                </span>
                <span>{section.count}</span>
              </div>
            );
          })}
        </div>
      </section>
      <div className="table-card">
        <div className="table-head">
          <h2>{text.sampleBook}</h2>
          <div className="norm-filter">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={text.filterNorms}
              aria-label={text.filterNorms}
            />
          </div>
          <span className="meta">{q ? `${filtered.length} / ${rows.length}` : rows.length}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{text.work}</th>
                <th>{text.unit}</th>
                <th className="num">{text.wage}</th>
                <th className="num">{text.machine}</th>
                <th className="num">{text.material}</th>
                <th className="num">{text.refRate}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.code}>
                  <td>
                    <span className="code">{row.code}</span>
                    <span className="work-name">{lang === "az" ? row.name_az : row.name_en}</span>
                  </td>
                  <td>{row.unit}</td>
                  <td className="num">{money(row.parts.wage)}</td>
                  <td className="num">{money(row.parts.machine)}</td>
                  <td className="num">{money(row.parts.material)}</td>
                  <td className="num">{money(row.rate)}</td>
                </tr>
              ))}
              {filtered.length === 0 ? <tr><td colSpan={6} className="empty-row">{text.noNorm}</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const ReportsPage = ({ lang, review, onOpen, onGo }) => {
  const text = copy[lang];
  const projects = useMemo(
    () => [...(review.projects || [])].sort((a, b) => (Number(a.deviation_pct) || 0) - (Number(b.deviation_pct) || 0)),
    [review.projects],
  );
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "decided" | "pending" | "red" | "amber" | "green"
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(() => (typeof window === "undefined" || window.innerWidth >= 1080 ? (projects[0]?.id || "") : ""));
  const [expanded, setExpanded] = useState(false);
  const cloud = usingCloudStore();

  const counts = useMemo(() => ({
    all: projects.length,
    decided: projects.filter((p) => p.decision).length,
    pending: projects.filter((p) => !p.decision).length,
    red: projects.filter((p) => p.light === "red").length,
    amber: projects.filter((p) => p.light === "amber").length,
    green: projects.filter((p) => p.light === "green").length,
  }), [projects]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((item) => {
      if (filter === "decided" && !item.decision) return false;
      if (filter === "pending" && item.decision) return false;
      if ((filter === "red" || filter === "amber" || filter === "green") && item.light !== filter) return false;
      if (q) {
        const hay = `${item.title_en || ""} ${item.title_az || ""} ${item.decision || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, filter, query]);

  useEffect(() => {
    if (selectedId && !projects.some((p) => p.id === selectedId)) {
      setSelectedId(projects[0]?.id || "");
    }
  }, [projects, selectedId]);

  const selectedItem = useMemo(
    () => projects.find((p) => p.id === selectedId) || null,
    [projects, selectedId],
  );

  const download = async (item, fmt) => {
    const key = `${item.id}:${fmt}`;
    setBusy(key);
    try {
      if (cloud) {
        const { downloadReport } = await import("./engine/activeStore.js");
        await downloadReport(item.id, fmt, lang);
      } else if (fmt === "csv") {
        const base = String(item.title_en || "estimate").replace(/\.(csv|txt|xlsx?|xlsm|pdf|docx?)$/i, "");
        downloadBlob(`${base} check.csv`, reportCsv(item.id), "text/csv;charset=utf-8");
      } else if (fmt === "pdf") {
        const snap = await openProject(item.id);
        if (snap) {
          const { downloadReportPdf } = await import("./engine/reportPdf.js");
          await downloadReportPdf(snap, lang);
        }
      } else {
        toast(text.apiDown);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : text.apiDown);
    } finally {
      setBusy((current) => (current === key ? "" : current));
    }
  };

  const exportPortfolioCsv = () => {
    const headers = ["file", "risk_code", "lines", "waiting", "contractor_total", "reference_total", "deviation_pct", "decision"];
    const rows = shown.map((item) => [
      lang === "az" ? item.title_az : item.title_en,
      text.light[item.light || "amber"] || "",
      item.lines ?? 0,
      item.waiting ?? 0,
      item.contractor_total ?? "",
      item.reference_total ?? "",
      item.deviation_pct ?? "",
      item.decision || "pending",
    ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
    downloadBlob("portfolio-reports.csv", [headers.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
    toast(text.reportsPortfolioExported);
  };

  return (
    <div className={`page${selectedId ? " page-split" : ""}`}>
      <header className="page-head">
        <div>
          <h1>{text.nav.reports}</h1>
          <p>{text.reportsLead}</p>
        </div>
        <div className="head-actions">
          {shown.length ? (
            <button type="button" className="btn btn-ghost" onClick={exportPortfolioCsv}>
              <Download size={14} /> {text.reportsExportPortfolio}
            </button>
          ) : null}
        </div>
      </header>
      {!projects.length ? (
        <div className="empty-card">
          <ClipboardCheck size={28} />
          <h2>{text.reportsEmpty}</h2>
          {onGo ? (
            <button type="button" className="btn btn-primary" onClick={() => onGo("projects")}>
              <Upload size={15} /> {text.upload}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <section className="stats dash-kpis">
            <div className="stat"><span>{text.filterAll}</span><strong>{counts.all}</strong></div>
            <div className="stat"><span>{text.filterDone}</span><strong className="risk-green">{counts.decided}</strong></div>
            <div className="stat"><span>{text.filterOpen}</span><strong>{counts.pending}</strong></div>
            <div className="stat"><span>{text.light.red} · {text.lightNote.red}</span><strong className="risk-red">{counts.red}</strong></div>
          </section>

          <div className="filter-bar">
            <div className="seg block wrap">
              {[
                ["all", text.filterAll, counts.all],
                ["decided", text.filterDone, counts.decided],
                ["pending", text.filterOpen, counts.pending],
                ["red", text.light.red, counts.red],
                ["amber", text.light.amber, counts.amber],
                ["green", text.light.green, counts.green],
              ].map(([id, label, n]) => (
                <button key={id} type="button" className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>
                  {label} <em>{n}</em>
                </button>
              ))}
            </div>
            <div className="norm-filter">
              <Search size={14} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={text.filterProjects}
                aria-label={text.filterProjects}
              />
            </div>
          </div>

          <div className={`reports-split${selectedId ? " is-open" : ""}${expanded ? " is-expanded" : ""}`}>
            <div className="reports-list-pane">
              {shown.length ? (
                <div className="report-list">
                  {shown.map((item) => {
                    const title = lang === "az" ? item.title_az : item.title_en;
                    const decision = item.decision ? (text.decided[item.decision] || item.decision) : text.reportsNone;
                    const isSelected = selectedId === item.id;
                    return (
                      <article
                        className={`report-card l-${item.light || "amber"}${isSelected ? " is-selected" : ""}`}
                        key={item.id}
                        onClick={(event) => {
                          if (event.target.closest("button, a, input")) return;
                          setSelectedId(item.id);
                        }}
                      >
                        <div className="report-card-main">
                          <div className="report-card-title">
                            <KindBadge item={item} />
                            <CodeMark light={item.light || "amber"} text={text} />
                            <strong title={title}>{title}</strong>
                          </div>
                          <div className="report-meta">
                            <span>{item.lines || 0} {text.lines}{item.waiting ? ` · ${item.waiting} ${text.waitingShort}` : ""}</span>
                            {item.contractor_total != null ? (
                              <span>{text.contractor}: <b><Amount value={item.contractor_total} /></b></span>
                            ) : null}
                            <span className={Number(item.deviation_pct) < 0 ? "risk-red" : ""}>{signed(item.deviation_pct)}</span>
                            <span>{text.reportsDecision}: <b>{decision}</b></span>
                          </div>
                        </div>
                        <div className="report-card-actions">
                          <button
                            type="button"
                            className={`btn btn-sm ${isSelected ? "btn-soft-active" : "btn-ghost"}`}
                            onClick={() => setSelectedId(item.id)}
                          >
                            <Eye size={14} /> {text.reportPreviewBtn}
                          </button>
                          <div className="export-group" role="group" aria-label={text.exportLabel}>
                            <span className="export-label" aria-hidden="true"><Download size={14} /></span>
                            {["pdf", "xlsx", "docx", "csv"].map((fmt) => (
                              <button key={fmt} type="button" disabled={busy === `${item.id}:${fmt}`} onClick={() => download(item, fmt)}>
                                {busy === `${item.id}:${fmt}` ? "…" : fmt.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : <div className="empty">{text.noFiles}</div>}
            </div>

            {selectedId ? (
              <ReportPreviewPane
                key={`${selectedId}-${lang}`}
                projectId={selectedId}
                summaryItem={selectedItem}
                currentReview={review}
                lang={lang}
                onOpenReview={onOpen}
                onDownload={download}
                busyKey={busy}
                expanded={expanded}
                onToggleExpand={() => setExpanded((v) => !v)}
                onClose={() => { setSelectedId(""); setExpanded(false); }}
              />
            ) : null}
          </div>
        </>
      )}
    </div>
  );
};

const ComparePage = ({ lang, review, focusId = null, onOpen, onGo }) => {
  const text = copy[lang];
  const [loading, setLoading] = useState(() => usingCloudStore());
  const [board, setBoard] = useState(() => {
    const syncBoard = !usingCloudStore() ? compareBoard() : null;
    return syncBoard && Array.isArray(syncBoard.rows) ? syncBoard : { files: [], rows: [] };
  });
  const [selectedIds, setSelectedIds] = useState([]);
  const [mode, setMode] = useState("shared"); // "shared" | "all" | "spread"
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.resolve(compareBoard())
      .then((loaded) => {
        if (!alive) return;
        const safe = loaded && Array.isArray(loaded.rows) ? loaded : { files: [], rows: [] };
        setBoard(safe);
        setSelectedIds((prev) => {
          const valid = prev.filter((id) => safe.files.some((f) => f.id === id));
          if (focusId && safe.files.some((f) => f.id === focusId)) {
            const others = safe.files.map((f) => f.id).filter((id) => id !== focusId).slice(0, 3);
            return [focusId, ...others];
          }
          if (valid.length >= 2) return valid;
          return safe.files.slice(0, Math.min(4, safe.files.length)).map((f) => f.id);
        });
        setLoading(false);
      })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [review?.id, focusId]);

  const files = board.files || [];
  const pickedFiles = useMemo(() => {
    const set = new Set(selectedIds);
    const list = files.filter((f) => set.has(f.id));
    return list.length ? list : files.slice(0, Math.min(4, files.length));
  }, [files, selectedIds]);

  const toggleFile = (id) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) return prev;
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 5) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  // Compute matrix rows specifically across pickedFiles
  const matrixRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (board.rows || [])
      .map((row) => {
        const offers = {};
        const rates = [];
        pickedFiles.forEach((f) => {
          const offer = row.offers?.[f.id];
          if (offer) {
            offers[f.id] = offer;
            if (offer.rate != null) rates.push(offer.rate);
          }
        });
        const count = Object.keys(offers).length;
        const lowest = rates.length ? Math.min(...rates) : null;
        const highest = rates.length ? Math.max(...rates) : null;
        const spread = rates.length > 1 && row.reference_rate
          ? Number((((highest - lowest) / row.reference_rate) * 100).toFixed(1))
          : null;
        return { ...row, offers, count, lowest, highest, spread };
      })
      .filter((row) => {
        if (row.count === 0) return false;
        if (mode === "shared" && pickedFiles.length > 1 && row.count < 2) return false;
        if (mode === "spread" && (row.spread == null || row.spread < 15)) return false;
        if (q) {
          const hay = `${row.code} ${row.name_en} ${row.name_az}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.spread ?? -1) - (a.spread ?? -1) || b.count - a.count);
  }, [board.rows, pickedFiles, mode, query]);

  const sharedCount = useMemo(
    () => (board.rows || []).filter((r) => pickedFiles.filter((f) => r.offers?.[f.id]).length >= 2).length,
    [board.rows, pickedFiles],
  );

  const lowestTotal = useMemo(() => {
    const totals = pickedFiles
      .map((f) => Number(f.score?.contractor_total))
      .filter((n) => Number.isFinite(n) && n > 0);
    return totals.length ? Math.min(...totals) : null;
  }, [pickedFiles]);

  const exportCompareCsv = () => {
    const headers = [
      "code",
      "work",
      "unit",
      "reference_rate",
      ...pickedFiles.map((f) => (lang === "az" ? f.title_az : f.title_en)),
      "lowest_rate",
      "spread_pct",
    ];
    const csvRows = matrixRows.map((row) => [
      row.code,
      lang === "az" ? row.name_az : row.name_en,
      row.unit,
      row.reference_rate ?? "",
      ...pickedFiles.map((f) => (row.offers[f.id]?.rate != null ? row.offers[f.id].rate : "")),
      row.lowest ?? "",
      row.spread ?? "",
    ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
    downloadBlob("bid-comparison.csv", [headers.join(","), ...csvRows].join("\n"), "text/csv;charset=utf-8");
    toast(text.compareExported);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{text.compareHeading}</h1>
          <p>{text.compareLead}</p>
        </div>
        <div className="head-actions">
          {matrixRows.length ? (
            <button type="button" className="btn btn-ghost" onClick={exportCompareCsv}>
              <Download size={14} /> {text.compareExport}
            </button>
          ) : null}
        </div>
      </header>

      {loading ? (
        <div className="compare-skeleton" aria-busy="true" aria-live="polite">
          <p>{text.compareLoading}</p>
          <div className="compare-cards">
            {[0, 1, 2].map((n) => <div className="skeleton-card" key={n} />)}
          </div>
          <div className="skeleton-table">
            {[0, 1, 2, 3, 4].map((n) => <div className="skeleton-row" key={n} />)}
          </div>
        </div>
      ) : files.length < 2 ? (
        <div className="empty-card">
          <GitCompare size={28} />
          <h2>{text.compareNeedTwoTitle}</h2>
          <p>{text.compareNeedTwoNote}</p>
          {onGo ? (
            <button type="button" className="btn btn-primary" onClick={() => onGo("projects")}>
              <Upload size={15} /> {text.nav.projects}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <section className="compare-picker">
            <span className="compare-picker-label">{text.compareSelectLabel} ({pickedFiles.length}/{files.length})</span>
            <div className="compare-chips">
              {files.map((f) => {
                const active = pickedFiles.some((p) => p.id === f.id);
                const label = lang === "az" ? f.title_az : f.title_en;
                return (
                  <button
                    key={f.id}
                    type="button"
                    className={`compare-chip${active ? " on" : ""}`}
                    onClick={() => toggleFile(f.id)}
                  >
                    <CodeMark light={f.score?.light || "amber"} text={text} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="compare-cards">
            {pickedFiles.map((f) => {
              const total = Number(f.score?.contractor_total) || 0;
              const isBest = lowestTotal != null && total > 0 && Math.abs(total - lowestTotal) < 0.01;
              const label = lang === "az" ? f.title_az : f.title_en;
              return (
                <div className={`compare-bid-card${isBest ? " is-best" : ""}`} key={f.id}>
                  <div className="compare-bid-top">
                    <CodeMark light={f.score?.light || "amber"} text={text} />
                    {isBest ? <span className="tag tag-close">{text.compareLowestBid}</span> : null}
                  </div>
                  <strong className="compare-bid-title" title={label}>{label}</strong>
                  <div className="compare-bid-nums">
                    <div>
                      <span>{text.contractor}</span>
                      <b><Amount value={f.score?.contractor_total || "0.00"} /></b>
                    </div>
                    <div>
                      <span>{text.difference}</span>
                      <b className={Number(f.score?.deviation_pct) < 0 ? "risk-red" : ""}>{signed(f.score?.deviation_pct)}</b>
                    </div>
                  </div>
                  {onOpen ? (
                    <button type="button" className="link-btn small" onClick={() => onOpen(f.id)}>
                      {text.compareOpenReview} <ArrowRight size={12} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </section>

          <div className="table-card wide">
            <div className="table-head">
              <div className="seg block wrap filters">
                <button type="button" className={mode === "shared" ? "on" : ""} onClick={() => setMode("shared")}>
                  {text.compareSharedOnly} <em>{sharedCount}</em>
                </button>
                <button type="button" className={mode === "all" ? "on" : ""} onClick={() => setMode("all")}>
                  {text.focusAll} <em>{board.rows.length}</em>
                </button>
                <button type="button" className={mode === "spread" ? "on" : ""} onClick={() => setMode("spread")}>
                  {text.compareWideSpread}
                </button>
              </div>
              <div className="norm-filter">
                <Search size={14} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={text.compareSearchPh}
                  aria-label={text.compareSearchPh}
                />
              </div>
            </div>
            <div className="compare-matrix-scroll">
              <table className="lines-table compare-matrix">
                <thead>
                  <tr>
                    <th className="sticky-col">{text.work}</th>
                    <th className="num">{text.refRate}</th>
                    {pickedFiles.map((f) => (
                      <th className="num compare-file-th" key={f.id} title={lang === "az" ? f.title_az : f.title_en}>
                        <span>{lang === "az" ? f.title_az : f.title_en}</span>
                      </th>
                    ))}
                    <th className="num">{text.compareSpread}</th>
                  </tr>
                </thead>
                <tbody>
                  {matrixRows.map((row) => (
                    <tr key={row.code}>
                      <td className="sticky-col">
                        <span className="code">{row.code}</span>
                        <span className="work-name">{lang === "az" ? row.name_az : row.name_en}</span>
                        <span className="desn-ref">{row.unit}</span>
                      </td>
                      <td className="num">{money(row.reference_rate)}</td>
                      {pickedFiles.map((f) => {
                        const offer = row.offers[f.id];
                        if (!offer || offer.rate == null) {
                          return <td className="num muted" key={f.id}>—</td>;
                        }
                        const isLow = row.count > 1 && row.lowest != null && Math.abs(offer.rate - row.lowest) < 0.001;
                        const isHigh = row.count > 1 && row.highest != null && Math.abs(offer.rate - row.highest) < 0.001 && !isLow;
                        return (
                          <td className={`num compare-cell${isLow ? " is-low" : ""}${isHigh ? " is-high" : ""}`} key={f.id}>
                            <strong>{money(offer.rate)}</strong>
                            {offer.deviation != null ? (
                              <span className={`compare-dev ${Number(offer.deviation) < -15 ? "risk-red" : Number(offer.deviation) > 15 ? "risk-amber" : "muted"}`}>
                                {signed(offer.deviation)}
                              </span>
                            ) : null}
                          </td>
                        );
                      })}
                      <td className="num">
                        {row.spread != null ? (
                          <span className={`tag ${row.spread >= 25 ? "tag-under" : row.spread >= 15 ? "tag-over" : "tag-close"}`}>
                            {row.spread}%
                          </span>
                        ) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  ))}
                  {!matrixRows.length ? (
                    <tr><td colSpan={pickedFiles.length + 3} className="empty-row">{text.compareEmptyFilter}</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const Donut = ({ parts, center }) => {
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
  const radius = 42;
  const length = 2 * Math.PI * radius;
  let cursor = 0;
  return (
    <svg viewBox="0 0 120 120" role="img">
      <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--surface-3)" strokeWidth="14" />
      {parts.filter((part) => part.value > 0).map((part) => {
        const slice = (part.value / total) * length;
        const node = (
          <circle
            key={part.key}
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            style={{ stroke: part.color }}
            strokeWidth="14"
            strokeDasharray={`${slice} ${length - slice}`}
            transform={`rotate(${(cursor / total) * 360 - 90} 60 60)`}
          />
        );
        cursor += part.value;
        return node;
      })}
      <text x="60" y="64" textAnchor="middle" fill="currentColor" fontSize="16" fontWeight="600">{center}</text>
    </svg>
  );
};

const Desk = ({ lang, review, onOpen, onGo }) => {
  const text = copy[lang];
  const projects = review.projects || [];
  const projectSig = projects.map((item) => `${item.id}:${item.waiting}:${item.decision}:${item.deviation_pct}`).join("|");
  const [cloudRows, setCloudRows] = useState(() => (Array.isArray(review._rows) ? review._rows : []));
  const [rowsState, setRowsState] = useState(() => (
    !usingCloudStore() || Array.isArray(review._rows) ? "ready" : "loading"
  ));
  useEffect(() => {
    if (!usingCloudStore()) {
      setRowsState("ready");
      return undefined;
    }
    if (Array.isArray(review._rows)) {
      setCloudRows(review._rows);
      setRowsState("ready");
      return undefined;
    }
    let alive = true;
    setRowsState("loading");
    Promise.resolve(extractedRows())
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        setCloudRows(list);
        setRowsState("ready");
      })
      .catch(() => { if (alive) setRowsState("error"); });
    return () => { alive = false; };
  }, [review._rows, projectSig]);
  const loadedRows = usingCloudStore() ? cloudRows : extractedRows();
  const rows = Array.isArray(loadedRows) ? loadedRows : [];
  const rowsLoading = rowsState === "loading" && projects.length > 0;
  const included = rows.filter((line) => line.included);
  const sum = (list, pick) => list.reduce((total, line) => total + Number(pick(line) || 0), 0);
  const contractor = sum(included, (line) => line.contractor_amount);
  const reference = sum(included, (line) => line.reference_amount);
  const moneyGap = contractor - reference;
  const waiting = rows.length
    ? rows.filter((line) => line.match === "needs_review" || line.flag === "unit").length
    : projects.reduce((total, item) => total + (item.waiting || 0), 0);
  const lights = { red: 0, amber: 0, green: 0 };
  projects.forEach((item) => { lights[item.light] += 1; });
  const scope = readPrefs().scopeOn === false ? 0 : projects.reduce((total, item) => {
    const lines = rows.filter((line) => line.project_id === item.id);
    return total + scopeMissing(lines.map((line) => ({
      coded: line.match === "confirmed",
      match: line.match,
      suggested_code: line.code,
    }))).length;
  }, 0);
  const unmatched = rows.filter((line) => line.match === "needs_review" && !line.coded && Number(line.confidence) < 0.5).length;
  const issues = [
    { key: "under", label: text.issues.under, value: included.filter((line) => line.flag === "under").length, color: "var(--bad)" },
    { key: "over", label: text.issues.over, value: included.filter((line) => line.flag === "over").length, color: "var(--over)" },
    { key: "close", label: text.issues.close, value: included.filter((line) => line.flag === "close").length, color: "var(--ok)" },
    { key: "arithmetic", label: text.issues.arithmetic, value: included.filter((line) => line.flag === "arithmetic").length, color: "var(--violet)" },
    { key: "unit", label: text.issues.unit, value: rows.filter((line) => line.flag === "unit").length, color: "var(--warn-fill)" },
    { key: "gap", label: text.issues.gap, value: rows.filter((line) => line.flag === "gap").length, color: "var(--neutral-fill)" },
    { key: "unmatched", label: text.issues.unmatched, value: unmatched, color: "var(--neutral-fill)" },
    { key: "scope", label: text.issues.scope, value: scope, color: "var(--bad)" },
  ];
  const maxIssue = Math.max(...issues.map((item) => item.value), 1);
  const rank = { red: 0, amber: 1, green: 2 };
  const files = [...projects].sort((a, b) => rank[a.light] - rank[b.light] || (Number(a.deviation_pct) || 0) - (Number(b.deviation_pct) || 0));
  const maxGap = Math.max(...files.map((item) => Math.abs(Number(item.deviation_pct) || 0)), 1);
  const title = (item) => (lang === "az" ? item.title_az : item.title_en);
  const gapText = moneyGap < 0 ? `−${money(Math.abs(moneyGap))}` : moneyGap > 0 ? `+${money(moneyGap)}` : money(0);
  const fileMoney = files.map((item) => {
    const lines = included.filter((line) => line.project_id === item.id);
    return {
      ...item,
      contractor: sum(lines, (line) => line.contractor_amount),
      reference: sum(lines, (line) => line.reference_amount),
    };
  });
  const maxMoney = Math.max(...fileMoney.map((file) => Math.max(file.contractor, file.reference)), 1);
  const sectionMap = new Map();
  included.forEach((line) => {
    const key = line.section_en || "Other";
    const current = sectionMap.get(key) || { key, name_en: line.section_en, name_az: line.section_az, contractor: 0, reference: 0 };
    current.contractor += Number(line.contractor_amount) || 0;
    current.reference += Number(line.reference_amount) || 0;
    sectionMap.set(key, current);
  });
  const sections = [...sectionMap.values()]
    .map((section) => ({ ...section, deviation: section.reference ? ((section.contractor - section.reference) / section.reference) * 100 : 0 }))
    .sort((a, b) => a.deviation - b.deviation);
  const maxSection = Math.max(...sections.map((section) => Math.abs(section.deviation)), 1);
  const riskParts = [
    { key: "red", label: text.light.red, value: lights.red, color: "var(--bad)" },
    { key: "amber", label: text.light.amber, value: lights.amber, color: "var(--warn-fill)" },
    { key: "green", label: text.light.green, value: lights.green, color: "var(--ok)" },
  ];

  return (
    <div className="page desk">
      <section className="desk-hero">
        <div className="desk-hero-copy">
          <span className="eyebrow greet">{greeting(lang)}, {(currentUser()?.name || "").split(" ")[0]}. {formatDate(new Date(), lang, { weekday: true })}</span>
          <h1>{text.deskTitle}</h1>
          <p>{text.deskLead(projects.length, waiting)}</p>
          <button type="button" className="btn btn-primary btn-hero" onClick={() => onGo("projects")}><Upload size={17} /> {text.upload}</button>
        </div>
        <dl className={`desk-hero-money${rowsLoading ? " is-loading" : ""}`}>
          <div>
            <dt>{text.contractor}</dt>
            <dd className={rowsLoading ? "is-wait" : ""}>{rowsLoading ? "…" : <>{money(contractor)}<small>AZN</small></>}</dd>
          </div>
          <div>
            <dt>{text.reference}</dt>
            <dd className={rowsLoading ? "is-wait" : ""}>{rowsLoading ? "…" : <>{money(reference)}<small>AZN</small></>}</dd>
          </div>
          <div className="gap">
            <dt>{text.difference}</dt>
            <dd className={rowsLoading ? "is-wait" : moneyGap < 0 ? "risk-red" : moneyGap > 0 ? "risk-amber" : ""}>{rowsLoading ? "…" : <>{gapText}<small>AZN</small></>}</dd>
            {rowsLoading ? <span className="money-note">{text.totalsLoading}</span> : reference ? <span className="money-note">{signed(((contractor - reference) / reference) * 100)} {text.vsReference}</span> : null}
          </div>
        </dl>
      </section>
      <section className="kpis kpi-tiles">
        {["red", "amber", "green"].map((light) => (
          <div className="kpi" key={light}>
            <div className="kpi-label"><CodeMark light={light} text={text} /> {text.lightNote[light]}</div>
            <strong className={`kpi-value risk-${light}`}>{lights[light]}</strong>
            <span className="kpi-note">{text.ofFiles(lights[light], projects.length)}</span>
          </div>
        ))}
        <div className="kpi">
          <div className="kpi-label"><span className="code-mark wait">!</span> {text.focusWait}</div>
          <strong className="kpi-value">{waiting}</strong>
          <span className="kpi-note">{text.kpiWaitNote}</span>
        </div>
      </section>
      <Journey text={text} projects={projects} rows={rows} onGo={onGo} onOpen={onOpen} />
      <NextUp text={text} lang={lang} projects={projects} onOpen={onOpen} onGo={onGo} />
      <div className="chart-row">
        <section className="chart-card">
          <div className="chart-head">
            <h2>{text.deskRisk}</h2>
            <span>{projects.length}</span>
          </div>
          <div className="risk-panel">
            <Donut parts={riskParts} center={projects.length} />
            <div className="risk-counts">
              {riskParts.map((part) => (
                <div key={part.key}>
                  <CodeMark light={part.key} text={text} />
                  <span className="share"><i style={{ width: `${(part.value / (projects.length || 1)) * 100}%`, background: part.color }} /></span>
                  <span className="risk-name">{text.lightNote[part.key]}</span>
                  <strong className={`risk-${part.key}`}>{part.value}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="chart-card">
          <div className="chart-head">
            <h2>{text.statusMix}</h2>
            <span>{issues.reduce((total, item) => total + item.value, 0)}</span>
          </div>
          <div className="issue-grid">
            {issues.map((item) => (
              <div className="bar-row" key={item.key}>
                <strong>{item.label}</strong>
                <span className="bar-track"><i style={{ width: `${(item.value / maxIssue) * 100}%`, background: item.color }} /></span>
                <span>{item.value}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="chart-row wide">
        <section className="chart-card">
          <div className="chart-head">
            <h2>{text.gapChart}</h2>
            <span>{files.length}</span>
          </div>
          {files.length ? (
            <div className="bar-list">
              {files.map((item) => {
                const value = Number(item.deviation_pct) || 0;
                const tone = codeClass(item.light);
                return (
                  <button type="button" className="bar-row" key={item.id} onClick={() => onOpen(item.id)}>
                    <strong>{title(item)}</strong>
                    <span className={`bar-track ${tone}`}><i style={{ width: `${(Math.abs(value) / maxGap) * 100}%` }} /></span>
                    <span className="bar-end">
                      <CodeMark light={item.light} text={text} />
                      <span className={`risk-${item.light}`}>{signed(item.deviation_pct)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : <p className="empty inline-empty">{text.noFiles}</p>}
        </section>
        <section className="chart-card">
          <div className="chart-head">
            <h2>{text.deskMoney}</h2>
            <span>{rowsLoading ? "…" : gapText}</span>
          </div>
          <div className="legend">
            <span><i style={{ background: "var(--bid-fill)" }} />{text.contractor}</span>
            <span><i style={{ background: "var(--ref-fill)" }} />{text.reference}</span>
          </div>
          {rowsLoading ? <p className="empty inline-empty">{text.totalsLoading}</p> : fileMoney.length ? (
            <div className="bar-list">
              {fileMoney.map((file) => (
                <button type="button" className="bar-row" key={file.id} onClick={() => onOpen(file.id)}>
                  <strong>{title(file)}</strong>
                  <span className="bar-stack">
                    <span className="bar-track"><i className="contractor" style={{ width: `${(file.contractor / maxMoney) * 100}%` }} /></span>
                    <span className="bar-track"><i className="reference" style={{ width: `${(file.reference / maxMoney) * 100}%` }} /></span>
                  </span>
                  <span className="bar-end">
                    <CodeMark light={file.light} text={text} />
                    <span className={`risk-${file.light}`}>{signed(file.deviation_pct)}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : <p className="empty inline-empty">{text.noFiles}</p>}
        </section>
      </div>
      <section className="chart-card">
        <div className="chart-head">
          <h2>{text.deskSections}</h2>
          <span>{sections.length}</span>
        </div>
        {sections.length ? (
          <div className={`bar-list${sections.length > 3 ? " split" : ""}`}>
            {sections.map((section) => {
              const tone = section.deviation < -5 ? "neg" : section.deviation > 5 ? "pos" : "ok";
              return (
                <div className="bar-row" key={section.key}>
                  <strong>{lang === "az" ? section.name_az : section.name_en}</strong>
                  <span className={`bar-track ${tone}`}><i style={{ width: `${(Math.abs(section.deviation) / maxSection) * 100}%` }} /></span>
                  <span className={tone === "neg" ? "risk-red" : tone === "pos" ? "risk-amber" : "risk-green"}>{signed(section.deviation)}</span>
                </div>
              );
            })}
          </div>
        ) : <p className="empty inline-empty">{rowsLoading ? text.totalsLoading : text.noSections}</p>}
      </section>
    </div>
  );
};

const ROLE_ICON = { code: Cpu, ai: ScanText, person: UserCheck };

const WALK_KEY = "smeta.walk.v1";

const nextCoach = (review, text, lang = "en") => {
  const projects = review?.projects || [];
  const rank = { red: 0, amber: 1, green: 2 };
  const name = (item) => (lang === "az" ? (item?.title_az || item?.title_en || "") : (item?.title_en || ""));
  const code = (item) => text.light[item?.light] || "";
  if (!projects.length) {
    return { key: "upload", view: "projects", file: null, title: text.coach.upload.title, body: text.coach.upload.body };
  }
  const waitingFile = [...projects].sort((a, b) => (b.waiting || 0) - (a.waiting || 0))[0];
  if ((waitingFile?.waiting || 0) > 0) {
    return {
      key: "match",
      view: "review",
      file: waitingFile,
      title: text.coach.match.title,
      body: text.coach.match.body(waitingFile.waiting, name(waitingFile)),
    };
  }
  const open = projects.filter((item) => !item.decision);
  if (open.length) {
    const file = [...open].sort((a, b) => (rank[a.light] ?? 9) - (rank[b.light] ?? 9) || (Number(a.deviation_pct) || 0) - (Number(b.deviation_pct) || 0))[0];
    if (file.light === "red" || file.light === "amber") {
      return {
        key: "check",
        view: "review",
        file,
        title: text.coach.check.title,
        body: text.coach.check.body(name(file), code(file)),
      };
    }
    return {
      key: "decide",
      view: "review",
      file,
      title: text.coach.decide.title,
      body: text.coach.decide.body(name(file), code(file)),
    };
  }
  const file = projects.find((item) => item.decision) || projects[0];
  return {
    key: "report",
    view: "reports",
    file: null,
    title: text.coach.report.title,
    body: text.coach.report.body(name(file)),
  };
};

const Coach = ({ lang, review, view, opened, onGo, onOpen, onDismiss }) => {
  const text = copy[lang];
  const step = nextCoach(review, text, lang);
  const here = step.file
    ? opened === step.file.id && view === step.view
    : view === step.view;
  const go = () => {
    if (step.file) onOpen(step.file.id);
    else onGo(step.view);
  };
  const index = { upload: 1, match: 2, check: 3, decide: 4, report: 5 }[step.key] || 1;
  return (
    <aside className="coach" aria-live="polite">
      <div className="coach-left">
        <span className="coach-step">{index} / 5</span>
        <div className="coach-progress" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n} className={n < index ? "done" : n === index ? "now" : ""} />
          ))}
        </div>
      </div>
      <div className="coach-copy">
        <b>{step.title}</b>
        <p>{step.body}</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={go} disabled={here}>
        {here ? text.coachHere : text.coachGo} {here ? null : <ArrowRight size={15} />}
      </button>
      {onDismiss ? (
        <button type="button" className="coach-close" aria-label={text.dismiss} onClick={onDismiss}>
          <X size={15} />
        </button>
      ) : null}
    </aside>
  );
};

const TOUR_ICONS = [Upload, Sparkles, ShieldCheck, UserCheck, Download];

const Tour = ({ lang, onClose, onGuide }) => {
  const text = copy[lang];
  const [index, setIndex] = useState(0);
  const step = text.tour[index];
  const last = index === text.tour.length - 1;
  const Icon = TOUR_ICONS[index] || BookOpen;
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight" && !last) setIndex((value) => value + 1);
      if (event.key === "ArrowLeft" && index > 0) setIndex((value) => value - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, last, onClose]);
  return createPortal(
    <div
      className="tour-back"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="tour-card">
        <div className="tour-top">
          <span className="coach-step">{index + 1} / {text.tour.length}</span>
          <button type="button" className="tour-close" aria-label={text.dismiss} onClick={onClose}><X size={16} /></button>
        </div>
        <span className="tour-icon" aria-hidden="true"><Icon size={20} /></span>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        <ol className="tour-dots">
          {text.tour.map((item, dot) => (
            <li key={item.title}>
              <button
                type="button"
                className={dot === index ? "on" : dot < index ? "done" : ""}
                aria-label={`${dot + 1}. ${item.title}`}
                aria-current={dot === index ? "step" : undefined}
                onClick={() => setIndex(dot)}
              />
            </li>
          ))}
        </ol>
        <div className="tour-actions">
          {index > 0
            ? <button type="button" className="btn btn-ghost" onClick={() => setIndex((value) => value - 1)}>{text.tourBack}</button>
            : <button type="button" className="btn btn-ghost" onClick={onClose}>{text.tourSkip}</button>}
          <button type="button" className="btn btn-primary" onClick={() => (last ? onClose() : setIndex((value) => value + 1))}>
            {last ? text.tourStart : text.tourNext} <ArrowRight size={15} />
          </button>
        </div>
        <div className="tour-foot-meta">
          <small>{text.tourKeyboard}</small>
          {onGuide ? (
            <button type="button" className="link-btn small" onClick={() => { onClose(); onGuide(); }}>{text.openFullGuide}</button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
};

const Journey = ({ text, projects, rows, onGo, onOpen }) => {
  const waiting = rows.length
    ? rows.filter((line) => line.match === "needs_review").length
    : projects.reduce((sum, item) => sum + (item.waiting || 0), 0);
  const flagged = rows.length
    ? rows.filter((line) => line.flag && line.flag !== "close").length
    : projects.filter((item) => item.light === "red" || item.light === "amber").length;
  const decided = projects.filter((item) => item.decision).length;
  const total = projects.length;
  const waitingFile = [...projects].sort((a, b) => (b.waiting || 0) - (a.waiting || 0)).find((p) => (p.waiting || 0) > 0);
  const riskyFile = projects.find((p) => !p.decision && (p.light === "red" || p.light === "amber")) || projects.find((p) => !p.decision);
  const hasRiskyOpen = projects.some((p) => !p.decision && (p.light === "red" || p.light === "amber"));
  const openTarget = projects.find((p) => !p.decision);
  const decidedFile = projects.find((p) => p.decision);
  const state = {
    upload: { value: `${total} ${text.journeyFiles}`, done: total > 0, act: () => onGo("projects") },
    match: { value: `${waiting} ${text.journeyWaiting}`, done: total > 0 && waiting === 0, act: () => (waitingFile && onOpen ? onOpen(waitingFile.id) : onGo("projects")) },
    check: { value: `${flagged} ${text.journeyFlags}`, done: total > 0 && waiting === 0 && !hasRiskyOpen, act: () => (riskyFile && onOpen ? onOpen(riskyFile.id) : onGo("projects")) },
    decide: { value: `${decided} / ${total} ${text.journeyDecided}`, done: total > 0 && decided === total, act: () => (openTarget && onOpen ? onOpen(openTarget.id) : onGo("projects")) },
    report: { value: `${decided} ${text.journeyReady}`, done: total > 0 && decided === total, act: () => onGo("reports") },
  };
  const current = text.journey.findIndex((step) => !state[step.key].done);
  return (
    <section className="journey">
      <div className="journey-head">
        <h2>{text.journeyTitle}</h2>
        <button type="button" className="link-btn" onClick={() => onGo("guide")}><BookOpen size={14} /> {text.help}</button>
      </div>
      <ol>
        {text.journey.map((step, index) => {
          const info = state[step.key];
          const tone = info.done ? "done" : index === current ? "now" : "";
          return (
            <li key={step.key} className={tone}>
              <button type="button" onClick={info.act}>
                <span className="dot">{info.done ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
                <b>{step.title}</b>
                <em>{info.value}</em>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

const NextUp = ({ text, lang, projects, onOpen, onGo }) => {
  const rank = { red: 0, amber: 1, green: 2 };
  const open = projects
    .filter((item) => !item.decision)
    .sort((a, b) => rank[a.light] - rank[b.light] || (Number(a.deviation_pct) || 0) - (Number(b.deviation_pct) || 0))
    .slice(0, 5);
  return (
    <section className="chart-card next-up">
      <div className="chart-head">
        <h2>{text.nextUp}</h2>
        <button type="button" className="link-btn see-all" onClick={() => onGo("projects")}>{text.allFiles} <ArrowRight size={15} /></button>
      </div>
      {open.length ? (
        <ul className="next-list">
          {open.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item.id)}>
                <KindBadge item={item} />
                <span className="next-name">
                  <b>{lang === "az" ? item.title_az : item.title_en}</b>
                  <small>{item.lines} {text.lines}{item.waiting ? `, ${item.waiting} ${text.waitingShort}` : ""}</small>
                </span>
                <CodeMark light={item.light} text={text} />
                <span className={`next-dev risk-${item.light}`}>{signed(item.deviation_pct)}</span>
                <span className="next-open">{text.open} <ArrowRight size={14} /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="empty">{text.allDecided}</p>}
    </section>
  );
};

const GuidePage = ({ lang, onGo, onTour }) => {
  const text = copy[lang];
  const prefs = readPrefs();
  return (
    <div className="page guide">
      <header className="page-head">
        <div>
          <h1>{text.guideTitle}</h1>
          <p>{text.guideLead}</p>
        </div>
        {onTour ? (
          <div className="head-actions">
            <button type="button" className="btn btn-ghost" onClick={onTour}><CircleHelp size={15} /> {text.replayTour}</button>
          </div>
        ) : null}
      </header>

      <section className="card guide-block">
        <h2>{text.guideJourney}</h2>
        <ol className="guide-steps">
          {text.guideSteps.map((step, index) => {
            const Icon = ROLE_ICON[step.who];
            return (
              <li key={step.title}>
                <span className="step-num">{index + 1}</span>
                <div className="step-body">
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  <div className="step-meta">
                    <span className={`who w-${step.who}`}><Icon size={13} /> {text.who[step.who]}</span>
                    <button type="button" className="link-btn" onClick={() => onGo(step.view)}>{text.goTo} <ArrowRight size={13} /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="role-grid">
        {text.roles.map((role) => {
          const Icon = ROLE_ICON[role.key];
          return (
            <article className={`card role w-${role.key}`} key={role.key}>
              <span className="role-icon"><Icon size={18} /></span>
              <h3>{role.title}</h3>
              <p>{role.body}</p>
            </article>
          );
        })}
      </div>

      <section className="card guide-block">
        <h2>{text.guideCodes}</h2>
        <div className="code-rules">
          {["red", "amber", "green"].map((light) => (
            <div key={light} className="code-rule">
              <div className={`lamp ${light}`} aria-hidden="true"><i /><i /><i /></div>
              <div>
                <span className="code-rule-title"><CodeMark light={light} text={text} /> {text.lightNote[light]}</span>
                <p>{text.codeRules[light](prefs)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
};

// ---- Management screens, backed by the FastAPI + Supabase backend ----

const AdminOnly = ({ lang }) => (
  <div className="page"><header className="page-head"><div><h1>{copy[lang].nav.users}</h1></div></header>
    <section className="card panel-card"><p className="empty">{copy[lang].adminOnly}</p></section></div>
);

const ApiHint = ({ lang, error }) => (
  <section className="card panel-card"><p className="empty">{error || copy[lang].apiDown}</p></section>
);

const UsersPage = ({ lang, user }) => {
  const text = copy[lang];
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("analyst");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const load = async () => {
    try {
      const res = await api.get("/api/users");
      setUsers(res.users);
      if (Array.isArray(res.restored) && res.restored.length) {
        setCreated({ temp_password: res.restored.map((item) => `${item.email}  ${item.temp_password}`).join("   ·   ") });
      }
      setError("");
    }
    catch (err) { setError(err instanceof ApiError ? err.message : text.apiDown); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  if (user.role !== "admin") return <AdminOnly lang={lang} />;

  const addUser = async (event) => {
    event.preventDefault();
    setBusy(true); setCreated(null);
    try {
      const res = await api.post("/api/users", { email, name, role });
      setCreated(res); setEmail(""); setName(""); setRole("analyst");
      await load();
    } catch (err) { setError(err instanceof ApiError ? err.message : text.apiDown); }
    setBusy(false);
  };
  const patch = async (id, body) => { try { await api.patch(`/api/users/${id}`, body); await load(); } catch (err) { setError(err.message); } };
  const reset = async (id) => { try { const r = await api.post(`/api/users/${id}/reset-password`); setCreated({ email: "(reset)", temp_password: r.temp_password }); } catch (err) { setError(err.message); } };

  return (
    <div className="page">
      <header className="page-head"><div><h1>{text.nav.users}</h1><p>{text.usersLead}</p></div></header>
      <section className="card panel-card">
        <div className="panel-head">
          <h2>{text.addUser}</h2>
          <p>{text.addUserLead}</p>
        </div>
        <form className="user-form" onSubmit={addUser}>
          <label><span>{text.auth.email}</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></label>
          <label><span>{text.auth.name}</span><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label><span>{text.role}</span>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="analyst">{text.roleAnalyst}</option>
              <option value="viewer">{text.roleViewer}</option>
              <option value="admin">{text.roleAdmin}</option>
            </select></label>
          <button className="btn btn-primary" disabled={busy}><Plus size={15} /> {text.addUser}</button>
        </form>
        {created ? (
          <div className="banner ok-banner" role="status">
            {text.tempPassword}: <code>{created.temp_password}</code> — {text.tempPasswordNote}
          </div>
        ) : null}
        {error ? <div className="banner" role="alert">{error}</div> : null}
      </section>
      <section className="card table-card">
        <div className="table-head">
          <h2>{text.allUsers}</h2>
          <span className="meta">{users ? users.length : 0}</span>
        </div>
        {loading && users === null ? (
          <p className="empty">{text.loading}</p>
        ) : users === null ? (
          <ApiHint lang={lang} error={error} />
        ) : (
          <div className="table-wrap">
            <table className="data"><thead><tr><th>{text.auth.name}</th><th>{text.auth.email}</th><th>{text.role}</th><th>{text.status}</th><th /></tr></thead>
              <tbody>
                {users.map((u) => {
                  const initials = String(u.name || u.email || "SY").split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "SY";
                  return (
                    <tr key={u.id}>
                      <td><div className="user-cell"><span className="avatar person sm">{initials}</span><span>{u.name}</span></div></td>
                      <td>{u.email}</td>
                      <td>
                        <select className="mini-select" value={u.role} disabled={u.id === user.id} onChange={(e) => patch(u.id, { role: e.target.value })}>
                          <option value="analyst">{text.roleAnalyst}</option>
                          <option value="viewer">{text.roleViewer}</option>
                          <option value="admin">{text.roleAdmin}</option>
                        </select>
                      </td>
                      <td><span className={`tag ${u.status === "active" ? "tag-close" : "tag-under"}`}>{u.status === "active" ? text.statusActive : text.statusDisabled}</span></td>
                      <td className="row-actions">
                        <div className="row-actions-inner">
                          <button type="button" className="link-btn small" onClick={() => reset(u.id)}>{text.resetPw}</button>
                          {u.id !== user.id ? (
                            <button type="button" className="link-btn small" onClick={() => patch(u.id, { status: u.status === "active" ? "disabled" : "active" })}>
                              {u.status === "active" ? text.disable : text.enable}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

const AuditPage = ({ lang, user }) => {
  const text = copy[lang];
  const [logs, setLogs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get("/api/audit-logs")
      .then((r) => setLogs(r.logs))
      .catch((err) => setError(err instanceof ApiError ? err.message : text.apiDown))
      .finally(() => setLoading(false));
  }, [text.apiDown]);
  if (user.role !== "admin") return <AdminOnly lang={lang} />;
  return (
    <div className="page">
      <header className="page-head"><div><h1>{text.nav.audit}</h1><p>{text.auditLead}</p></div></header>
      <section className="card table-card">
        <div className="table-head">
          <h2>{text.nav.audit}</h2>
          <span className="meta">{logs ? logs.length : 0}</span>
        </div>
        {loading && logs === null ? (
          <p className="empty">{text.loading}</p>
        ) : logs === null ? (
          <ApiHint lang={lang} error={error} />
        ) : (
          <div className="table-wrap">
            <table className="data"><thead><tr><th>{text.auditWhen}</th><th>{text.auditWho}</th><th>{text.auditAction}</th><th>{text.auditEntity}</th></tr></thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td>{formatDate(new Date(log.at), lang, { time: true })}</td>
                    <td>{log.actor_email || "—"}</td>
                    <td><span className="tag tag-close">{log.action}</span></td>
                    <td>{log.entity}{log.entity_id ? ` · ${String(log.entity_id).slice(0, 8)}` : ""}</td>
                  </tr>
                ))}
                {logs.length === 0 ? <tr><td colSpan={4} className="empty-row">{text.auditEmpty}</td></tr> : null}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

const AnalyticsPage = ({ lang, review, onOpen }) => {
  const text = copy[lang];
  const cloud = usingCloudStore();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    if (!cloud) {
      Promise.resolve(extractedRows())
        .then((loadedRows) => {
          if (!alive) return;
          const projectList = review?.projects || [];
          const rows = Array.isArray(loadedRows) ? loadedRows : [];
          const risk = { red: 0, amber: 0, green: 0 };
          let decided = 0;
          projectList.forEach((p) => {
            if (p.light && risk[p.light] !== undefined) risk[p.light] += 1;
            if (p.decision) decided += 1;
          });
          const status_mix = {};
          const sectionsMap = new Map();
          let waiting = 0;
          rows.forEach((line) => {
            if (line.match === "needs_review") waiting += 1;
            if (line.included && ["under", "over", "gap", "arithmetic"].includes(line.flag)) {
              status_mix[line.flag] = (status_mix[line.flag] || 0) + 1;
            }
            if (line.included) {
              const key = line.section_en || "Other";
              const bucket = sectionsMap.get(key) || { name_en: key, name_az: line.section_az || key, contractor: 0, reference: 0 };
              bucket.contractor += Number(line.contractor_amount || 0);
              bucket.reference += Number(line.reference_amount || 0);
              sectionsMap.set(key, bucket);
            }
          });
          if (!rows.length) {
            waiting = projectList.reduce((sum, item) => sum + (item.waiting || 0), 0);
          }
          const sections = [...sectionsMap.values()].map((b) => ({
            name_en: b.name_en,
            name_az: b.name_az,
            deviation: b.reference ? Math.round(((b.contractor - b.reference) / b.reference) * 1000) / 10 : 0,
          })).sort((a, b) => a.deviation - b.deviation);
          const files = projectList.map((p) => ({
            id: p.id,
            title_en: p.title_en,
            title_az: p.title_az,
            light: p.light,
            deviation_pct: p.deviation_pct,
          }));
          setData({ total: projectList.length, risk, status_mix, files, sections, waiting, decided });
          setError("");
        })
        .catch(() => { if (alive) setError(text.apiDown); })
        .finally(() => { if (alive) setLoading(false); });
      return () => { alive = false; };
    }
    api.get("/api/analytics/overview")
      .then((res) => { if (alive) { setData(res); setError(""); } })
      .catch((err) => { if (alive) setError(err instanceof ApiError ? err.message : text.apiDown); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [cloud, review?.projects, text.apiDown]);
  if (loading && !data) {
    return (
      <div className="page">
        <header className="page-head"><div><h1>{text.nav.analytics}</h1></div></header>
        <section className="card panel-card"><p className="empty">{text.loading}</p></section>
      </div>
    );
  }
  if (!data) return <div className="page"><header className="page-head"><div><h1>{text.nav.analytics}</h1></div></header><ApiHint lang={lang} error={error} /></div>;
  const risk = data.risk || { red: 0, amber: 0, green: 0 };
  const undecided = Math.max(0, (data.total || 0) - (data.decided || 0));
  const mix = data.status_mix || {};
  const mixRows = [
    { key: "under", label: text.issues.under, value: Number(mix.under || 0), color: "var(--bad)" },
    { key: "over", label: text.issues.over, value: Number(mix.over || 0), color: "var(--over)" },
    { key: "gap", label: text.issues.gap, value: Number(mix.gap || 0), color: "var(--neutral-fill)" },
    { key: "arithmetic", label: text.issues.arithmetic, value: Number(mix.arithmetic || 0), color: "var(--violet)" },
  ];
  const mixTotal = mixRows.reduce((sum, item) => sum + item.value, 0);
  const maxMix = Math.max(1, ...mixRows.map((item) => item.value));
  const rank = { red: 0, amber: 1, green: 2 };
  const fileList = [...(data.files || [])].sort((a, b) => (rank[a.light] ?? 9) - (rank[b.light] ?? 9) || (Number(a.deviation_pct) || 0) - (Number(b.deviation_pct) || 0));
  const maxFileGap = Math.max(1, ...fileList.map((f) => Math.abs(Number(f.deviation_pct) || 0)));
  const maxSection = Math.max(1, ...(data.sections || []).map((s) => Math.abs(s.deviation)));
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{text.nav.analytics}</h1>
          <p>{data.total} {text.journeyFiles}, {undecided} {text.filterOpen.toLowerCase()}{data.waiting ? `, ${data.waiting} ${text.journeyWaiting}` : ""}</p>
        </div>
      </header>
      <section className="kpis kpi-tiles">
        <div className="kpi">
          <div className="kpi-label"><CodeMark light="red" text={text} /> {text.lightNote.red}</div>
          <strong className="kpi-value risk-red">{risk.red}</strong>
          <span className="kpi-note">{text.ofFiles(risk.red, data.total)}</span>
        </div>
        <div className="kpi">
          <div className="kpi-label"><CodeMark light="amber" text={text} /> {text.lightNote.amber}</div>
          <strong className="kpi-value risk-amber">{risk.amber}</strong>
          <span className="kpi-note">{text.ofFiles(risk.amber, data.total)}</span>
        </div>
        <div className="kpi">
          <div className="kpi-label"><CodeMark light="green" text={text} /> {text.lightNote.green}</div>
          <strong className="kpi-value risk-green">{risk.green}</strong>
          <span className="kpi-note">{text.ofFiles(risk.green, data.total)}</span>
        </div>
        <div className="kpi">
          <div className="kpi-label"><Check size={14} /> {text.filterDone}</div>
          <strong className="kpi-value">{data.decided}<small>/ {data.total}</small></strong>
          <span className="kpi-note">{undecided} {text.filterOpen.toLowerCase()}</span>
        </div>
      </section>
      <div className="chart-row">
        <section className="chart-card">
          <div className="chart-head"><h2>{text.issueBreakdown}</h2><span>{mixTotal}</span></div>
          {mixTotal ? (
            <div className="bar-list">
              {mixRows.map((item) => (
                <div className="bar-row" key={item.key}>
                  <strong>{item.label}</strong>
                  <span className="bar-track"><i style={{ width: `${(item.value / maxMix) * 100}%`, background: item.color }} /></span>
                  <span className="bar-val">{item.value}</span>
                </div>
              ))}
            </div>
          ) : <p className="empty inline-empty">{text.noData}</p>}
        </section>
        <section className="chart-card">
          <div className="chart-head"><h2>{text.fileDeviations}</h2><span>{fileList.length}</span></div>
          {fileList.length ? (
            <div className="bar-list">
              {fileList.map((file) => {
                const match = (review?.projects || []).find((p) => p.id === file.id);
                const label = lang === "az" ? (match?.title_az || file.title_az || file.title_en) : (file.title_en || match?.title_en);
                const dev = Number(file.deviation_pct) || 0;
                return (
                  <button type="button" className="bar-row" key={file.id} onClick={() => onOpen?.(file.id)}>
                    <strong>{label}</strong>
                    <span className={`bar-track ${codeClass(file.light)}`}><i style={{ width: `${(Math.abs(dev) / maxFileGap) * 100}%` }} /></span>
                    <span className="bar-end">
                      <CodeMark light={file.light} text={text} />
                      <span className={`risk-${file.light}`}>{signed(file.deviation_pct)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : <p className="empty inline-empty">{text.noFiles}</p>}
        </section>
      </div>
      <section className="chart-card analytics-sections">
        <div className="chart-head"><h2>{text.deskSections}</h2><span>{data.sections.length}</span></div>
        {data.sections.length ? (
          <div className="bar-list">
            {data.sections.map((s) => {
              const tone = s.deviation < -5 ? "neg" : s.deviation > 5 ? "pos" : "ok";
              return (
                <div className="bar-row" key={s.name_en}>
                  <strong>{lang === "az" ? s.name_az : s.name_en}</strong>
                  <span className={`bar-track ${tone}`}><i style={{ width: `${(Math.abs(s.deviation) / maxSection) * 100}%` }} /></span>
                  <span className={`bar-val ${tone === "neg" ? "risk-red" : tone === "pos" ? "risk-amber" : "risk-green"}`}>{signed(s.deviation)}</span>
                </div>
              );
            })}
          </div>
        ) : <p className="empty inline-empty">{text.noSections}</p>}
      </section>
    </div>
  );
};

const Shell = ({ user, setUser, onLogout, lang, setLang, review, setReview }) => {
  const [view, setView] = useState("dashboard");
  const [opened, setOpened] = useState(null);
  const [compareFocus, setCompareFocus] = useState(null);
  const text = copy[lang];
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "SY";
  const openedCard = (review.projects || []).find((item) => item.id === opened);
  const fileTitle = opened
    ? (review.id === opened
      ? (lang === "az" ? review.title_az : review.title_en)
      : (lang === "az" ? openedCard?.title_az : openedCard?.title_en))
    : "";
  const crumb = opened && view === "review" ? fileTitle : (text.nav[view] || text.nav.projects);
  const openFile = async (projectId, next = "review") => {
    if (next === "compare") {
      setCompareFocus(projectId);
      setView("compare");
      return;
    }
    const data = await openProject(projectId);
    if (!data) return;
    setReview(data);
    setOpened(projectId);
    setView("review");
  };
  const closeFile = () => {
    setOpened(null);
    if (view === "review") setView("projects");
  };
  const open = (next) => {
    if (next === "compare") setCompareFocus(null);
    if (next !== view) setView(next);
  };
  const scroller = useRef(null);
  const [bookVersion, setBookVersion] = useState(0);
  const [tour, setTour] = useState(() => localStorage.getItem(WALK_KEY) !== "done");
  const [coachHidden, setCoachHidden] = useState(() => sessionStorage.getItem("smeta.coach.hidden") === "1");
  const finishTour = () => {
    localStorage.setItem(WALK_KEY, "done");
    setTour(false);
  };
  const replayTour = () => {
    sessionStorage.removeItem("smeta.coach.hidden");
    setCoachHidden(false);
    setTour(true);
  };
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [view, opened]);

  return (
    <div className="app">
      <Toaster />
      <aside className="rail">
        <div className="rail-brand">
          <Brand hint={text.product} />
        </div>
        <nav className="nav">
          <p className="nav-group">{text.navGroups.workspace}</p>
          <button type="button" className={view === "dashboard" ? "active" : ""} onClick={() => open("dashboard")}>
            <LayoutDashboard size={16} /> {text.nav.dashboard}
          </button>
          <button type="button" className={view === "projects" ? "active" : ""} onClick={() => open("projects")}>
            <FolderKanban size={16} /> {text.nav.projects}
            {(review.projects || []).filter((item) => !item.decision).length ? <em className="nav-count">{(review.projects || []).filter((item) => !item.decision).length}</em> : null}
          </button>
          <button type="button" className={view === "compare" ? "active" : ""} onClick={() => open("compare")}>
            <GitCompare size={16} /> {text.nav.compare}
          </button>
          <button type="button" className={view === "reports" ? "active" : ""} onClick={() => open("reports")}>
            <ClipboardCheck size={16} /> {text.nav.reports}
          </button>
          <button type="button" className={view === "database" ? "active" : ""} onClick={() => open("database")}>
            <Database size={16} /> {text.nav.reference}
          </button>

          {opened ? (
            <div className="file-context">
              <div className="file-context-head">
                <strong>{fileTitle}</strong>
                <button type="button" aria-label={text.closeFile} onClick={closeFile}><X size={14} /></button>
              </div>
              <button type="button" className={view === "review" ? "active" : ""} onClick={() => openFile(opened, "review")}>
                <ShieldCheck size={16} /> {text.nav.analyst}
              </button>
            </div>
          ) : null}

          <p className="nav-group">{text.navGroups.management}</p>
          <button type="button" className={view === "analytics" ? "active" : ""} onClick={() => open("analytics")}>
            <BarChart3 size={16} /> {text.nav.analytics}
          </button>
          {user.role === "admin" ? (
            <button type="button" className={view === "audit" ? "active" : ""} onClick={() => open("audit")}>
              <FileText size={16} /> {text.nav.audit}
            </button>
          ) : null}
          {user.role === "admin" ? (
            <button type="button" className={view === "users" ? "active" : ""} onClick={() => open("users")}>
              <UserCheck size={16} /> {text.nav.users}
            </button>
          ) : null}
          <button type="button" className={view === "settings" ? "active" : ""} onClick={() => open("settings")}>
            <Settings size={16} /> {text.nav.settings}
          </button>
          <button type="button" className={view === "guide" ? "active" : ""} onClick={() => open("guide")}>
            <BookOpen size={16} /> {text.nav.guide}
          </button>
        </nav>
        <div className="rail-foot">
          <div className="user-chip">
            <span className="avatar person">{initials}</span>
            <div>
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onLogout}><LogOut size={15} /> {text.signOut}</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span>{text.product}</span>
            <span>/</span>
            <b>{crumb}</b>
          </div>
          <nav className="mobile-nav">
            <button type="button" className={view === "dashboard" ? "active" : ""} onClick={() => open("dashboard")}>{text.nav.dashboard}</button>
            <button type="button" className={view === "projects" ? "active" : ""} onClick={() => open("projects")}>{text.nav.projects}</button>
            <button type="button" className={view === "compare" ? "active" : ""} onClick={() => open("compare")}>{text.nav.compare}</button>
            <button type="button" className={view === "reports" ? "active" : ""} onClick={() => open("reports")}>{text.nav.reports}</button>
            {opened ? <button type="button" className={view === "review" ? "active" : ""} onClick={() => openFile(opened, "review")}>{text.nav.review}</button> : null}
            <button type="button" className={view === "database" ? "active" : ""} onClick={() => open("database")}>{text.nav.database}</button>
            <button type="button" className={view === "analytics" ? "active" : ""} onClick={() => open("analytics")}>{text.nav.analytics}</button>
            {user.role === "admin" ? <button type="button" className={view === "audit" ? "active" : ""} onClick={() => open("audit")}>{text.nav.audit}</button> : null}
            {user.role === "admin" ? <button type="button" className={view === "users" ? "active" : ""} onClick={() => open("users")}>{text.nav.users}</button> : null}
            <button type="button" className={view === "guide" ? "active" : ""} onClick={() => open("guide")}>{text.nav.guide}</button>
            <button type="button" className={view === "settings" ? "active" : ""} onClick={() => open("settings")}>{text.nav.settings}</button>
          </nav>
          <button type="button" className="help-btn" onClick={replayTour}><CircleHelp size={16} /> {text.quickTour}</button>
        </header>
        <div className="page-scroll" ref={scroller}>
          {(view === "dashboard" || view === "projects") && !coachHidden ? (
            <Coach
              lang={lang}
              review={review}
              view={view}
              opened={opened}
              onGo={open}
              onOpen={(projectId) => openFile(projectId, "review")}
              onDismiss={() => {
                sessionStorage.setItem("smeta.coach.hidden", "1");
                setCoachHidden(true);
              }}
            />
          ) : null}
          {tour ? <Tour lang={lang} onClose={finishTour} onGuide={() => open("guide")} /> : null}
          {view === "dashboard" ? (
            <Desk
              lang={lang}
              review={review}
              onOpen={(projectId) => openFile(projectId, "review")}
              onGo={open}
            />
          ) : null}
          {view === "projects" ? (
            <Tenders
              lang={lang}
              review={review}
              onOpen={(projectId, next) => openFile(projectId, next)}
              onUpload={async (body) => {
                const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                const [data] = await Promise.all([
                  uploadProject(body),
                  new Promise((resolve) => { window.setTimeout(resolve, calm ? 0 : 1600); }),
                ]);
                setReview(data);
                setOpened(data.id);
                setView("review");
                toast(text.toastUploaded);
              }}
              onRemove={async (projectId) => {
                const data = await removeProject(projectId);
                setReview(data);
                toast(text.toastRemoved);
                if (projectId === opened) closeFile();
              }}
              onClear={async () => {
                setReview(await clearUploads());
                toast(text.toastCleared);
                if (opened && opened !== "sample" && opened !== "bench") closeFile();
              }}
            />
          ) : null}
          {opened && review.id === opened && view === "review" ? <Review key={review.id} lang={lang} review={review} setReview={setReview} /> : null}
          {view === "compare" ? <ComparePage lang={lang} review={review} focusId={compareFocus} onOpen={(projectId) => openFile(projectId, "review")} onGo={open} /> : null}
          {view === "reports" ? <ReportsPage lang={lang} review={review} onOpen={(projectId) => openFile(projectId, "review")} onGo={open} /> : null}
          {view === "database" ? (
            <DatabasePage
              key={`db-${readPrefs().index}-${readPrefs().workType}-${bookVersion}`}
              lang={lang}
              onChange={async () => {
                setBookVersion((v) => v + 1);
                const next = await snapshot();
                if (next && typeof next === "object") setReview(next);
              }}
            />
          ) : null}
          {view === "analytics" ? <AnalyticsPage lang={lang} review={review} onOpen={(projectId) => openFile(projectId, "review")} /> : null}
          {view === "audit" ? <AuditPage lang={lang} user={user} /> : null}
          {view === "users" ? <UsersPage lang={lang} user={user} /> : null}
          {view === "guide" ? <GuidePage lang={lang} onGo={open} onTour={replayTour} /> : null}
          {view === "settings" ? <SettingsPage key="settings" lang={lang} setLang={setLang} user={user} setUser={setUser} setReview={setReview} onLogout={onLogout} /> : null}
        </div>
      </div>
    </div>
  );
};

const App = () => {
  const [user, setUser] = useState(() => currentUser());
  const [mode, setMode] = useState("login");
  const [lang, setLang] = useState(readLang);
  const [review, setReview] = useState(null);
  const [booting, setBooting] = useState(() => Boolean(currentUser()));
  const [curtain, setCurtain] = useState(false);
  const [animDone, setAnimDone] = useState(false);

  useEffect(() => {
    if (curtain && animDone && !booting && review) setCurtain(false);
  }, [curtain, animDone, booting, review]);

  // Rehydrate the Supabase session on a fresh page load.
  useEffect(() => {
    let alive = true;
    restoreSession().then((session) => {
      if (alive && session && !currentUser()?.id) setUser(session);
      else if (alive && session) setUser(session);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    applyTheme(readPrefs().theme);
  }, [review]);

  useEffect(() => {
    if (!user) return undefined;
    let alive = true;
    setBooting(true);
    setOfflineFallback(false);
    clearStoreCaches();
    const loadDesk = async () => {
      await initStore();
      if (usingCloudStore()) {
        // The desk paints from the portfolio snapshot. Line rows for the
        // charts load in the background so opening the app does not wait
        // on every file.
        return snapshot();
      }
      await dedupeProjects();
      const samplesReady = localStorage.getItem("smeta.files.v8") === "1";
      if (!samplesReady) {
        const current = await snapshot();
        for (const sample of SAMPLES) {
          const hit = (current.projects || []).find((item) => item.title_en === sample.filename);
          if (hit) await removeProject(hit.id);
        }
      }
      for (const sample of SAMPLES) {
        if (samplesReady && hasFile(sample.filename)) continue;
        const response = await fetch(sample.file);
        if (!response.ok) continue;
        const bytes = new Uint8Array(await response.arrayBuffer());
        const head = new TextDecoder().decode(bytes.slice(0, 24)).toLowerCase();
        if (head.includes("<!doctype") || head.includes("<html")) continue;
        await uploadProject({ filename: sample.filename, bytes });
      }
      if (SAMPLES.every((sample) => hasFile(sample.filename))) {
        localStorage.setItem("smeta.files.v8", "1");
      }
      return snapshot();
    };
    loadDesk()
      .then((data) => {
        if (!alive) return;
        setReview(data);
        setBooting(false);
      })
      .catch(async (err) => {
        if (!alive) return;
        if (err?.status === 401) {
          logout();
          setMode("login");
          setReview(null);
          setBooting(false);
          setCurtain(false);
          setAnimDone(false);
          setUser(null);
          return;
        }
        try {
          // Cloud API unreachable: switch activeStore to local IndexedDB consistently.
          setOfflineFallback(true);
          const { snapshot: localSnapshot, initStore: localInit } = await import("./engine/store.js");
          await localInit();
          setReview(localSnapshot());
        } catch {
          setReview({
            id: null, title_en: "", title_az: "", projects: [], lines: [],
            score: { light: "amber", contractor_total: "0.00", reference_total: "0.00", deviation_pct: null, sentence_en: "", sentence_az: "", empty: true },
            decision: null, scope: [], norm_choices: [],
          });
        }
        setBooting(false);
      });
    return () => { alive = false; };
  }, [user]);

  const leave = () => {
    clearStoreCaches();
    setOfflineFallback(false);
    logout();
    setMode("login");
    setReview(null);
    setBooting(false);
    setCurtain(false);
    setAnimDone(false);
    setUser(null);
  };

  if (!user || curtain) {
    return (
      <Auth
        mode={mode}
        lang={lang}
        setLang={setLang}
        onMode={setMode}
        onEnter={(session) => {
          setReview(null);
          setAnimDone(false);
          setCurtain(true);
          setBooting(true);
          setUser(session);
        }}
        onDone={() => setAnimDone(true)}
      />
    );
  }
  if (user.must_reset) {
    return <FirstReset lang={lang} setLang={setLang} onDone={(next) => setUser(next)} onLogout={leave} />;
  }
  if (booting || !review) return <Loader lang={lang} />;
  return (
    <Shell
      user={user}
      setUser={setUser}
      lang={lang}
      setLang={setLang}
      review={review}
      setReview={setReview}
      onLogout={leave}
    />
  );
};

export default App;

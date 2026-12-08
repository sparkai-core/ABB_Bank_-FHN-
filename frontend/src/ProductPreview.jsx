import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { signed } from "./copy.js";

/*
 * Animated miniature of the checker for the sign in and reading screens.
 * Lines slide in, a highlight moves down them, each deviation bar springs out
 * from the centre axis while its percentage counts up, then the verdict card
 * rises with its gap counting up. The window and the verdict float at their own
 * rhythm so the stack reads in depth. Everything derives from one clock.
 * pose "idle"  : 9 s loop
 * pose "read"  : the same loop, faster
 * Rates are the sample reference rates of the working book (construction, index 1).
 */
const ROWS = [
  { en: "Excavation", az: "Qazma işləri", qty: 400, bid: 8.5, ref: 17.06, flag: "under" },
  { en: "Blinding concrete", az: "Hazırlıq betonu", qty: 60, bid: 126, ref: 128.95, flag: "close" },
  { en: "Plastering", az: "Suvaq işləri", qty: 300, bid: 22, ref: 15.22, flag: "over" },
  { en: "Roof membrane", az: "Dam membranı", qty: 180, bid: 24, ref: 29.95, flag: "under" },
];
const BID = ROWS.reduce((sum, row) => sum + row.qty * row.bid, 0);
const REF = ROWS.reduce((sum, row) => sum + row.qty * row.ref, 0);
const GAP = ((BID - REF) / REF) * 100;
const LOCAL = {
  en: { file: "harbour-yard.xlsx", checking: "Checking", checked: "Checked", verdict: "Earthwork 50.2% under reference" },
  az: { file: "harbour-yard.xlsx", checking: "Yoxlanılır", checked: "Yoxlanıldı", verdict: "Torpaq işləri istinaddan 50,2% aşağı" },
};

/* Timeline in seconds of a 9 s loop. */
const LOOP = 9;
const SCAN_AT = 1.1;
const ROW_TIME = 0.72;
const DONE_AT = SCAN_AT + ROWS.length * ROW_TIME;
const VERDICT_AT = DONE_AT + 0.35;
const RESET_AT = 8.1;
const FINAL = VERDICT_AT + 1.2;
const SPEED = { idle: 1, read: 1.7 };
/* Deviation that fills half the bar. */
const BAR_FULL = 50;

const clamp = (value) => Math.min(1, Math.max(0, value));
const span = (t, from, to) => clamp((t - from) / (to - from));
const easeOut = (x) => 1 - (1 - x) ** 3;
/* Settles slightly past 1 and back, for the bars and the verdict. */
const spring = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2);

const ProductPreview = ({ captions = [], pose = "idle", lang = "en" }) => {
  const local = LOCAL[lang] || LOCAL.en;
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [time, setTime] = useState({ t: reduced ? FINAL : 0, wall: reduced ? 2 : 0 });
  const [scale, setScale] = useState(1);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const stage = useRef(null);
  const clock = useRef({ t: reduced ? FINAL : 0, wall: 0, last: 0 });
  const poseRef = useRef(pose);

  useEffect(() => { poseRef.current = pose; }, [pose]);

  useEffect(() => {
    if (reduced) return undefined;
    let frame = 0;
    const tick = (now) => {
      const state = clock.current;
      const dt = state.last ? Math.min(1, (now - state.last) / 1000) : 0;
      state.last = now;
      state.wall += dt;
      let next = state.t + dt * (SPEED[poseRef.current] || 1);
      if (next >= LOOP) next -= LOOP;
      state.t = next;
      setTime({ t: next, wall: state.wall });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  useEffect(() => {
    const node = stage.current;
    if (!node) return undefined;
    const measure = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.min(1.05, width / 565, height / 345));
    });
    measure.observe(node);
    const onPointer = (event) => {
      if (poseRef.current === "read") return;
      setTilt({ x: (event.clientX / window.innerWidth) * 2 - 1, y: (event.clientY / window.innerHeight) * 2 - 1 });
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      measure.disconnect();
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  const { t, wall } = time;
  const enter = easeOut(span(wall, 0, 0.7));
  const leave = easeOut(span(t, RESET_AT, RESET_AT + 0.7));
  const fade = 1 - leave;
  const active = Math.min(ROWS.length - 1, Math.floor((t - SCAN_AT) / ROW_TIME));
  const scanning = t >= SCAN_AT && t < DONE_AT;
  const progress = span(t, SCAN_AT, DONE_AT);
  const rise = spring(span(t, VERDICT_AT, VERDICT_AT + 0.6));
  const verdict = clamp(rise) * fade;
  const count = easeOut(span(t, VERDICT_AT + 0.1, VERDICT_AT + 0.9));
  const ring = span(t, VERDICT_AT + 0.45, VERDICT_AT + 1.25);
  const done = t >= DONE_AT && fade > 0.5;
  const step = t < SCAN_AT ? 0 : t < VERDICT_AT ? 1 : 2;
  const label = captions[step] || captions[0] || "";
  const floatMain = reduced ? 0 : Math.sin(wall * 0.9) * 4;
  const floatVerdict = reduced ? 0 : Math.sin(wall * 0.9 + 1.3) * 6;

  return (
    <div className={`folio pose-${pose}`} data-step={step}>
      <div className="stack-stage pv-stage" ref={stage} aria-hidden="true">
        <div
          className="pv-scene"
          style={{
            opacity: enter,
            transform: `translate(-50%, -52%) scale(${scale * (0.96 + 0.04 * enter)}) perspective(1400px) rotateX(${6 - tilt.y * 3}deg) rotateY(${-11 + tilt.x * 5}deg)`,
          }}
        >
          <div className="pv-window pv-ghost" style={{ transform: `translate3d(0, ${floatVerdict * 0.4}px, -70px) scale(0.92)` }}>
            <div className="pv-head"><span className="pv-kind k-pdf">PDF</span><i /><i className="short" /></div>
            {[0, 1, 2].map((index) => <div className="pv-ghost-row" key={index}><i /><i /></div>)}
          </div>

          <div className="pv-window pv-main" style={{ transform: `translate3d(0, ${floatMain}px, 30px)` }}>
            <div className="pv-head">
              <span className="pv-kind k-xlsx">XLSX</span>
              <b className="pv-file">{local.file}</b>
              <span className={`pv-status${done ? " is-done" : ""}`}>
                {done ? <Check size={12} strokeWidth={3} /> : <span className="pv-spin" />}
                {done ? local.checked : local.checking}
              </span>
              <span className="pv-progress" style={{ transform: `scaleX(${progress})`, opacity: done ? 1 - span(t, DONE_AT + 0.2, DONE_AT + 0.8) : 1 }} />
            </div>
            <div className="pv-rows">
              <span
                className="pv-cursor"
                style={{ transform: `translateY(${Math.max(0, active) * 100}%)`, opacity: scanning ? 1 : 0 }}
              />
              {ROWS.map((row, index) => {
                const start = SCAN_AT + index * ROW_TIME;
                const shown = easeOut(span(t, 0.12 + index * 0.09, 0.62 + index * 0.09));
                const out = easeOut(span(t, RESET_AT + index * 0.06, RESET_AT + 0.5 + index * 0.06));
                const grow = spring(span(t, start + 0.08, start + 0.62)) * fade;
                const deviation = ((row.bid - row.ref) / row.ref) * 100;
                const width = (Math.min(Math.abs(deviation), BAR_FULL) / BAR_FULL) * 50 * Math.max(0, grow);
                const numeric = clamp(grow);
                return (
                  <div
                    className="pv-row"
                    key={row.en}
                    style={{ opacity: shown * (1 - out), transform: `translate(${(1 - shown) * -14}px, ${out * -10}px)` }}
                  >
                    <span className="pv-name">{lang === "az" ? row.az : row.en}</span>
                    <span className="pv-bar">
                      <i
                        className={`f-${row.flag}`}
                        style={deviation < 0 ? { right: "50%", width: `${width}%` } : { left: "50%", width: `${width}%` }}
                      />
                    </span>
                    <span className={`pv-dev f-${row.flag}`} style={{ opacity: Math.min(1, numeric * 1.4) }}>{signed(deviation * numeric)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className="pv-verdict"
            style={{ opacity: verdict, transform: `translate3d(0, ${(1 - rise) * 18 + floatVerdict}px, 70px)` }}
          >
            <span
              className="pv-code"
              style={{ boxShadow: ring > 0 && ring < 1 ? `0 0 0 ${ring * 10}px rgba(192, 38, 27, ${0.22 * (1 - ring)})` : "none" }}
            >
              S1
            </span>
            <div>
              <b>{signed(GAP * count)}</b>
              <p>{local.verdict}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="folio-foot">
        <ol className="folio-steps" aria-hidden="true">
          {[0, 1, 2].map((index) => <li key={index} className={index <= step ? "on" : ""} />)}
        </ol>
        <p className="folio-caption" aria-live="polite" key={label}>{label}</p>
      </div>
    </div>
  );
};

export default ProductPreview;

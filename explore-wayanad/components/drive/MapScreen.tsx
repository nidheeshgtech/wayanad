"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Barlow_Condensed, Barlow_Semi_Condensed } from "next/font/google";
import { MAP_PLACES, type MapPlace } from "@/data/mapPlaces";
import { christmasSeason, xmas } from "@/lib/christmas";
import { BORDER, MAP_H, MAP_W, ROAD, START, STRETCH } from "@/data/mapRoute";
import type { PlayMode } from "./Party";
import styles from "./MapScreen.module.scss";

const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700", "800", "900"], style: ["normal", "italic"], variable: "--font-game", display: "swap" });
const body = Barlow_Semi_Condensed({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-game-body", display: "swap" });

const MODES: [PlayMode, string][] = [["solo", "Alone"], ["open", "With other players"], ["friends", "With friends"]];
const pct = (x: number, y: number): CSSProperties => ({ left: `${(x / MAP_W) * 100}%`, top: `${(y / MAP_H) * 100}%` });
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Where to drive: opens from the title screen's Start (components/drive/DriveHud). A painted map of the road, Adivaram
 * to the Muthanga border, with a round photo marker per place (data/mapPlaces). Hover or focus a marker and the panel
 * shows that place and its stretch of road lights up; a mouse click (or Enter, or the panel's button) drives there.
 * On touch, the first tap picks a place and the button drives. ←/→ move between places, Esc goes back.
 * Motion: the road draws itself once and the markers come in along it; the mist drifts; nothing moves with
 * prefers-reduced-motion beyond fades.
 */
export default function MapScreen({ onDrive, onClose, mode, onMode, modes }: {
  /** drive from a place: its start (`at`, as ?at= takes), which place, and for Christmas Night whether to have fireworks */
  onDrive: (at: string, id: MapPlace["id"], fireworks: boolean) => void; onClose: () => void;
  mode: PlayMode; onMode: (m: PlayMode) => void;
  /** online play is on: show the Alone / With other players / With friends switch */
  modes: boolean;
}) {
  const [sel, setSel] = useState<MapPlace["id"]>("churam"), [hover, setHover] = useState<MapPlace["id"] | null>(null);
  const [going, setGoing] = useState<MapPlace | null>(null), [pins, setPins] = useState(9);
  const pointer = useRef("mouse"), leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  // pointing moves between markers: a short wait before falling back to the picked place, so the panel doesn't flash
  const point = (id: MapPlace["id"] | null) => {
    clearTimeout(leave.current);
    if (id) setHover(id); else leave.current = setTimeout(() => setHover(null), 160);
  };
  useEffect(() => () => clearTimeout(leave.current), []);
  // (Christmas Night only in its season: lib/christmas)
  const [places] = useState(() => MAP_PLACES.filter((p) => !p.xmas || christmasSeason()));
  const [fireworks, setFireworks] = useState(xmas.fireworks);
  const shown = places.find((p) => p.id === (hover ?? sel))!;
  const lit = shown.stretch ?? shown.id;
  const friends = modes && mode === "friends";

  const go = (p: MapPlace) => {
    if (going) return;
    setSel(p.id); setGoing(p);
    setTimeout(() => onDrive(p.at, p.id, fireworks), reduced() ? 0 : 650);
  };
  const goRef = useRef(go); goRef.current = go;

  // keys: ←/→ between places, Enter drives, Esc back (ahead of the title screen's own Enter)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || (tag === "BUTTON" && e.key === "Enter")) return; // (a focused button's own Enter)
      const i = places.findIndex((p) => p.id === (hover ?? sel));
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const n = places[(i + (e.key === "ArrowRight" ? 1 : places.length - 1)) % places.length];
        setHover(null); setSel(n.id);
      } else if (e.key === "Enter") goRef.current(places[i]);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    addEventListener("keydown", key, { capture: true });
    return () => removeEventListener("keydown", key, { capture: true });
  }, [hover, sel, onClose, places]);

  // the churam's badge counts its hairpins up when you point at it
  useEffect(() => {
    if (shown.id !== "churam" || reduced()) { setPins(9); return; }
    let n = 1; setPins(1);
    const t = setInterval(() => { n++; setPins(n); if (n >= 9) clearInterval(t); }, 70);
    return () => clearInterval(t);
  }, [shown.id]);

  const pick = (p: MapPlace) => {
    if (pointer.current === "mouse" || sel === p.id) go(p);
    else { setSel(p.id); setHover(null); }
  };
  const zoomAt = going ? pct(going.pin.x, going.pin.y) : null;

  return (
    <div className={`${styles.screen} ${display.variable} ${body.variable}`} data-going={going ? "" : undefined} role="dialog" aria-label="Choose where to drive">
      <header className={styles.top}>
        <span className={styles.brand}>Drive <em>Wayanad.</em></span>
        <button type="button" className={styles.back} onClick={onClose}>Back</button>
      </header>

      <div className={styles.stage}>
        <div className={styles.box} style={zoomAt ? { transformOrigin: `${zoomAt.left} ${zoomAt.top}` } : undefined}>
          <div className={styles.terrain} aria-hidden />
          <svg className={styles.road} viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden>
            <defs>
              <filter id="mapGlow"><feGaussianBlur stdDeviation="5" /></filter>
              <filter id="mapGlow2"><feGaussianBlur stdDeviation="13" /></filter>
              <filter id="mapMist" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="11" /></filter>
            </defs>
            <path className={styles.state} d="M1060 250 C1080 360 1100 470 1150 560 S1190 700 1200 760" />
            <g className={styles.draw}>
              <path d={ROAD} pathLength={1} className={styles.casing} />
              <path d={ROAD} pathLength={1} className={styles.halo} filter="url(#mapGlow2)" />
              <path d={ROAD} pathLength={1} className={styles.glow} filter="url(#mapGlow)" />
              <path d={ROAD} pathLength={1} className={styles.core} />
            </g>
            {places.filter((p) => !p.stretch).map((p) => (
              <g key={p.id} className={styles.stretch} data-on={lit === p.id || undefined}>
                <path d={STRETCH[p.id]} className={styles.hotHalo} filter="url(#mapGlow2)" />
                <path d={STRETCH[p.id]} className={styles.hot} />
                <path d={STRETCH[p.id]} pathLength={100} className={styles.flow} />
              </g>
            ))}
            {/* a few lights along the road, for life (not other players) */}
            <g className={styles.lights}>
              {[0, 9, 17].map((b) => (
                <circle key={b} r="3.2"><animateMotion dur="30s" begin={`-${b}s`} repeatCount="indefinite" path={ROAD} /></circle>
              ))}
            </g>
            <g className={styles.mist} filter="url(#mapMist)">
              <ellipse cx="300" cy="905" rx="90" ry="16" /><ellipse cx="350" cy="790" rx="80" ry="14" />
              <ellipse cx="250" cy="850" rx="60" ry="12" /><ellipse cx="420" cy="660" rx="70" ry="12" />
            </g>
            {places.some((p) => p.xmas) && (() => { const x = places.find((p) => p.xmas)!, b = places.find((p) => p.id === x.stretch)!; return <line x1={x.pin.x} y1={x.pin.y} x2={b.pin.x} y2={b.pin.y} className={styles.leader} data-on={lit === b.id || undefined} />; })()}
            <circle cx={START[0]} cy={START[1]} r="6" className={styles.start} />
            <g transform={`translate(${BORDER[0]} ${BORDER[1]})`} className={styles.gate}>
              <rect x="-13" y="-13" width="26" height="26" rx="5" /><path d="M-7 4 L7 -4" />
            </g>
          </svg>

          <span className={`${styles.label} ${styles.startLabel}`} style={pct(START[0] - 14, START[1])}>Adivaram · start</span>
          <span className={`${styles.label} ${styles.minor}`} style={{ ...pct(745, 372), transform: "translate(-45%, 90%)" }}>Meenangadi</span>
          <span className={`${styles.label} ${styles.minor}`} style={{ ...pct(BORDER[0], BORDER[1]), transform: "translate(-80%, 140%)" }}>Border</span>
          <span className={styles.region} style={pct(30, 740)}>Kozhikode</span>
          <span className={styles.region} style={pct(1030, 200)}>Karnataka</span>
          <span className={styles.region} style={pct(930, 250)}>Kerala</span>
          <span className={styles.badge} style={pct(150, 690)} data-on={shown.id === "churam" || undefined}><b>{pins}</b> hairpins</span>

          {places.map((p, i) => (
            <button key={p.id} type="button" className={styles.pin} data-label={p.pin.label} data-xmas={p.xmas || undefined}
              data-on={shown.id === p.id || undefined} data-picked={sel === p.id || undefined}
              style={{ ...pct(p.pin.x, p.pin.y), animationDelay: `${0.45 + i * 0.22}s` }}
              onPointerDown={(e) => { pointer.current = e.pointerType; }}
              onMouseEnter={() => point(p.id)} onMouseLeave={() => point(null)}
              onFocus={() => point(p.id)} onBlur={() => point(null)}
              onClick={() => pick(p)} aria-label={`${p.name}: drive here`}>
              <span className={styles.dot} style={{ backgroundImage: `url(/map/${p.id}-dot.webp)` }} />
              <span className={styles.pinText}><span className={styles.full}>{p.name}</span><span className={styles.short}>{p.short}</span><small>{p.kind}</small></span>
              <span className={styles.tip} aria-hidden>Click to drive</span>
            </button>
          ))}
        </div>
      </div>

      <aside className={styles.panel} aria-live="polite">
        {/* every place is laid in the same spot and the shown one fades in: the panel keeps one height, no jumps */}
        <div className={styles.places}>
          {places.map((p) => (
            <div key={p.id} className={styles.place} data-on={p.id === shown.id || undefined} aria-hidden={p.id !== shown.id}>
              <div className={styles.head}>
                <p className={styles.kind}>{p.kind}</p>
                <h2 className={styles.name}>{p.name}</h2>
              </div>
              <div className={styles.photo} style={{ backgroundImage: `url(/map/${p.id}.webp)` }} />
              <p className={styles.line}>{p.line}</p>
              <p className={styles.what}>{p.what}</p>
              <p className={styles.far}>{p.far}</p>
              {p.xmas && (
                <label className={styles.toggle}>
                  <input type="checkbox" checked={fireworks} onChange={(e) => setFireworks(e.target.checked)} tabIndex={p.id === shown.id ? 0 : -1} />
                  <span aria-hidden />New Year fireworks over the town
                </label>
              )}
            </div>
          ))}
        </div>
        <div className={styles.act}>
        {modes && (
          <div className={styles.modes} role="radiogroup" aria-label="How to drive">
            {MODES.map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} data-on={mode === m || undefined} onClick={() => onMode(m)}>{label}</button>
            ))}
          </div>
        )}
        <button type="button" className={styles.drive} onClick={() => go(shown)}>
          {friends ? "Make or join a room" : `Drive ${shown.short}`}
        </button>
        <p className={`${styles.hint} ${friends ? "" : styles.keyHint}`}>{friends ? "Rooms with friends start at the bottom of the churam." : "or press Enter"}</p>
        </div>
        <div className={styles.else}>
          <p>Places</p>
          <div className={styles.links}>
            {places.map((p) => ( // (all of them, the shown one marked: the row keeps its size, so nothing above it moves)
              <button key={p.id} type="button" aria-current={p.id === shown.id || undefined} onClick={() => { setHover(null); setSel(p.id); }}>{p.short}</button>
            ))}
          </div>
        </div>
      </aside>

      <footer className={styles.keys} aria-hidden>
        <span><kbd>Hover</kbd>see the place</span><span><kbd>Click</kbd>drive there</span>
        <span><kbd>← →</kbd>next place</span><span><kbd>Esc</kbd>back</span>
      </footer>
      <div className={styles.fade} aria-hidden />
    </div>
  );
}

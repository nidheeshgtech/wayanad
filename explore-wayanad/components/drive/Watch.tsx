"use client";
/**
 * Watch me drive. A driver shares their link (`WatchShare`, in the pause menu while they're in a room); a friend opens it,
 * presses Start watching on the title screen and sees that driver's car live (lib/watch, lib/net watchDriver), with
 * `WatchBar` along the top: who, how fast, where, or that they've stopped playing. Nothing to drive meanwhile.
 */
import { useEffect, useState } from "react";
import { game } from "@/lib/game";
import { net, watchLink } from "@/lib/net";
import { setBorrow } from "@/lib/choice";
import { mark } from "@/lib/stats";
import styles from "./Watch.module.scss";

/** The live bar while watching: polls the room's news (no React state per frame). */
export function WatchBar() {
  const [, setV] = useState(0);
  useEffect(() => {
    document.documentElement.dataset.watching = "";
    let car = "", last = -1;
    const t = setInterval(() => {
      const W = net.watching; if (!W) return;
      const key = `${W.car.car}:${W.car.colour}`;
      if (W.id && key !== car) { car = key; setBorrow({ ...W.car }); } // (their car, not saved and not sent)
      const v = net.version * 1000 + Math.round(game.speed * 36) + Math.round(game.km * 10) * 7;
      if (v !== last) { last = v; setV(v); }
    }, 400);
    return () => { clearInterval(t); delete document.documentElement.dataset.watching; setBorrow(null); };
  }, []);
  const W = net.watching;
  if (!W) return null;
  const who = W.name || "your friend";
  return (
    <div className={styles.bar} role="status" aria-live="polite">
      {W.id ? <>
        <i className={styles.dot}>LIVE</i>
        <span>Watching <b>{who}</b> · {Math.round(Math.abs(game.speed) * 36)} km/h · {W.leg === 1 ? "forest road" : game.place || "the churam"}</span>
      </> : <span className={styles.wait}>{net.status !== "live" ? "Connecting…" : W.seen ? `${who} has stopped driving. Waiting for them…` : "Waiting for your friend to drive…"}</span>}
      <a href="/">Drive yourself</a>
    </div>
  );
}

/** The title screen's words when you've opened someone's watch link. */
export function WatchIntro({ enabled }: { enabled: boolean }) {
  return enabled
    ? <p className={styles.intro}>Your friend sent you a <b>live link</b>. Press Start to watch them drive the churam right now, from behind their car. <b>C</b> changes the camera.</p>
    : <p className={styles.intro}>Watching live isn&apos;t available here. <a href="/">Drive yourself</a></p>;
}

/** Share your Watch me drive link (while you're in a room). */
export function WatchShare({ className }: { className?: string }) {
  const [done, setDone] = useState("");
  const share = async () => {
    const url = watchLink(); if (!url) return;
    mark("watch-share");
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) { try { await nav.share({ title: "Watch me drive", text: `Watch me drive the Thamarassery Churam live${game.driver ? ` (${game.driver})` : ""}:`, url }); return; } catch (e) { if ((e as DOMException).name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(url); setDone("Link copied"); setTimeout(() => setDone(""), 2500); } catch {}
  };
  if (!net.enabled || net.status === "off" || net.watching) return null;
  return <button type="button" className={className} onClick={() => void share()}>{done || "📡 Watch me live"}</button>;
}

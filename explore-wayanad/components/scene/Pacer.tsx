"use client";
import { useEffect } from "react";
import { advance, useThree } from "@react-three/fiber";

/** Phones (the lite tier): at most one frame per ~60 Hz refresh. A 120 Hz phone (most Android flagships; Safari
 * already holds pages to 60) would otherwise draw the whole scene twice as often for no visible gain and heat up.
 * The Canvas runs with frameloop="never" and this drives it: a frame is drawn only when ≥ 10 ms have passed, so
 * 60 and 90 Hz screens draw every refresh and 120/144 Hz screens every other one. R3F's frame delta comes from the
 * timestamp (seconds) handed to advance(), so motion speed is unchanged. */
export default function Pacer() {
  const get = useThree((s) => s.get);
  useEffect(() => {
    let raf = 0, last = -1e9;
    get().clock.elapsedTime = performance.now() / 1000; // (delta = timestamp − elapsedTime: no huge first step)
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 10) return;
      last = t;
      advance(t / 1000, true, get());
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [get]);
  return null;
}

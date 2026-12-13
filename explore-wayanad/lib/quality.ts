/**
 * Graphics quality: Auto (default) or a fixed High / Medium / Low, chosen in drive mode's settings and remembered.
 * Levels go from the best (0) down; each trades a little looks for speed, render resolution first, then forest
 * density, then shadows; `people` scales how many real 3D people there are (walkers by the road, people in the
 * traffic: components/scene/Pedestrians, lib/crew), down to none on the lowest. components/scene/Quality.tsx applies them and, on Auto, picks the level from the frame times.
 */
export type QualityMode = "auto" | "high" | "medium" | "low";
export const LEVELS = [
  { dpr: 2, forest: 1, shadows: true, people: 1 },     // 0 high
  { dpr: 1.75, forest: 1, shadows: true, people: 1 },  // 1
  { dpr: 1.5, forest: 1, shadows: true, people: 0.8 },   // 2 medium
  { dpr: 1.25, forest: 0.85, shadows: true, people: 0.6 }, // 3
  { dpr: 1, forest: 0.7, shadows: false, people: 0.35 },  // 4 low
  { dpr: 0.85, forest: 0.55, shadows: false, people: 0.15 }, // 5 lowest (auto only)
];
/** The lite tier (phones): no shadows already, and a sharp picture matters more on a small high-density screen than
 * forest density, so the forest thins first; the last two steps (auto only) lower the resolution too, for the weakest
 * phones, which otherwise stayed stuck below 30 fps at the bottom of the ladder. */
export const LITE_LEVELS = [
  { dpr: 2, forest: 0.9, shadows: false, people: 1 },
  { dpr: 1.75, forest: 0.8, shadows: false, people: 0.85 },
  { dpr: 1.5, forest: 0.75, shadows: false, people: 0.7 },
  { dpr: 1.5, forest: 0.65, shadows: false, people: 0.5 },
  { dpr: 1.25, forest: 0.6, shadows: false, people: 0.3 },
  { dpr: 1.25, forest: 0.55, shadows: false, people: 0 },
  { dpr: 1.1, forest: 0.5, shadows: false, people: 0 },   // (auto only)
  { dpr: 1, forest: 0.45, shadows: false, people: 0 },    // (auto only)
  { dpr: 0.9, forest: 0.35, shadows: false, people: 0 },  // (auto only: weak phones, lib/device)
  { dpr: 0.8, forest: 0.28, shadows: false, people: 0 },  // (auto only: weak phones)
];
/** Phones never render above this pixel ratio, whatever the level says. A fast phone used to climb to the top level
 * (2×) and hold it for the whole drive: it never stutters, so auto quality never stepped down, but it ran flat out and
 * got hot. On a phone-sized screen 1.5× looks nearly the same for ~45% fewer pixels. */
export const LITE_MAX_DPR = 1.5;
/** Phones: after this many seconds of driving, auto quality steps down once and stops trying to climb (heat builds up
 * over minutes, which frame times don't show until the phone throttles). */
export const LITE_COOL_AFTER = 180;
/** Where a weak phone's auto quality starts (lib/device): the plain lite floor, with the two weak steps below it. */
export const WEAK_START = LITE_LEVELS.length - 3;
export const FIXED: Record<Exclude<QualityMode, "auto">, number> = { high: 0, medium: 2, low: 4 };

type QualityState = { mode: QualityMode; level: number; people: number; forest: number };
const read = (): QualityMode => {
  try {
    const q = new URLSearchParams(location.search).get("q"); // ?q=high|medium|low|auto (testing)
    const v = q ?? localStorage.getItem("wayanad-quality");
    return v === "high" || v === "medium" || v === "low" || v === "auto" ? v : "auto";
  } catch { return "auto"; }
};
/** One object for the page (the settings live in the DOM, the scene reads them). */
export const quality: QualityState = ((globalThis as { __wayanadQuality?: QualityState }).__wayanadQuality ??= { mode: typeof window === "undefined" ? "auto" : read(), level: 0, people: 1, forest: 1 });

export function setQualityMode(mode: QualityMode) {
  quality.mode = mode;
  try { localStorage.setItem("wayanad-quality", mode); } catch {}
}

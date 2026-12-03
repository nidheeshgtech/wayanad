/**
 * Today's festival (data/festivals), on the clock in India; `?fest=<id>` shows one on any day (for checking the looks).
 * New Year's midnight: `newYearAt` is when the fireworks go up (components/scene/Fireworks).
 */
import { FESTIVALS, type Festival } from "@/data/festivals";

/** The date in India now, "2026-12-03". */
export const indiaDay = (ms = Date.now()) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

export function festival(ms = Date.now()): Festival | null {
  if (typeof location !== "undefined") {
    const q = new URLSearchParams(location.search).get("fest");
    if (q) return FESTIVALS.find((f) => f.id === q) ?? null;
  }
  const d = indiaDay(ms);
  return FESTIVALS.find((f) => d >= f.from && d <= f.to) ?? null;
}

/** The coming New Year's midnight in India (ms), if it's within the next day; else null. */
export function newYearAt(ms = Date.now()) {
  const y = new Date(ms + 5.5 * 3600_000).getUTCFullYear() + 1, at = Date.UTC(y, 0, 1) - 5.5 * 3600_000;
  return at - ms < 24 * 3600_000 && at - ms > -10 * 60_000 ? at : null;
}

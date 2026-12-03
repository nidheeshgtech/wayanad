/**
 * Open or closed now (data/spots, on the clock in India), with our own overrides from the room server (lib/live:
 * a closure or a note we've posted). Words for the big map and the start screen.
 */
import { SPOTS, type Spot } from "@/data/spots";
import { live } from "@/lib/live";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hm = (h: number) => { const H = Math.floor(h), M = Math.round((h - H) * 60), ap = H < 12 ? "am" : "pm", h12 = H % 12 || 12; return M ? `${h12}:${String(M).padStart(2, "0")} ${ap}` : `${h12} ${ap}`; };

export type SpotNow = { spot: Spot; open: boolean; words: string; note: string; ours: boolean };

export function spotNow(spot: Spot, ms = Date.now()): SpotNow {
  const india = new Date(ms + 5.5 * 3600_000), day = india.getUTCDay(), h = india.getUTCHours() + india.getUTCMinutes() / 60;
  const o = live.spots?.[spot.id], ours = !!o && Date.now() - live.skew < o.until;
  if (ours && o.closed) return { spot, open: false, words: "Closed now", note: o.note, ours };
  const note = ours ? o.note : "";
  if (spot.closedOn?.includes(day)) return { spot, open: false, words: `Closed ${DAYS[day]}s`, note, ours };
  const now = spot.hours.find(([a, b]) => h >= a && h < b);
  if (now) return { spot, open: true, words: `Open · till ${hm(now[1])}`, note, ours };
  const next = spot.hours.find(([a]) => h < a);
  return { spot, open: false, words: next ? `Opens ${hm(next[0])}` : "Closed for today", note, ours };
}
export const spotsNow = (ms = Date.now()) => SPOTS.map((s) => spotNow(s, ms));

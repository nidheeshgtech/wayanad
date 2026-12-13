/**
 * Christmas Night: a way to play picked on the map (components/drive/MapScreen), in the season only. Sulthan Bathery
 * dressed for Christmas (components/scene/ChristmasBathery, and the Christmas market on its Market Road:
 * components/scene/TownLife with scene/christmasKit), the night, carols on the radio (lib/radio) and, if you want them,
 * New Year fireworks over the town (components/scene/Fireworks). Nothing else in the game changes: the churam, the other
 * towns and the driving are as ever, and switching back (any other place on the map) puts your own time of day back.
 * Not kept between visits: each drive picks its way on the map. `?xmas=1` with `?at=bathery` for filming and testing.
 */
import { indiaDay } from "@/lib/festival";
import { THEMES, theme, type ThemeName } from "@/lib/theme";

type XmasState = { on: boolean; fireworks: boolean; saved: { name: ThemeName; auto: boolean; k: number } | null };
export const xmas: XmasState = ((globalThis as { __wayanadXmas?: XmasState }).__wayanadXmas ??= { on: false, fireworks: true, saved: null });

const subs = new Set<() => void>();
/** For React (useSyncExternalStore): told when Christmas Night goes on or off. */
export function subscribeXmas(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export const xmasOn = () => xmas.on;

/** Christmas Night on (the night, at once) or off (your own time of day back, as it was). */
export function setChristmas(on: boolean, fireworks = xmas.fireworks) {
  xmas.fireworks = fireworks;
  if (on === xmas.on) return;
  xmas.on = on;
  if (on) {
    xmas.saved = { name: theme.name, auto: theme.auto, k: theme.k };
    theme.name = "night"; theme.auto = false; theme.k = THEMES.indexOf("night");
  } else if (xmas.saved) {
    theme.name = xmas.saved.name; theme.auto = xmas.saved.auto; theme.k = xmas.saved.k; xmas.saved = null;
  }
  subs.forEach((f) => f());
}

/** The map shows Christmas Night from 1 December to 6 January (India), or any day with ?xmas=1. */
export function christmasSeason(ms = Date.now()) {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("xmas") === "1") return true;
  const md = indiaDay(ms).slice(5);
  return md >= "12-01" || md <= "01-06";
}
/** ?xmas=1 in the address (filming, testing): Christmas Night from the start. */
export const xmasFromUrl = () => typeof location !== "undefined" && new URLSearchParams(location.search).get("xmas") === "1";

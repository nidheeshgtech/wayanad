/**
 * The carols on Christmas Night's radio station (lib/radio, "Bathery Carols"): tunes long in the public domain
 * (Jingle Bells, 1857; We Wish You a Merry Christmas, traditional; Silent Night, 1818), written out here as notes and
 * played in WebAudio as the car drives, like the radio's other music: no recordings.
 * `notes`: [MIDI note, length in eighths] in order (0 = a rest). `chords`: one per bar of `meter` eighths.
 * `eighth`: seconds per eighth note. `bells`: sleigh bells along. `times`: how often it goes round.
 */
export type Carol = { title: string; eighth: number; meter: number; notes: [number, number][]; chords: number[][]; bells: boolean; times: number };

const G = [55, 59, 62], C = [52, 55, 60], D7 = [50, 54, 57, 60], A = [52, 57, 61], EM = [52, 55, 59], D = [50, 54, 57], F = [53, 57, 60], CC = [48, 52, 55, 60], GG = [50, 55, 59];

const jingleA: [number, number][] = [[71, 2], [71, 2], [71, 4], [71, 2], [71, 2], [71, 4], [71, 2], [74, 2], [67, 3], [69, 1], [71, 8]];
const jingleB: [number, number][] = [[72, 2], [72, 2], [72, 3], [72, 1], [72, 2], [71, 2], [71, 2], [71, 1], [71, 1]];
const wish: [number, number][] = [
  [0, 4], [62, 2],
  [67, 2], [67, 1], [69, 1], [67, 1], [66, 1], [64, 2], [64, 2], [64, 2],
  [69, 2], [69, 1], [71, 1], [69, 1], [67, 1], [66, 2], [62, 2], [62, 2],
  [71, 2], [71, 1], [72, 1], [71, 1], [69, 1], [67, 2], [64, 2], [62, 1], [62, 1],
  [64, 2], [69, 2], [66, 2], [67, 4], [62, 2],
];
const silentA: [number, number][] = [[67, 3], [69, 1], [67, 2], [64, 6]];
const silentB: [number, number][] = [[69, 4], [69, 2], [72, 3], [71, 1], [69, 2]];

export const CAROLS: Carol[] = [
  {
    title: "Jingle Bells", eighth: 0.227, meter: 8, bells: true, times: 2,
    notes: [...jingleA, ...jingleB, [71, 2], [69, 2], [69, 2], [71, 2], [69, 4], [74, 4], ...jingleA, ...jingleB, [74, 2], [74, 2], [72, 2], [69, 2], [67, 8]],
    chords: [G, G, G, G, C, G, A, D7, G, G, G, G, C, G, D7, G],
  },
  {
    title: "We Wish You a Merry Christmas", eighth: 0.2, meter: 6, bells: true, times: 3,
    notes: wish,
    chords: [G, G, C, D, G, EM, C, D, G],
  },
  {
    title: "Silent Night", eighth: 0.36, meter: 6, bells: false, times: 1,
    notes: [...silentA, ...silentA, [74, 4], [74, 2], [71, 6], [72, 4], [72, 2], [67, 6], ...silentB, ...silentA, ...silentB, ...silentA,
      [74, 4], [74, 2], [77, 3], [74, 1], [71, 2], [72, 6], [76, 6], [72, 3], [67, 1], [64, 2], [67, 3], [65, 1], [62, 2], [60, 12]],
    chords: [CC, CC, CC, CC, GG, GG, CC, CC, F, F, CC, CC, F, F, CC, CC, GG, GG, CC, CC, CC, GG, CC, CC],
  },
];

/** A carol as onsets by eighth: what starts on each step (the whole tune `times` over), and its length in eighths. */
const cache = new Map<number, { at: Map<number, [number, number]>; length: number }>();
export function carolSteps(k: number) {
  const hit = cache.get(k); if (hit) return hit;
  const c = CAROLS[k], at = new Map<number, [number, number]>(), one = c.notes.reduce((n, [, l]) => n + l, 0);
  for (let r = 0; r < c.times; r++) { let i = r * one; for (const [m, l] of c.notes) { if (m) at.set(i, [m, l]); i += l; } }
  const out = { at, length: one * c.times };
  cache.set(k, out); return out;
}

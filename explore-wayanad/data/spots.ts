/**
 * Tourist spots near the drive and their usual hours (lib/spots says open or closed now, on the clock in India). These
 * are the usual hours from public listings, marked verify: spots close for rain, elephants, fire season and repairs, so
 * we post real closures ourselves from the room server (POST /live/spot), and the game says "check before you go".
 *
 * `road` / `s`: where it is on the drive's roads (lib/streets' names, units of 10 m) for the big map; `off`: how far off
 * the road it is, in km, when it isn't on it. `hours`: [open, close] in hours (9.5 = 9:30), several for a split day.
 * `closedOn`: weekdays it's shut (0 Sunday … 6 Saturday).
 */
export type Spot = { id: string; name: string; road: "churam" | "forest"; s: number; off?: number; hours: [number, number][]; closedOn?: number[]; icon: string; verify: true };

export const SPOTS: Spot[] = [
  { id: "pookode", name: "Pookode Lake", road: "churam", s: 1483, hours: [[9, 17.5]], icon: "🛶", verify: true },
  { id: "soochipara", name: "Soochipara Falls", road: "churam", s: 2196, off: 14, hours: [[9, 17]], icon: "💧", verify: true },
  { id: "banasura", name: "Banasura Sagar Dam", road: "churam", s: 2809, off: 21, hours: [[9, 17]], icon: "🏞", verify: true },
  { id: "edakkal", name: "Edakkal Caves", road: "forest", s: 2, off: 12, hours: [[9, 16]], closedOn: [1], icon: "🪨", verify: true },
  { id: "kuruva", name: "Kuruva Island", road: "forest", s: 2, off: 33, hours: [[9, 15]], icon: "🎋", verify: true },
  { id: "muthanga", name: "Muthanga safari", road: "forest", s: 1391, hours: [[7, 10], [15, 17]], icon: "🐘", verify: true },
];

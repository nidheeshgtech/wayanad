import type { CatmullRomCurve3 } from "three";

/**
 * What stands solid beside the road — tree trunks (components/scene/Vegetation), boulders (Props), the towns'
 * buildings (Town) and the Christmas tree (ChristmasBathery) — for driving off the road (lib/carPhysics, PlayerCar) and
 * walking (components/drive/OnFoot): you go between them, not through them. Each road (curve) has its own set, filled
 * in as the scenery is built (trees come a species at a time after the start screen; till then that ground is open,
 * as it looks). Circles (x, z, radius) and building footprints (rings), bucketed on a grid. Units of 10 m.
 */
type Ring = { x: number; z: number }[];
type Set_ = { circles: Map<number, number[]>; rings: Map<number, Ring[]>; extra: Map<string, number[]> };
const CELL = 2;
const sets = new WeakMap<CatmullRomCurve3, Set_>();
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const setOf = (curve: CatmullRomCurve3) => { let s = sets.get(curve); if (!s) { s = { circles: new Map(), rings: new Map(), extra: new Map() }; sets.set(curve, s); } return s; };

/** Trunks, boulders, posts: [x, z, r, x, z, r, …]. */
export function addCircles(curve: CatmullRomCurve3, flat: ArrayLike<number>) {
  const S = setOf(curve);
  for (let i = 0; i + 2 < flat.length; i += 3) {
    const k = key(Math.floor(flat[i] / CELL), Math.floor(flat[i + 1] / CELL));
    let a = S.circles.get(k); if (!a) { a = []; S.circles.set(k, a); }
    a.push(flat[i], flat[i + 1], flat[i + 2]);
  }
}
/** Buildings' footprints (each a closed ring, no repeated last point). */
export function addRings(curve: CatmullRomCurve3, rings: Ring[]) {
  const S = setOf(curve);
  for (const r of rings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of r) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    x0 -= 0.4; x1 += 0.4; z0 -= 0.4; z1 += 0.4; // (found from a neighbouring cell too, for anything this close to it)
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
      const k = key(cx, cz); let a = S.rings.get(k); if (!a) { a = []; S.rings.set(k, a); } a.push(r);
    }
  }
}
/** A few named circles that come and go (the Christmas tree, while Christmas is on): `null` takes them away. */
export function setExtra(curve: CatmullRomCurve3, name: string, flat: number[] | null) {
  const S = setOf(curve); if (flat) S.extra.set(name, flat); else S.extra.delete(name);
}

/** Is there anything solid within `r` of (x, z)? */
export function solidAt(curve: CatmullRomCurve3, x: number, z: number, r: number) {
  const S = sets.get(curve); if (!S) return false;
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), reach = Math.ceil(0.6 / CELL);
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
    const a = S.circles.get(key(cx + dx, cz + dz));
    if (a) for (let i = 0; i < a.length; i += 3) { const ex = a[i] - x, ez = a[i + 1] - z, rr = a[i + 2] + r; if (ex * ex + ez * ez < rr * rr) return true; }
  }
  for (const ring of S.rings.get(key(cx, cz)) ?? []) if (nearRing(ring, x, z, r)) return true;
  for (const a of S.extra.values()) for (let i = 0; i + 2 < a.length; i += 3) { const ex = a[i] - x, ez = a[i + 1] - z, rr = a[i + 2] + r; if (ex * ex + ez * ez < rr * rr) return true; }
  return false;
}
function nearRing(ring: Ring, x: number, z: number, r: number) {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
    best = Math.min(best, (a.x + ex * t - x) ** 2 + (a.z + ez * t - z) ** 2);
  }
  return inside || best < r * r;
}

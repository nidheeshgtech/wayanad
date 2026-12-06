import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from "three";

/**
 * What of a wheel doesn't turn with it. A wheel cut or taken from a model often carries things that sit inside it but
 * don't roll: the brake caliper, a strip of the suspension arm, a piece of the arch liner. Turned with the wheel they
 * read as a red block circling the hub and a wheel wobbling on its axle. Each separate piece (its triangles joined by
 * shared corners) is measured round the axle — the wheel's own frame: axle along x, centre at the origin — and one
 * that covers only part of the turn (the tyre, rim, disc and hub go all the way round) is held still. Spokes also cover
 * only part of the turn, but come as several copies of one shape: those stay with the wheel.
 *
 * Returns the geometry that turns and the one that's held (null when nothing is), both non-indexed.
 */
const BINS = 24, PART = 15, COPIES = 3;
export function splitStill(geometry: BufferGeometry): { spin: BufferGeometry; still: BufferGeometry | null } {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, pos = g.getAttribute("position"), n = pos.count;
  if (n < 9) return { spin: g, still: null };
  // corners joined where they meet (welded by position)
  const ids = new Map<string, number>(), parent: number[] = [], vid = new Int32Array(n);
  const find = (a: number) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let i = 0; i < n; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    let v = ids.get(k); if (v === undefined) { v = parent.length; parent.push(v); ids.set(k, v); }
    vid[i] = v;
  }
  for (let t = 0; t < n; t += 3) { const a = find(vid[t]); parent[find(vid[t + 1])] = a; parent[find(vid[t + 2])] = a; }
  let reach = 0; for (let i = 0; i < n; i++) reach = Math.max(reach, Math.hypot(pos.getY(i), pos.getZ(i)));
  // each piece: how many corners, and which slices of the turn it covers
  const pieces = new Map<number, { n: number; bins: Set<number> }>(), of = new Int32Array(n / 3);
  for (let t = 0; t < n; t += 3) {
    const r = find(vid[t]); of[t / 3] = r;
    let p = pieces.get(r); if (!p) { p = { n: 0, bins: new Set() }; pieces.set(r, p); }
    for (let k = 0; k < 3; k++) {
      const y = pos.getY(t + k), z = pos.getZ(t + k); p.n++;
      if (Math.hypot(y, z) > reach * 0.05) p.bins.add(Math.floor(((Math.atan2(z, y) + Math.PI) / (2 * Math.PI)) * BINS) % BINS);
    }
  }
  const partial = [...pieces.entries()].filter(([, p]) => p.bins.size < PART);
  const copies = new Map<number, number>(); for (const [, p] of partial) copies.set(p.n, (copies.get(p.n) ?? 0) + 1);
  const hold = new Set(partial.filter(([, p]) => (copies.get(p.n) ?? 0) < COPIES && p.n < n * 0.4).map(([r]) => r));
  if (!hold.size) return { spin: g, still: null };
  const pick = (keep: (tri: number) => boolean) => {
    const out = new BufferGeometry(), tris: number[] = [];
    for (let t = 0; t < n / 3; t++) if (keep(t)) tris.push(t);
    for (const name of Object.keys(g.attributes)) {
      const a = g.getAttribute(name) as BufferAttribute, s = a.itemSize, f = new Float32Array(tris.length * 3 * s);
      tris.forEach((t, j) => { for (let k = 0; k < 3 * s; k++) f[j * 3 * s + k] = a.array[t * 3 * s + k]; });
      out.setAttribute(name, new BufferAttribute(f, s, a.normalized));
    }
    return out;
  };
  return { spin: pick((t) => !hold.has(of[t])), still: pick((t) => hold.has(of[t])) };
}

/**
 * A wheel's own axle and centre, from its shape (the wheel's frame: axle meant to be x, centre the origin). A model's
 * front wheels are often modelled turned a little (toe, a touch of steer) or leaned (camber), and its centre guessed
 * from a box is a few millimetres out: turned about x through the origin such a wheel wobbles as it rolls. The axle is
 * the direction the wheel is thinnest in (the least spread of its corners); the centre, the middle of a circle fitted
 * to its outermost corners (the tread) in the plane square to it. Returns the turn that lays the axle along x (to be
 * baked into the wheel's geometry) and where the centre is, in the frame after that turn, with how far off it was.
 */
export function trueAxle(geometries: BufferGeometry[]) {
  const pts: number[] = [];
  for (const g of geometries) { const p = g.getAttribute("position"); for (let i = 0; i < p.count; i++) pts.push(p.getX(i), p.getY(i), p.getZ(i)); }
  const n = pts.length / 3;
  if (n < 12) return null;
  let mx = 0, my = 0, mz = 0; for (let i = 0; i < n; i++) { mx += pts[i * 3]; my += pts[i * 3 + 1]; mz += pts[i * 3 + 2]; }
  mx /= n; my /= n; mz /= n;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const d = [pts[i * 3] - mx, pts[i * 3 + 1] - my, pts[i * 3 + 2] - mz];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += d[a] * d[b];
  }
  const axle = leastSpread(C);
  if (axle[0] < 0) { axle[0] *= -1; axle[1] *= -1; axle[2] *= -1; }
  const tilt = Math.acos(Math.min(1, axle[0])) * (180 / Math.PI);
  // the turn taking the axle onto +x (about the axis square to both)
  const ax = new Vector3(...axle), q = new Quaternion().setFromUnitVectors(ax, new Vector3(1, 0, 0));
  // the tread's circle, after the turn, in y–z
  const v = new Vector3(); let reach = 0;
  const yz: number[] = [];
  for (let i = 0; i < n; i++) { v.set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]).applyQuaternion(q); yz.push(v.y, v.z); reach = Math.max(reach, Math.hypot(v.y, v.z)); }
  let Sx = 0, Sy = 0, Sxx = 0, Syy = 0, Sxy = 0, Sxxx = 0, Syyy = 0, Sxyy = 0, Sxxy = 0, N = 0;
  for (let i = 0; i < n; i++) {
    const x = yz[i * 2], y = yz[i * 2 + 1]; if (Math.hypot(x, y) < reach * 0.88) continue;
    N++; Sx += x; Sy += y; Sxx += x * x; Syy += y * y; Sxy += x * y; Sxxx += x * x * x; Syyy += y * y * y; Sxyy += x * y * y; Sxxy += x * x * y;
  }
  let cy = 0, cz = 0;
  if (N > 8) {
    const A = Sxx - Sx * Sx / N, B = Sxy - Sx * Sy / N, D2 = Syy - Sy * Sy / N, E = 0.5 * (Sxxx + Sxyy - Sx * (Sxx + Syy) / N), F = 0.5 * (Syyy + Sxxy - Sy * (Sxx + Syy) / N), det = A * D2 - B * B;
    if (Math.abs(det) > 1e-18) { cy = (E * D2 - B * F) / det; cz = (A * F - B * E) / det; }
  }
  // (a fit gone wild — a part-wheel, a strange shape — is no better than the box: keep the box's)
  if (Math.hypot(cy, cz) > reach * 0.1) { cy = 0; cz = 0; }
  return { q, centre: new Vector3(0, cy, cz), tilt };
}
/** The unit direction of least spread of a 3×3 scatter matrix (row-major), by Jacobi rotations. */
function leastSpread(C: number[]): [number, number, number] {
  const a = [[C[0], C[1], C[2]], [C[3], C[4], C[5]], [C[6], C[7], C[8]]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, r] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(a[p][r]) < 1e-20) continue;
      const th = 0.5 * Math.atan2(2 * a[p][r], a[r][r] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][r]; a[k][p] = c * x - s * y; a[k][r] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[r][k]; a[p][k] = c * x - s * y; a[r][k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][r]; V[k][p] = c * x - s * y; V[k][r] = s * x + c * y; }
    }
  }
  let best = 0; for (let k = 1; k < 3; k++) if (a[k][k] < a[best][best]) best = k;
  const out: [number, number, number] = [V[0][best], V[1][best], V[2][best]], l = Math.hypot(...out) || 1;
  return [out[0] / l, out[1] / l, out[2] / l];
}

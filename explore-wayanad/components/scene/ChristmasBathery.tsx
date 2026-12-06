"use client";
/**
 * Christmas Night in Sulthan Bathery (lib/christmas): the town's own streets, shops and bus stand as ever, dressed the
 * way Kerala towns dress for Christmas. Paper star lanterns at the shop fronts and over the road, gold fairy lights
 * along the roof lines and strung across the road and down it, lamp posts with a star and lights wound round them,
 * "Merry Christmas" banners in Malayalam and English, plum cake boards at the bakeries, the town's Christmas tree with
 * its gifts and Christmas Papa beside it (another waves at the crossing), a sign to the Christmas market on Market Road
 * (the market itself: TownLife), warm mist low over the road, and, if you asked for them, fireworks over the town.
 * Only in Christmas Night and only here: loaded on its own (Scene, React.lazy) and gone when you switch back.
 * The tree stands where the town has room for it: the nearest open ground to the road, found from the lots' outlines.
 * About 45 draws in all; the lights, however many, are one.
 */
import { useEffect, useMemo } from "react";
import { setExtra } from "@/lib/solids";
import { useFrame, useThree } from "@react-three/fiber";
import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SECTION, forestRoad, height, roadDistance } from "@/lib/terrain";
import { townLots, streetLots, type Lot } from "./realTowns";
import { BATHERY, frameAt, townClear } from "@/lib/townLife";
import { STREET, streetDistance, streetDefs, streets } from "@/lib/streets";
import { FLOOR } from "./townKit";
import { setLights } from "@/lib/neon";
import { nightness } from "@/lib/theme";
import { game } from "@/lib/game";
import { xmas } from "@/lib/christmas";
import { announce } from "@/lib/score";
import { launchFireworks } from "./Fireworks";
import { bake } from "./stopKit";
import { GOLD, ML, M, STAR_COLOURS, WARM, boardMat, christmasPapa, christmasTree, fairyLights, gifts, glowTexture, lanternGeometry, pushCol } from "./christmasKit";

const TOWN = { from: 0, to: 66 };            // Bathery along the forest road (units from its west end)
const FRONT = 0.78;                          // the shop fronts, from the centre line
const STRING_EVERY = 2.0, STRING_H = 0.5;    // the lights across the road: how often, how high over it
const POST_EVERY = 4.5, POST_AT = SECTION.half + 0.22;
const FIREWORKS_EVERY = 75;                  // s between shows while you're in town

/** Distance from a point to a lot's outline (negative inside). */
function lotDistance(lot: Lot, x: number, z: number) {
  const r = lot.ring; let inside = false, best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[j], b = r[i];
    if ((b.z > z) !== (a.z > z) && x < ((a.x - b.x) * (z - b.z)) / (a.z - b.z) + b.x) inside = !inside;
    const dx = a.x - b.x, dz = a.z - b.z, len = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - b.x) * dx + (z - b.z) * dz) / len));
    best = Math.min(best, Math.hypot(x - (b.x + dx * t), z - (b.z + dz * t)));
  }
  return inside ? -best : best;
}

export default function ChristmasBathery({ curve }: { curve: CatmullRomCurve3 }) {
  const size = useThree((s) => s.size), dpr = useThree((s) => s.viewport.dpr);
  const built = useMemo(() => {
    const root = new Group(); root.name = "christmas-bathery";
    const L = curve.getLength(), places = forestRoad()?.places ?? [];
    const lots = [...townLots(curve, "forest", places).filter((l) => l.town === "Sulthan Bathery"), ...streetLots(curve)];
    const lightPos: number[] = [], lightCol: number[] = [], bigPos: number[] = [], bigCol: number[] = [];
    const neonLights: { x: number; y: number; z: number; color: Color; power: number }[] = [];
    const lanterns: { p: Vector3; yaw: number; c: number; r: number }[] = [];
    const bulb = (v: Vector3, hex: number, k = 1) => { lightPos.push(v.x, v.y, v.z); pushCol(lightCol, hex, k); };
    const glow = (v: Vector3, hex: number, k = 1) => { bigPos.push(v.x, v.y, v.z); pushCol(bigCol, hex, k); };
    const frame = (s: number) => frameAt(curve, s);
    const goldish = (i: number) => (i % 7 === 3 ? WARM : GOLD);

    // ---- the shops: lights along the roof line facing the road, a second string over the shop fronts, a star lantern
    for (const lot of lots) {
      const r = lot.ring, top = lot.y + lot.floors * FLOOR + 0.006;
      let bi = 0, bs = -Infinity;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], mx = (a.x + b.x) / 2 - lot.centre.x, mz = (a.z + b.z) / 2 - lot.centre.z, len = Math.hypot(mx, mz) || 1;
        const sc = (mx * lot.toRoad.x + mz * lot.toRoad.z) / len; if (sc > bs) { bs = sc; bi = i; }
      }
      const a = r[bi], b = r[(bi + 1) % r.length], len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.round(len / 0.03));
      for (let k = 0; k <= n; k++) { const u = k / n, x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u; bulb(new Vector3(x, top, z), goldish(k)); }
      if (lot.kind !== "house") {
        // over the shop front, drooping a little
        for (let k = 0; k <= n; k++) { const u = k / n, x = a.x + (b.x - a.x) * u + lot.toRoad.x * 0.02, z = a.z + (b.z - a.z) * u + lot.toRoad.z * 0.02; bulb(new Vector3(x, lot.y + 0.31 - 0.02 * Math.sin(Math.PI * u), z), goldish(k + 2), 0.9); }
        const mid = new Vector3((a.x + b.x) / 2 + lot.toRoad.x * 0.05, lot.y + 0.42, (a.z + b.z) / 2 + lot.toRoad.z * 0.05);
        lanterns.push({ p: mid, yaw: Math.atan2(lot.toRoad.x, lot.toRoad.z), c: STAR_COLOURS[Math.abs(Math.round(mid.x * 7 + mid.z * 3)) % STAR_COLOURS.length], r: 0.05 });
        glow(mid, 0xffd27a, 0.7);
        // the bakeries: plum cake on a board
        if (lot.use === "bakery" || lot.use === "confectionery") {
          const m = boardMat("plumcake", 512, 128, (x, W, H) => {
            x.fillStyle = "#7a0c1f"; x.fillRect(0, 0, W, H); x.strokeStyle = "#f6d34a"; x.lineWidth = 6; x.strokeRect(6, 6, W - 12, H - 12);
            x.fillStyle = "#fff"; x.textAlign = "center"; x.font = `700 40px ${ML}`; x.fillText("ക്രിസ്മസ് കേക്ക്", W / 2, 52, W - 30);
            x.font = "800 34px Arial,sans-serif"; x.fillStyle = "#f6d34a"; x.fillText("PLUM CAKE · ORDERS TAKEN", W / 2, 104, W - 30);
          });
          const sign = new Mesh(new PlaneGeometry(0.3, 0.075), m), at = new Vector3((a.x + b.x) / 2 + lot.toRoad.x * 0.04, lot.y + 0.52, (a.z + b.z) / 2 + lot.toRoad.z * 0.04);
          sign.position.copy(at); sign.rotation.y = Math.atan2(lot.toRoad.x, lot.toRoad.z); root.add(sign);
        }
      }
    }

    // ---- over the road: strings across, sagging, with a big lantern under every other one; two strands down the road
    const cross: { s: number; a: Vector3; b: Vector3; y: number }[] = [];
    for (let s = TOWN.from + 1, j = 0; s <= TOWN.to; s += STRING_EVERY, j++) {
      if (s > L - 2) break;
      const f = frame(s), a = f.p.clone().addScaledVector(f.left, FRONT), b = f.p.clone().addScaledVector(f.left, -FRONT), y = f.p.y + STRING_H;
      cross.push({ s, a, b, y });
      for (let i = 0; i <= 26; i++) {
        const u = i / 26, v = a.clone().lerp(b, u); v.y = y - 0.08 * Math.sin(Math.PI * u);
        bulb(v, goldish(i + j));
      }
      if (j % 2 === 0) {
        const mid = a.clone().lerp(b, 0.5); mid.y = y - 0.16;
        lanterns.push({ p: mid, yaw: Math.atan2(f.along.x, f.along.z), c: STAR_COLOURS[(j / 2) % STAR_COLOURS.length], r: 0.085 });
        glow(mid, 0xffd27a, 0.9);
        if (j % 4 === 0) neonLights.push({ x: mid.x, y: mid.y, z: mid.z, color: new Color(GOLD), power: 0.7 });
      }
    }
    for (let i = 1; i < cross.length; i++) for (const k of [0.32, 0.68]) {
      const p = cross[i - 1], q = cross[i];
      const pa = p.a.clone().lerp(p.b, k), qa = q.a.clone().lerp(q.b, k); pa.y = p.y - 0.08 * Math.sin(Math.PI * k); qa.y = q.y - 0.08 * Math.sin(Math.PI * k);
      for (let t = 1; t < 30; t++) { const u = t / 30, v = pa.clone().lerp(qa, u); v.y -= 0.05 * Math.sin(Math.PI * u); bulb(v, goldish(t + i), 0.85); }
    }

    // ---- Market Road (the Christmas market's street, lib/streets): gold strings across it on poles, a star lantern
    // under every other one, a strand down each side over the stalls
    for (const st of streets(curve)) {
      const prevs: Vector3[][] = [];
      const pole: BufferGeometry[] = [];
      for (let s = 2.5, j = 0; s <= st.length - 2.5; s += 2.2, j++) {
        const t = s / st.length, p = st.curve.getPointAt(t), tan = st.curve.getTangentAt(t).setY(0).normalize(), left = new Vector3(tan.z, 0, -tan.x), y = p.y - 0.588 + 0.016;
        const a = p.clone().addScaledVector(left, STREET.path + 0.02), b = p.clone().addScaledVector(left, -(STREET.path + 0.02));
        for (const e of [a, b]) pole.push(new CylinderGeometry(0.004, 0.005, 0.5, 5).translate(e.x, y + 0.25, e.z));
        const row: Vector3[] = [];
        for (let i = 0; i <= 18; i++) { const u = i / 18, v = a.clone().lerp(b, u); v.y = y + 0.48 - 0.07 * Math.sin(Math.PI * u); bulb(v, goldish(i + j)); row.push(v); }
        if (j % 2 === 0) { const mid = a.clone().lerp(b, 0.5); mid.y = y + 0.34; lanterns.push({ p: mid, yaw: Math.atan2(tan.x, tan.z), c: STAR_COLOURS[j % STAR_COLOURS.length], r: 0.06 }); glow(mid, 0xffd27a, 0.9); }
        if (j % 3 === 0) neonLights.push({ x: p.x, y: y + 0.4, z: p.z, color: new Color(GOLD), power: 0.6 });
        prevs.push(row);
      }
      for (let k = 1; k < prevs.length; k++) for (const i of [2, 16]) {
        const p = prevs[k - 1][i], q = prevs[k][i];
        for (let t = 1; t < 22; t++) { const u = t / 22, v = p.clone().lerp(q, u); v.y -= 0.05 * Math.sin(Math.PI * u); bulb(v, goldish(t + k), 0.85); }
      }
      if (pole.length) root.add(new Mesh(mergeGeometries(pole), M(0x2b2f33, { rough: 0.6, metal: 0.4 })));
    }

    // ---- lamp posts, both sides, out of the way of the bus stand, the pump, the crossing and Market Road's mouths
    const busy: [number, number, number][] = [ // s, side, reach
      [9.5, 1, 1.4], [BATHERY.busStand.s, 1, 1.3], [BATHERY.shelter.s, -1, 0.6], [BATHERY.signal, 1, 0.8], [BATHERY.signal, -1, 0.8],
      [BATHERY.autoStand.s, -1, 0.8], [BATHERY.police.s, -1, 0.6], ...BATHERY.carts.map((c) => [c.s, c.side, 0.5] as [number, number, number]),
      ...streetDefs("forest").flatMap((d) => [[d.from + 2, d.side, 3], [d.to - 2, d.side, 3]] as [number, number, number][]),
    ];
    const poles: BufferGeometry[] = [], heads: BufferGeometry[] = [];
    let pn = 0;
    for (let s = TOWN.from + 2; s <= TOWN.to - 1; s += POST_EVERY / 2) for (const side of [1, -1] as const) {
      if ((Math.round(s / (POST_EVERY / 2)) + (side > 0 ? 0 : 1)) % 2) continue; // (staggered)
      if (busy.some(([bs, bside, reach]) => bside === side && Math.abs(bs - s) < reach)) continue;
      const f = frame(s), at = f.p.clone().addScaledVector(f.left, side * POST_AT), y = height(at.x, at.z), yaw = Math.atan2(f.along.x, f.along.z);
      poles.push(new CylinderGeometry(0.008, 0.011, 0.62, 6).translate(at.x, y + 0.31, at.z));
      const arm = f.left.clone().multiplyScalar(-side * 0.1);
      poles.push(new BoxGeometry(0.008, 0.008, 0.11).rotateY(Math.atan2(arm.x, arm.z)).translate(at.x + arm.x / 2, y + 0.585, at.z + arm.z / 2));
      const head = new Vector3(at.x + arm.x, y + 0.575, at.z + arm.z);
      heads.push(new BoxGeometry(0.05, 0.014, 0.03).rotateY(yaw).translate(head.x, head.y, head.z));
      glow(head, 0xffc46a, 1.1);
      if (pn++ % 2 === 0) neonLights.push({ x: head.x, y: head.y, z: head.z, color: new Color(0xffb85a), power: 0.9 });
      lanterns.push({ p: new Vector3(at.x, y + 0.67, at.z), yaw, c: STAR_COLOURS[pn % STAR_COLOURS.length], r: 0.045 });
      for (let i = 0; i < 44; i++) { const u = i / 44, a = u * Math.PI * 2 * 7; bulb(new Vector3(at.x + Math.cos(a) * 0.016, y + 0.04 + u * 0.52, at.z + Math.sin(a) * 0.016), i % 2 ? GOLD : 0xff5a4a, 0.9); }
    }
    if (poles.length) root.add(new Mesh(mergeGeometries(poles), M(0x2b2f33, { rough: 0.6, metal: 0.4 })));
    if (heads.length) root.add(new Mesh(mergeGeometries(heads), new MeshBasicMaterial({ color: new Color(0xffd08a).multiplyScalar(1.4), toneMapped: false })));

    // ---- banners across the road, Malayalam and English, and the sign to the market
    const BANNERS: [number, string, string, string][] = [
      [5.2, "ക്രിസ്മസ് ആശംസകൾ", "MERRY CHRISTMAS · SULTHAN BATHERY", "#7a0c1f"],
      [32.8, "പുതുവത്സരാശംസകൾ", "HAPPY NEW YEAR", "#0f3d2a"],
      [62.6, "ക്രിസ്മസ് ആശംസകൾ", "MERRY CHRISTMAS", "#7a0c1f"],
    ];
    const bannerPoles: BufferGeometry[] = [];
    for (const [s, ml, en, bg] of BANNERS) {
      if (s > L - 2) continue;
      const f = frame(s), yaw = Math.atan2(f.along.x, f.along.z);
      const m = boardMat(`banner-${en}`, 1024, 170, (x, W, H) => {
        x.fillStyle = bg; x.fillRect(0, 0, W, H); x.strokeStyle = "#f6d34a"; x.lineWidth = 8; x.strokeRect(8, 8, W - 16, H - 16);
        x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 58px ${ML}`; x.fillText(ml, W / 2, 58, W - 60);
        x.font = "800 48px Arial,sans-serif"; x.fillStyle = "#f6d34a"; x.fillText(en, W / 2, 124, W - 60);
        x.fillStyle = "#f6d34a"; for (const cx of [60, W - 60]) { x.beginPath(); for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? 14 : 34; x.lineTo(cx + Math.cos(a) * k, 86 + Math.sin(a) * k); } x.fill(); }
      });
      for (const face of [0, Math.PI]) { // (one each way, so it reads from both directions)
        // (the face turned back down the road sits on the near side, so neither shows its back)
        const b = new Mesh(new PlaneGeometry(1.1, 0.18), m), c = f.p.clone(), k = face ? 0.004 : -0.004; b.position.set(c.x + f.along.x * k, f.p.y + STRING_H + 0.08, c.z + f.along.z * k);
        b.rotation.y = yaw + Math.PI + face; root.add(b);
      }
      for (const k of [1, -1]) { const e = f.p.clone().addScaledVector(f.left, k * 0.6); bannerPoles.push(new CylinderGeometry(0.008, 0.008, STRING_H + 0.18, 6).translate(e.x, f.p.y + (STRING_H + 0.18) / 2, e.z)); }
      for (let i = 0; i <= 30; i++) { const u = i / 30, v = f.p.clone().addScaledVector(f.left, 0.55 - 1.1 * u); v.y = f.p.y + STRING_H + 0.18; bulb(v, GOLD); }
    }
    const market = streetDefs("forest")[0];
    if (market && market.from < L - 2) {
      const s = market.from - 1.2, f = frame(s), at = f.p.clone().addScaledVector(f.left, market.side * POST_AT), y = height(at.x, at.z);
      const m = boardMat("xmas-market", 512, 200, (x, W, H) => {
        x.fillStyle = "#0f3d2a"; x.fillRect(0, 0, W, H); x.strokeStyle = "#f6d34a"; x.lineWidth = 6; x.strokeRect(6, 6, W - 12, H - 12);
        x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 44px ${ML}`; x.fillText("ക്രിസ്മസ് മാർക്കറ്റ്", W / 2, 58, W - 30);
        x.font = "800 40px Arial,sans-serif"; x.fillStyle = "#f6d34a"; x.fillText("CHRISTMAS MARKET", W / 2, 118, W - 30);
        x.font = "800 38px Arial,sans-serif"; x.fillStyle = "#fff"; x.fillText(market.side < 0 ? "MARKET ROAD  ➜" : "⬅  MARKET ROAD", W / 2, 168, W - 30);
      });
      const b = new Mesh(new PlaneGeometry(0.34, 0.133), m); b.position.set(at.x, y + 0.36, at.z); b.rotation.y = Math.atan2(f.along.x, f.along.z) + Math.PI; root.add(b);
      bannerPoles.push(new CylinderGeometry(0.007, 0.007, 0.3, 6).translate(at.x, y + 0.15, at.z));
    }
    if (bannerPoles.length) root.add(new Mesh(mergeGeometries(bannerPoles), M(0x2b2f33, { rough: 0.6, metal: 0.4 })));

    // ---- the tree: the open ground nearest the road with room for it (the lots, the roads, the bus stand all clear)
    const clear = townClear(curve);
    const clearance = (x: number, z: number) => {
      let c = roadDistance(x, z) - SECTION.shoulder;
      c = Math.min(c, streetDistance(curve, x, z) - STREET.path);
      for (const z0 of clear) c = Math.min(c, Math.hypot(z0.at.x - x, z0.at.z - z) - z0.radius);
      for (const lot of lots) { if (Math.hypot(lot.centre.x - x, lot.centre.z - z) > lot.radius + c + 0.5) continue; c = Math.min(c, lotDistance(lot, x, z)); }
      return c;
    };
    let best: { x: number; z: number; c: number; score: number; s: number } | null = null;
    for (let s = 6; s <= TOWN.to - 4; s += 0.5) for (const side of [1, -1] as const) for (let off = 0.95; off <= 3.2; off += 0.1) {
      const f = frame(s), p = f.p.clone().addScaledVector(f.left, side * off), c = clearance(p.x, p.z);
      if (c < 0.22) continue;
      const score = Math.min(c, 0.45) * 3 - off * 0.5 - Math.abs(s - 34) * 0.012;
      if (!best || score > best.score) best = { x: p.x, z: p.z, c, score, s };
    }
    const tree = { at: null as Vector3 | null, top: null as Vector3 | null, r: 0 };
    if (best) {
      const r = Math.min(0.38, (best.c - 0.03) / 1.2), h = Math.min(1.5, Math.max(0.85, r * 3.8)), y = height(best.x, best.z);
      const t = christmasTree(r, h), tg = new Group(); tg.position.set(best.x, y, best.z);
      const baked = bake(t.g); tg.add(baked); root.add(tg); tg.updateMatrixWorld(true);
      for (let i = 0; i < t.lightPos.length; i += 3) { const v = new Vector3(t.lightPos[i], t.lightPos[i + 1], t.lightPos[i + 2]).add(tg.position); lightPos.push(v.x, v.y, v.z); lightCol.push(t.lightCol[i], t.lightCol[i + 1], t.lightCol[i + 2]); }
      const top = t.top.clone().add(tg.position); glow(top, 0xffd27a, 2.2); tree.at = tg.position.clone(); tree.top = top; tree.r = r;
      const gift = gifts(12, r * 0.9); gift.position.copy(tg.position); root.add(bake(gift));
      neonLights.push({ x: tg.position.x, y: y + h * 0.4, z: tg.position.z, color: new Color(GOLD), power: 1.2 });
      if (process.env.NODE_ENV !== "production") console.info("[xmas] tree at s", best.s, "clear", best.c.toFixed(2), "r", r.toFixed(2), "h", h.toFixed(2));
    } else if (process.env.NODE_ENV !== "production") console.warn("[xmas] no room for the tree");

    // ---- Christmas Papa: one by the tree, one waving at the crossing
    const papas: { body: Group; arm: Group; phase: number }[] = [];
    const putPapa = (pos: Vector3, face: Vector3, phase: number) => {
      const p = christmasPapa(), holder = new Group(); holder.position.copy(pos); holder.rotation.y = Math.atan2(-face.x, -face.z);
      // (his still parts as one mesh per material; the waving arm apart)
      p.body.remove(p.arm); const still = bake(p.body); holder.add(still); const armHolder = new Group(); armHolder.add(p.arm); holder.add(armHolder); root.add(holder);
      papas.push({ body: holder, arm: p.arm, phase });
    };
    if (tree.at && best) {
      const f = frame(best.s), toRoad = f.p.clone().sub(tree.at).setY(0).normalize(), side = new Vector3(-toRoad.z, 0, toRoad.x);
      const at = tree.at.clone().addScaledVector(toRoad, Math.min(0.5, best.c * 0.9)).addScaledVector(side, 0.12); at.y = height(at.x, at.z);
      putPapa(at, toRoad, 0);
    }
    { const f = frame(BATHERY.signal - 1.1), at = f.p.clone().addScaledVector(f.left, SECTION.half + 0.2); at.y = height(at.x, at.z); putPapa(at, f.left.clone().negate(), 1.7); }

    // ---- the star lanterns: one instanced mesh
    const lantern = new InstancedMesh(lanternGeometry(1), new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, toneMapped: false }), lanterns.length);
    lantern.name = "xmas-lanterns"; lantern.frustumCulled = false;
    const o = new Object3D(), col = new Color();
    lanterns.forEach((l, i) => { o.position.copy(l.p); o.rotation.set(0, l.yaw, 0); o.scale.setScalar(l.r); o.updateMatrix(); lantern.setMatrixAt(i, o.matrix); lantern.setColorAt(i, col.set(l.c).multiplyScalar(1.35)); });
    lantern.instanceMatrix.needsUpdate = true; if (lantern.instanceColor) lantern.instanceColor.needsUpdate = true;
    root.add(lantern);

    // ---- the lights: the small ones (fairy lights) and the big soft glows (lanterns, lamps, the tree's star)
    const small = fairyLights(lightPos, lightCol, 0.034, { twinkle: 0.45, far: 55 }), big = fairyLights(bigPos, bigCol, 0.16, { twinkle: 0.12, far: 70 });
    small.points.name = "xmas-fairy-lights"; big.points.name = "xmas-glows"; root.add(small.points, big.points);

    // ---- warm mist low over the road, catching the lights
    const mistPos: number[] = [];
    for (let s = TOWN.from; s <= TOWN.to; s += 2.2) for (const k of [-0.9, 0, 0.9]) { const f = frame(s), v = f.p.clone().addScaledVector(f.left, k + 0.3 * Math.sin(s)); mistPos.push(v.x, f.p.y + 0.06, v.z); }
    const mistGeo = new BufferGeometry(); mistGeo.setAttribute("position", new BufferAttribute(new Float32Array(mistPos), 3));
    const mist = new Points(mistGeo, new PointsMaterial({ size: 1.4, sizeAttenuation: true, map: glowTexture(), color: new Color(0x5a4630), transparent: true, opacity: 0.22, depthWrite: false, blending: AdditiveBlending }));
    mist.name = "xmas-mist"; mist.frustumCulled = false; root.add(mist);

    if (process.env.NODE_ENV !== "production") console.info("[xmas] lights", lightPos.length / 3, "glows", bigPos.length / 3, "lanterns", lanterns.length);
    return { root, mats: [small.mat, big.mat], papas, neonLights, mist: mist.material as PointsMaterial, tree, next: 4 };
  }, [curve]);

  useEffect(() => { setLights("xmas-bathery", built.neonLights); return () => setLights("xmas-bathery", []); }, [built]);
  // the tree is solid (lib/solids): you drive and walk round it — while it's up
  useEffect(() => { const at = built.tree.at; if (at) setExtra(curve, "xmas-tree", [at.x, at.z, built.tree.r * 0.9]); return () => setExtra(curve, "xmas-tree", null); }, [built, curve]);

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime, n = nightness(), scale = (size.height * dpr) / 2;
    for (const m of built.mats) { m.uniforms.uTime.value = t; m.uniforms.uScale.value = scale; m.uniforms.uBright.value = 0.25 + 0.75 * n; }
    built.mist.opacity = 0.08 + 0.16 * n;
    for (const p of built.papas) {
      p.body.children[0].rotation.z = 0.05 * Math.sin(t * 2.2 + p.phase);
      p.arm.rotation.z = -0.55 + 0.4 * Math.sin(t * 5 + p.phase);
    }
    // fireworks over the town, now and then, while you're in it (only if asked for)
    if (xmas.fireworks && game.started && !game.paused && game.leg === 1 && game.s < TOWN.to + 20) {
      built.next -= dt;
      if (built.next <= 0) {
        built.next = FIREWORKS_EVERY;
        launchFireworks();
        announce("🎆 Fireworks over Sulthan Bathery", "badge");
      }
    }
  });

  return <primitive object={built.root} />;
}


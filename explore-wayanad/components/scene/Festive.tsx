"use client";
/**
 * The towns dressed for today's festival (lib/festival, data/festivals): Kerala's Christmas stars (paper star lanterns,
 * nakshatram) hung either side of the road through Lakkidi, Pookode, Vythiri, Chundale and Kalpetta; for Diwali, Vishu
 * and Onam, strings of small lamps across the road there. Built once, never moved: one instanced mesh for the stars and
 * one set of points for every glow, two draws. Brighter after dusk. Nothing at all on a day without a festival.
 */
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, InstancedMesh, MeshBasicMaterial, Object3D, Points, PointsMaterial, Shape, ShapeGeometry, Vector3 } from "three";
import { festival } from "@/lib/festival";
import { nightness } from "@/lib/theme";

/** Through the towns: [from, to] along the drive's road, units of 10 m (Lakkidi gate, Pookode, Vythiri, Chundale, Kalpetta). */
const STRETCHES: [number, number][] = [[1200, 1240], [1470, 1500], [1795, 1835], [2168, 2200], [2740, 2806]];
// (the road curve runs 0.6 above the road surface, as in Billboards: HIGH is from the curve, so ~4.5 m over the road)
const STAR_EVERY = 1.6, LIGHTS_EVERY = 4.5, SIDE = 0.62, HIGH = -0.08;

function star(r: number) {
  const s = new Shape();
  for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? r * 0.45 : r; const x = Math.cos(a) * k, y = Math.sin(a) * k; if (i) s.lineTo(x, y); else s.moveTo(x, y); }
  return new ShapeGeometry(s);
}
function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16); grad.addColorStop(0, "#fff"); grad.addColorStop(0.3, "rgba(255,255,255,.7)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32); return new CanvasTexture(c);
}

export default function Festive({ curve }: { curve: CatmullRomCurve3 }) {
  const built = useMemo(() => {
    const fest = festival();
    if (!fest) return null;
    const L = curve.getLength(), o = new Object3D(), side = new Vector3(), up = new Vector3(0, 1, 0), col = new Color();
    const glows: number[] = [], glowCols: number[] = [];
    const put = (v: Vector3, c: number, k = 1) => { glows.push(v.x, v.y, v.z); col.set(c).multiplyScalar(k); glowCols.push(col.r, col.g, col.b); };
    let stars: InstancedMesh | null = null, starMat: MeshBasicMaterial | null = null;
    if (fest.decor === "stars") {
      const at: { p: Vector3; yaw: number; c: number }[] = [];
      for (const [a, b] of STRETCHES) for (let s = a, i = 0; s <= b && s < L - 1; s += STAR_EVERY, i++) {
        const t = s / L, p = curve.getPointAt(t), tan = curve.getTangentAt(t).setY(0).normalize();
        side.crossVectors(up, tan).normalize();
        for (const k of [1, -1]) {
          const q = p.clone().addScaledVector(side, k * SIDE).setY(p.y + HIGH + 0.04 * Math.sin(s * 3.1 + k));
          at.push({ p: q, yaw: Math.atan2(tan.x, tan.z) + (k > 0 ? 0 : Math.PI) + 0.25 * Math.sin(s * 1.7), c: fest.colours[(i + (k > 0 ? 0 : 1)) % fest.colours.length] });
        }
      }
      starMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, toneMapped: false });
      // (big as the shop ones go: they read from the car)
      stars = new InstancedMesh(star(0.08), starMat, at.length); stars.name = "festive-stars"; stars.frustumCulled = false;
      at.forEach(({ p, yaw, c }, i) => {
        // (facing along the road: you see it as you drive up to it)
        o.position.copy(p); o.rotation.set(0, yaw, 0); o.updateMatrix(); stars!.setMatrixAt(i, o.matrix);
        stars!.setColorAt(i, col.set(c)); put(p, c, 0.55);
      });
      stars.instanceMatrix.needsUpdate = true; if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
    } else {
      // lamps strung across the road, sagging in the middle: 13 on each string
      for (const [a, b] of STRETCHES) for (let s = a, j = 0; s <= b && s < L - 1; s += LIGHTS_EVERY, j++) {
        const t = s / L, p = curve.getPointAt(t), tan = curve.getTangentAt(t).setY(0).normalize();
        side.crossVectors(up, tan).normalize();
        for (let i = 0; i <= 12; i++) {
          const f = i / 12, x = (f * 2 - 1) * (SIDE + 0.04), sag = 0.07 * (1 - (f * 2 - 1) ** 2);
          put(p.clone().addScaledVector(side, x).setY(p.y + HIGH + 0.06 - sag), fest.colours[(i + j) % fest.colours.length]);
        }
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(glows), 3));
    geo.setAttribute("color", new BufferAttribute(new Float32Array(glowCols), 3));
    const glowMat = new PointsMaterial({ size: fest.decor === "stars" ? 0.16 : 0.08, sizeAttenuation: true, vertexColors: true, map: glowTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.3 });
    const points = new Points(geo, glowMat); points.name = "festive-glow"; points.frustumCulled = false;
    return { stars, starMat, points, glowMat, lit: -1 };
  }, [curve]);

  useFrame(() => {
    if (!built) return;
    // dim paper by day, lit up after dusk
    const n = Math.round(nightness() * 20) / 20;
    if (n === built.lit) return;
    built.lit = n;
    built.glowMat.opacity = 0.25 + 0.75 * n;
    built.starMat?.color.setScalar(0.75 + 0.6 * n);
  });

  if (!built) return null;
  return <>{built.stars && <primitive object={built.stars} />}<primitive object={built.points} /></>;
}

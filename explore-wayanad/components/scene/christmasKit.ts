/**
 * Christmas Night's things (lib/christmas), built in code and kept apart from the town's own: Kerala's paper star
 * lanterns (nakshatram, with their paper tails), fairy lights that twinkle (one set of points, one draw, however many),
 * the town's Christmas tree, Christmas Papa (Kerala's Santa, as he walks with the carol groups) with his sack and the
 * gifts, and the Christmas market's stalls (components/scene/TownLife puts them on Bathery's Market Road).
 * Scene units (1 = 10 m): a person is ~0.17.
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, Material,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Points, SRGBColorSpace, Shape, ShapeGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const ML = "'Noto Sans Malayalam','Malayalam Sangam MN','Kartika','Manjari',sans-serif";
/** Warm gold and the paper stars' colours. */
export const GOLD = 0xffc861, WARM = 0xffe2a8;
export const STAR_COLOURS = [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fa8dc, 0xf2c14e, 0x5fbf7a];

const mats = new Map<string, Material>();
/** A plain material, shared; `glow` lights it from within (the town's night look picks those up). */
export function M(color: number, o: { rough?: number; metal?: number; glow?: number; flat?: boolean } = {}) {
  const key = `${color}|${o.rough ?? 0.8}|${o.metal ?? 0}|${o.glow ?? ""}|${o.flat ? 1 : 0}`;
  let m = mats.get(key) as MeshStandardMaterial | undefined;
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0, flatShading: !!o.flat });
    if (o.glow !== undefined) { m.emissive.set(o.glow); m.emissiveIntensity = 1.2; }
    mats.set(key, m);
  }
  return m;
}
export function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!, w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
/** A board lit from within (signs, banners). */
export function boardMat(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
  let m = mats.get("board:" + key);
  if (!m) { const t = tex(w, h, draw); m = new MeshBasicMaterial({ map: t, side: DoubleSide, toneMapped: false }); mats.set("board:" + key, m); }
  return m;
}
export const box = (g: Group, w: number, h: number, d: number, m: Material, x: number, y: number, z: number, ry = 0) => {
  const o = new Mesh(new BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o;
};
export const cyl = (g: Group, r: number, h: number, m: Material, x: number, y: number, z: number, seg = 10, r2 = r) => {
  const o = new Mesh(new CylinderGeometry(r2, r, h, seg), m); o.position.set(x, y, z); g.add(o); return o;
};

/** The five-pointed star, flat, centred (radius `r`). */
export function starGeometry(r: number, inner = 0.45) {
  const s = new Shape();
  for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? r * inner : r; const x = Math.cos(a) * k, y = Math.sin(a) * k; if (i) s.lineTo(x, y); else s.moveTo(x, y); }
  return new ShapeGeometry(s);
}
/** A Kerala paper star lantern: the star with a little depth (front and back a hair apart) and two paper tails. */
export function lanternGeometry(r: number) {
  const front = starGeometry(r).translate(0, 0, r * 0.06), back = starGeometry(r).translate(0, 0, -r * 0.06);
  const tails = [-1, 1].map((k) => new PlaneGeometry(r * 0.16, r * 1.5).translate(k * r * 0.22, -r * 1.25, 0).rotateZ(k * 0.08));
  const g = mergeGeometries([front, back, ...tails].map((x) => (x.index ? x.toNonIndexed() : x)));
  return g;
}

/** A soft round glow, for the lights' points. */
let glowTex: CanvasTexture | null = null;
export function glowTexture() {
  return (glowTex ??= tex(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.18, "rgba(255,255,255,.85)"); grad.addColorStop(0.45, "rgba(255,255,255,.25)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  }));
}

/** Fairy lights: points that twinkle each at its own pace, sized in world units (`size`), fading a little with
 * distance so the far ones don't blaze through the mist. One draw for all of them. `uScale` is half the drawing
 * buffer's height (the owner sets it each frame), `uTime` the clock, `uBright` the night. */
export function fairyLights(pos: number[], cols: number[], size: number, opts: { twinkle?: number; far?: number } = {}) {
  const n = pos.length / 3, geo = new BufferGeometry(), phase = new Float32Array(n);
  for (let i = 0; i < n; i++) phase[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("aCol", new BufferAttribute(new Float32Array(cols), 3));
  geo.setAttribute("aPhase", new BufferAttribute(phase, 1));
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uSize: { value: size }, uBright: { value: 1 }, uMap: { value: glowTexture() }, uTw: { value: opts.twinkle ?? 0.45 }, uFar: { value: opts.far ?? 60 } },
    vertexShader: /* glsl */ `
      attribute vec3 aCol; attribute float aPhase;
      uniform float uTime, uScale, uSize, uTw, uFar;
      varying vec3 vCol; varying float vK;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float tw = 1.0 - uTw * (0.5 + 0.5 * sin(uTime * (1.1 + fract(aPhase * 7.13) * 2.6) + aPhase * 6.2831));
        vK = tw * clamp(1.15 - d / uFar, 0.25, 1.0);
        vCol = aCol;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * uScale / max(d, 0.05), 1.5, 96.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uBright;
      varying vec3 vCol; varying float vK;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a;
        float core = smoothstep(0.55, 1.0, a);
        gl_FragColor = vec4(vCol * vK * uBright * (a * 2.2 + core * 2.5), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  const points = new Points(geo, mat); points.frustumCulled = false;
  return { points, mat };
}

/** Push a colour (hex, scaled) into a flat array. */
const c3 = new Color();
export function pushCol(out: number[], hex: number, k = 1) { c3.set(hex).multiplyScalar(k); out.push(c3.r, c3.g, c3.b); }

/** The town's Christmas tree, `r` its skirt's radius, `h` its height, at the origin, base on y = 0: six tiers of dark
 * fir, a trunk, a ring of red and white fence round it, and where the lights (spiralling up) and the baubles go.
 * Returns the tree (one merged mesh per material), the light points (local), and the star's place on top. */
export function christmasTree(r: number, h: number, seed = 7) {
  const g = new Group(), fir: BufferGeometry[] = [], trunk: BufferGeometry[] = [];
  let rnd = seed; const rr = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const k = i / tiers, tr = r * (1 - k * 0.78), th = h * 0.3, y = h * 0.1 + k * h * 0.74 + th / 2;
    fir.push(new ConeGeometry(tr, th, 14, 1).translate(0, y, 0).toNonIndexed());
  }
  trunk.push(new CylinderGeometry(r * 0.09, r * 0.12, h * 0.16, 8).translate(0, h * 0.08, 0).toNonIndexed());
  g.add(new Mesh(mergeGeometries(fir), M(0x1b4a2c, { rough: 0.95, flat: true })));
  g.add(new Mesh(mergeGeometries(trunk), M(0x4a3020)));
  // the fence round its foot, red and white
  const posts: BufferGeometry[] = [], posts2: BufferGeometry[] = [], fr = r * 1.18;
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; (i % 2 ? posts : posts2).push(new BoxGeometry(0.012, 0.06, 0.012).translate(Math.cos(a) * fr, 0.03, Math.sin(a) * fr).toNonIndexed()); }
  g.add(new Mesh(mergeGeometries(posts), M(0xc62828))); g.add(new Mesh(mergeGeometries(posts2), M(0xf2efe6)));
  const rail = new Mesh(new CylinderGeometry(fr, fr, 0.008, 40, 1, true), M(0xc62828)); rail.position.y = 0.055; g.add(rail);
  // the lights: a few strands spiralling up, warm white and gold with a little colour
  const lightPos: number[] = [], lightCol: number[] = [];
  const surface = (y: number) => { // the fir's radius at height y (the tiers' outline)
    const t = Math.min(1, Math.max(0, (y - h * 0.1) / (h * 0.9))); return r * (1 - t) * 1.02 + 0.004;
  };
  for (let strand = 0; strand < 4; strand++) for (let i = 0; i < 150; i++) {
    const u = i / 150, y = h * 0.14 + u * h * 0.8, a = u * Math.PI * 2 * 6 + strand * (Math.PI / 2), rad = surface(y);
    lightPos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
    pushCol(lightCol, [WARM, GOLD, WARM, GOLD, 0xff6b5a, 0x8fd0ff][(i + strand) % 6], 1);
  }
  // baubles: red, gold, silver, on the tiers' edges
  const baubles = new Map<number, BufferGeometry[]>();
  for (let i = 0; i < 70; i++) {
    const tier = Math.floor(rr() * tiers), k = tier / tiers, tr = r * (1 - k * 0.78), y = h * 0.1 + k * h * 0.74 + 0.02, a = rr() * Math.PI * 2, c = [0xc62828, 0xd9a441, 0xd8dde2, 0x1565c0][i % 4];
    (baubles.get(c) ?? baubles.set(c, []).get(c)!).push(new SphereGeometry(0.018, 8, 6).translate(Math.cos(a) * tr * 0.96, y, Math.sin(a) * tr * 0.96).toNonIndexed());
  }
  for (const [c, gs] of baubles) g.add(new Mesh(mergeGeometries(gs), M(c, { rough: 0.25, metal: 0.6, glow: c === 0xd9a441 ? 0x5a3c08 : c === 0xc62828 ? 0x3a0808 : undefined })));
  // the star on top
  const top = new Vector3(0, h + r * 0.16, 0);
  const star = new Mesh(starGeometry(r * 0.24, 0.42), new MeshBasicMaterial({ color: new Color(0xffd27a).multiplyScalar(1.6), side: DoubleSide, toneMapped: false }));
  star.position.copy(top); g.add(star);
  const star2 = star.clone(); star2.rotation.y = Math.PI / 2; g.add(star2);
  return { g, lightPos, lightCol, top, star };
}

/** Gifts round the tree: wrapped boxes with a ribbon each way. `n` of them in a ring of radius `ring`. */
export function gifts(n: number, ring: number, seed = 3) {
  let rnd = seed; const rr = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const by = new Map<number, BufferGeometry[]>(), ribbon: BufferGeometry[] = [];
  const COLS = [0xc62828, 0x1565c0, 0x2e7d32, 0xd9a441, 0x6a1b9a, 0xf2efe6];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rr() * 0.4, d = ring * (0.85 + rr() * 0.3), w = 0.03 + rr() * 0.035, hh = 0.025 + rr() * 0.035, x = Math.cos(a) * d, z = Math.sin(a) * d, ry = rr() * Math.PI;
    const c = COLS[i % COLS.length];
    (by.get(c) ?? by.set(c, []).get(c)!).push(new BoxGeometry(w, hh, w).rotateY(ry).translate(x, hh / 2, z).toNonIndexed());
    ribbon.push(new BoxGeometry(w * 1.02, hh * 1.02, w * 0.18).rotateY(ry).translate(x, hh / 2, z).toNonIndexed());
    ribbon.push(new BoxGeometry(w * 0.18, hh * 1.02, w * 1.02).rotateY(ry).translate(x, hh / 2, z).toNonIndexed());
  }
  const g = new Group();
  for (const [c, gs] of by) g.add(new Mesh(mergeGeometries(gs), M(c, { rough: 0.5 })));
  g.add(new Mesh(mergeGeometries(ribbon), M(0xf6d34a, { rough: 0.4, metal: 0.3 })));
  return g;
}

/** Christmas Papa: red coat with white trim, black belt and boots, white beard, the cap with its bobble, a big sack;
 * his right arm (`arm`) waves, the whole of him (`body`) sways. ~0.18 tall, facing −z. */
export function christmasPapa() {
  const g = new Group(), body = new Group(), red = M(0xc8102e, { rough: 0.7 }), white = M(0xf4f1ea, { rough: 0.9 }), black = M(0x161616, { rough: 0.6 }), skin = M(0xc68a5e);
  g.add(body);
  for (const x of [-0.018, 0.018]) { cyl(body, 0.011, 0.05, M(0x7a0c1f), x, 0.03, 0, 8); box(body, 0.024, 0.016, 0.034, black, x, 0.008, -0.006); }
  cyl(body, 0.034, 0.075, red, 0, 0.09, 0, 14, 0.028);            // the coat
  cyl(body, 0.036, 0.01, white, 0, 0.054, 0, 14);                  // its hem
  cyl(body, 0.033, 0.01, black, 0, 0.088, 0, 14);                  // the belt
  box(body, 0.014, 0.012, 0.004, M(0xd9a441, { metal: 0.7, rough: 0.3 }), 0, 0.088, -0.033);
  box(body, 0.008, 0.07, 0.004, white, 0, 0.094, -0.031);          // the coat's front trim
  const head = new Mesh(new SphereGeometry(0.022, 14, 10), skin); head.position.set(0, 0.148, 0); body.add(head);
  const beard = new Mesh(new SphereGeometry(0.024, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), white); beard.scale.set(1, 1.35, 0.9); beard.position.set(0, 0.144, -0.004); body.add(beard);
  cyl(body, 0.024, 0.01, white, 0, 0.165, 0, 14);                  // the cap's band
  const cap = new Mesh(new ConeGeometry(0.021, 0.05, 12), red); cap.position.set(0.006, 0.19, 0.004); cap.rotation.z = -0.35; body.add(cap);
  const bob = new Mesh(new SphereGeometry(0.008, 8, 6), white); bob.position.set(0.016, 0.212, 0.006); body.add(bob);
  // the left arm down by his side, holding the sack over his shoulder behind
  const la = cyl(body, 0.009, 0.055, red, -0.04, 0.1, 0, 8); la.rotation.z = 0.25;
  const sack = new Mesh(new SphereGeometry(0.04, 12, 10), M(0x7a5230)); sack.scale.set(1, 1.15, 0.9); sack.position.set(-0.035, 0.13, 0.04); body.add(sack);
  // the right arm, from the shoulder, waving
  const arm = new Group(); arm.position.set(0.036, 0.125, 0); body.add(arm);
  const upper = cyl(arm, 0.009, 0.06, red, 0, 0.03, 0, 8); upper.rotation.z = 0;
  const glove = new Mesh(new SphereGeometry(0.011, 8, 6), white); glove.position.set(0, 0.064, 0); arm.add(glove);
  arm.rotation.z = -2.4;
  return { g, body, arm };
}

/** The Christmas market's stalls (on Bathery's Market Road): what each sells, Malayalam over English, its colour. */
export const XMAS_STALLS = [
  ["പ്ലം കേക്ക്", "PLUM CAKE", 0xc62828, "cake"], ["നക്ഷത്രങ്ങൾ", "STARS & LIGHTS", 0xd9a441, "stars"], ["പുൽക്കൂട്", "CRIB SETS", 0x6d4c41, "crib"],
  ["അപ്പം · സ്റ്റൂ", "APPAM & STEW", 0x2e7d32, "food"], ["കാപ്പി", "HOT COFFEE", 0x5d4037, "food"], ["കളിപ്പാട്ടം", "TOYS & BALLOONS", 0x1565c0, "toys"],
  ["കേക്ക്", "CHRISTMAS CAKES", 0xad1457, "cake"],
] as const;
/** A market stall (front: −z): a counter with its goods, a red-and-white awning on two poles, gold lights along the
 * awning's edge (as `bulbs`, local, for the shared fairy lights), its name on a board. */
export function xmasStall(i: number) {
  const g = new Group(), [ml, en, c, kind] = XMAS_STALLS[i % XMAS_STALLS.length], wood = M(0x6e4a2c);
  box(g, 0.22, 0.085, 0.1, wood, 0, 0.0425, 0);
  box(g, 0.21, 0.01, 0.09, M(0xf4f1ea), 0, 0.09, 0.002); // the cloth
  if (kind === "cake") for (const x of [-0.07, -0.02, 0.03, 0.075]) { cyl(g, 0.016, 0.018, M(0x5a2e16), x, 0.104, 0.01, 12); cyl(g, 0.016, 0.004, M(0xf4f1ea), x, 0.115, 0.01, 12); }
  else if (kind === "stars") for (const x of [-0.07, 0, 0.07]) { const st = new Mesh(starGeometry(0.022), new MeshBasicMaterial({ color: new Color(STAR_COLOURS[(i + Math.round(x * 50)) % STAR_COLOURS.length]).multiplyScalar(1.3), side: DoubleSide, toneMapped: false })); st.position.set(x, 0.19, -0.05); g.add(st); }
  else if (kind === "crib") { box(g, 0.09, 0.05, 0.05, M(0x8d6e4a), 0, 0.12, 0.01); const roof = box(g, 0.11, 0.006, 0.06, M(0x6d4c41), 0, 0.15, 0.01); roof.rotation.z = 0.1; }
  else if (kind === "toys") for (const [x, cc] of [[-0.07, 0xc62828], [-0.03, 0xf2c14e], [0.02, 0x1565c0], [0.07, 0x2e7d32]] as const) { const b = new Mesh(new SphereGeometry(0.016, 8, 6), M(cc, { rough: 0.3 })); b.position.set(x, 0.27 + (x * 10) % 0.03, 0.02); g.add(b); }
  else for (const x of [-0.06, 0, 0.06]) cyl(g, 0.012, 0.02, M(0xb8b8b8, { metal: 0.6, rough: 0.35 }), x, 0.104, 0.02, 8);
  for (const x of [-0.11, 0.11]) cyl(g, 0.004, 0.24, M(0x3c3c3c), x, 0.12, 0.045, 5);
  // the awning: red and white stripes
  for (let k = 0; k < 6; k++) { const s = box(g, 0.045, 0.006, 0.17, M(k % 2 ? 0xf4f1ea : 0xc62828, { rough: 0.7 }), -0.1125 + k * 0.045, 0.235, -0.01); s.rotation.x = -0.18; }
  const b = boardMat(`xstall-${i % XMAS_STALLS.length}`, 256, 72, (x, W, H) => {
    x.fillStyle = "#14110d"; x.fillRect(0, 0, W, H); x.strokeStyle = "#d9a441"; x.lineWidth = 3; x.strokeRect(3, 3, W - 6, H - 6);
    x.fillStyle = `#${c.toString(16).padStart(6, "0")}`; x.textAlign = "center"; x.font = `700 24px ${ML}`; x.fillStyle = "#ffe2a8"; x.fillText(ml, W / 2, 30, W - 16);
    x.font = "800 20px Arial,sans-serif"; x.fillStyle = "#fff"; x.fillText(en, W / 2, 58, W - 16);
  });
  const sign = new Mesh(new PlaneGeometry(0.2, 0.056), b); sign.position.set(0, 0.2, -0.066); sign.rotation.y = Math.PI; g.add(sign);
  const bulbs: Vector3[] = [];
  for (let k = 0; k <= 10; k++) bulbs.push(new Vector3(-0.13 + k * 0.026, 0.222 - 0.006 * Math.sin((k / 10) * Math.PI), -0.095));
  return { g, bulbs };
}

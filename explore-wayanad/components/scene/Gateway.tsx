"use client";
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry,
  DoubleSide, Float32BufferAttribute, Group, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, SphereGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { archT } from "@/lib/terrain";
import { duskness, nightness } from "@/lib/theme";
import { weather } from "@/lib/weather";
import { NEON, setLights } from "@/lib/neon";
import { rubble } from "./stone";

/* The gateway into Wayanad at Lakkidi, Kerala style (the owner's reference, 13 Dec): two square pillars, carved
 * sandstone below with an elephant in relief on each face toward the road, laterite block above; between them a dark
 * polished timber board with WELCOME TO WAYANAD in gold and വയനാട്ടിലേക്ക് സ്വാഗതം under it, a wooden screen above the
 * board, and over it all a red-tiled hip roof with flared eaves and a carved gable (mukhappu) in the middle, brass
 * finials on top. Brass lanterns hang off the pillars' outer sides, lamps at their heads and feet light the stone, and
 * a small tiled kiosk stands on each side, lit inside through its wooden lattice. The green ENTER WAYANAD DISTRICT
 * board stands on a lit stone base before it. Modelled in metres (x across the road, y up, z along it; you drive
 * toward +z and traffic keeps left, so the driver's left is +x) and scaled by 0.1 into the scene; the group is named
 * "gateway" (filming rigs and GateChristmas use its frame). */
const P = { x: 7.4, w: 1.9 };                 // each pillar's centre across the road, and its width (inner face ≈ 6.45 m)
const BELOW = 2.5;                            // how far the footings run down, under uneven ground
const LOW = { y0: 0.5, y1: 3.8 };             // the carved sandstone
const HIGH = { y0: 4.1, y1: 6.9, w: 1.8 };   // the laterite block
const BOARD = { y0: 5.0, y1: 6.5, d: 0.45 };  // the name board, between the pillars' inner faces
const FRAME_Y = 7.25;                         // the timber frame on the pillars' heads
const ROOF = { eave: { hx: 10.0, hz: 2.7, y: 7.95 }, skirt: { hx: 10.7, hz: 3.35, y: 7.62 }, ridge: { hx: 7.4, y: 10.15 } };
const GABLE = { w: 3.0, z: 3.0, y0: 8.25, y1: 11.1 };
const KIOSK = { x: 14.2, z: -0.6, w: 3.2, d: 2.6, h: 2.5 };
const WARM = new Color(1, 0.62, 0.3), GOLD_GLOW = new Color(0xffc45a), LANTERN = new Color(0xff9a3a);

/* — textures — */

type Draw = (ctx: CanvasRenderingContext2D, W: number, H: number, r: () => number) => void;
function canvasTex(w: number, h: number, draw: Draw, seed = 7, wrap = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  draw(c.getContext("2d")!, w, h, r);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
const speckle = (ctx: CanvasRenderingContext2D, W: number, H: number, r: () => number, n: number, a: number) => {
  for (let i = 0; i < n; i++) { const g = r() < 0.5 ? 0 : 255; ctx.fillStyle = `rgba(${g},${g},${g},${a * r()})`; ctx.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
};

/** Sandstone in courses (one tile = 2 m square): pale grey-beige blocks, fine joints. */
const sandstone = () => canvasTex(512, 512, (ctx, W, H, r) => {
  ctx.fillStyle = "#a99b82"; ctx.fillRect(0, 0, W, H);
  for (let row = 0; row < 4; row++) for (let col = -1; col < 3; col++) {
    const x = col * 256 + (row % 2) * 128, y = row * 128, g = 150 + r() * 30;
    ctx.fillStyle = `rgb(${g + 12},${g + 4},${g - 14})`; ctx.fillRect(x + 3, y + 3, 250, 122);
  }
  speckle(ctx, W, H, r, 9000, 0.18);
}, 31);

/** Laterite blocks (one tile = 1.2 m): warm orange-brown, pitted, in pale mortar. */
const laterite = () => canvasTex(512, 512, (ctx, W, H, r) => {
  ctx.fillStyle = "#8f7a5c"; ctx.fillRect(0, 0, W, H);
  for (let row = 0; row < 8; row++) for (let col = -1; col < 3; col++) {
    const x = col * 256 + (row % 2) * 128, y = row * 64, g = r();
    ctx.fillStyle = `rgb(${156 + g * 28},${112 + g * 20},${74 + g * 14})`; ctx.fillRect(x + 4, y + 4, 248, 56);
    for (let k = 0; k < 26; k++) { ctx.fillStyle = `rgba(70,30,14,${0.25 + r() * 0.3})`; ctx.beginPath(); ctx.arc(x + 10 + r() * 236, y + 10 + r() * 44, 1 + r() * 3, 0, 7); ctx.fill(); }
  }
  speckle(ctx, W, H, r, 6000, 0.15);
}, 17);

/** Terracotta roof tiles in courses (one tile = 1.2 m across, 1 m up the slope): the curved lower edge of each. */
const roofTiles = () => canvasTex(512, 512, (ctx, W, H, r) => {
  const rows = 6, cols = 8, rh = H / rows, cw = W / cols;
  ctx.fillStyle = "#5a2414"; ctx.fillRect(0, 0, W, H);
  for (let row = 0; row < rows; row++) for (let col = -1; col <= cols; col++) {
    const x = col * cw + (row % 2) * cw / 2, y = row * rh, k = r();
    const grd = ctx.createLinearGradient(0, y, 0, y + rh);
    grd.addColorStop(0, `rgb(${120 + k * 20},${48 + k * 10},${30})`); grd.addColorStop(1, `rgb(${170 + k * 30},${70 + k * 16},${42 + k * 8})`);
    ctx.fillStyle = grd; ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x + cw - 2, y); ctx.lineTo(x + cw - 2, y + rh - 10);
    ctx.quadraticCurveTo(x + cw / 2, y + rh + 6, x + 2, y + rh - 10); ctx.closePath(); ctx.fill();
  }
  speckle(ctx, W, H, r, 5000, 0.12);
}, 5);

/** Dark polished timber, grain along u. */
const timber = (base = "#3a2215") => canvasTex(1024, 128, (ctx, W, H, r) => {
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 260; k++) {
    const y = r() * H, l = 80 + r() * 500, x = r() * W, a = 0.08 + r() * 0.18;
    ctx.strokeStyle = r() < 0.5 ? `rgba(14,8,4,${a})` : `rgba(120,78,46,${a})`;
    ctx.lineWidth = 0.6 + r() * 1.6; ctx.beginPath(); ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + l * 0.3, y + (r() - 0.5) * 4, x + l * 0.6, y + (r() - 0.5) * 4, x + l, y + (r() - 0.5) * 3); ctx.stroke();
  }
});

/** The elephant panel on the pillar: a recessed frame with a lotus band above and below, the elephant (trunk raised)
 * standing out in relief, lit from above-left; `glow` is the same panel's outline for the lamps at night. */
function elephantPanel(glow: boolean) {
  return canvasTex(512, 896, (ctx, W, H, r) => {
    const light = glow ? "rgba(255,255,255,0.75)" : "#e4d8be", shade = glow ? "#000" : "#6e624d", mid = glow ? "#000" : "#c7b99c";
    ctx.fillStyle = glow ? "#000" : "#a89a7e"; ctx.fillRect(0, 0, W, H);
    if (!glow) speckle(ctx, W, H, r, 7000, 0.2);
    // the frame: a raised border
    ctx.lineWidth = 14; ctx.strokeStyle = shade; ctx.strokeRect(30, 30, W - 56, H - 56); ctx.strokeStyle = light; ctx.strokeRect(24, 24, W - 56, H - 56);
    // lotus bands
    for (const y0 of [90, H - 120]) for (let x = 60; x < W - 60; x += 56) {
      for (const [col, d] of [[shade, 4], [light, 0]] as const) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x + d, y0 + 30 + d);
        ctx.quadraticCurveTo(x + 28 + d, y0 - 20 + d, x + 56 + d, y0 + 30 + d); ctx.quadraticCurveTo(x + 28 + d, y0 + 14 + d, x + d, y0 + 30 + d); ctx.fill();
      }
    }
    // a palm behind
    const palm = (d: number, col: string) => {
      ctx.strokeStyle = col; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(110 + d, 690 + d); ctx.quadraticCurveTo(96 + d, 460 + d, 128 + d, 250 + d); ctx.stroke();
      ctx.lineWidth = 7;
      for (let k = 0; k < 7; k++) { const a = Math.PI * (0.95 + k * 0.16); ctx.beginPath(); ctx.moveTo(128 + d, 250 + d); ctx.quadraticCurveTo(128 + Math.cos(a) * 70 + d, 250 + Math.sin(a) * 70 - 20 + d, 128 + Math.cos(a) * 120 + d, 250 + Math.sin(a) * 100 + 30 + d); ctx.stroke(); }
    };
    palm(5, shade); palm(0, light);
    // the elephant, trunk raised
    const elephant = (d: number, fill: string, stroke?: string) => {
      ctx.save(); ctx.translate(d, d); ctx.fillStyle = fill;
      ctx.beginPath(); ctx.ellipse(290, 560, 120, 88, 0, 0, 7); ctx.fill();                       // body
      ctx.beginPath(); ctx.ellipse(386, 470, 62, 66, 0.2, 0, 7); ctx.fill();                      // head
      ctx.beginPath(); ctx.moveTo(420, 500); ctx.bezierCurveTo(470, 470, 470, 380, 430, 330);     // trunk up
      ctx.lineTo(448, 318); ctx.bezierCurveTo(500, 380, 492, 500, 430, 540); ctx.closePath(); ctx.fill();
      for (const x of [196, 246, 320, 366]) { ctx.fillRect(x, 600, 42, 150); }                    // legs
      ctx.beginPath(); ctx.moveTo(176, 540); ctx.quadraticCurveTo(150, 600, 160, 650); ctx.lineTo(170, 650); ctx.quadraticCurveTo(166, 600, 186, 556); ctx.fill(); // tail
      if (stroke) {
        ctx.strokeStyle = stroke; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(356, 486, 40, 52, -0.1, 0, 7); ctx.stroke();                 // ear
        ctx.beginPath(); ctx.moveTo(420, 520); ctx.quadraticCurveTo(452, 540, 470, 520); ctx.stroke(); // tusk
        ctx.beginPath(); ctx.arc(400, 452, 6, 0, 7); ctx.stroke();                                // eye
      }
      ctx.restore();
    };
    elephant(7, shade); elephant(-3, light); elephant(0, mid, shade);
    // the ground line
    ctx.fillStyle = shade; ctx.fillRect(60, 752, W - 120, 10); ctx.fillStyle = light; ctx.fillRect(60, 746, W - 120, 6);
  }, glow ? 3 : 4, false);
}

/** The name board's face: dark polished wood, a carved gold border, a rosette at each end, the words in gold (`glow`:
 * the words only, white on black, for the lamps after dusk). */
function signFace(glow: boolean) {
  return canvasTex(2048, 240, (ctx, W, H, r) => {
    if (glow) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
    else {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#4a2c18"); g.addColorStop(0.5, "#33200f"); g.addColorStop(1, "#24160b");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      for (let k = 0; k < 200; k++) { ctx.strokeStyle = `rgba(${r() < 0.5 ? "10,6,2" : "110,70,40"},${0.1 + r() * 0.15})`; ctx.lineWidth = 1 + r(); const y = r() * H, x = r() * W; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 100 + r() * 400, y + (r() - 0.5) * 3); ctx.stroke(); }
    }
    const gold = glow ? "#fff" : "#e8b552", dim = glow ? "#3a3a3a" : "#b88a3a";
    ctx.strokeStyle = dim; ctx.lineWidth = 6; ctx.strokeRect(14, 14, W - 28, H - 28); ctx.lineWidth = 2; ctx.strokeRect(28, 28, W - 56, H - 56);
    // rosettes
    for (const cx of [120, W - 120]) {
      ctx.strokeStyle = dim; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, H / 2, 72, 0, 7); ctx.stroke();
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * 38, H / 2 + Math.sin(a) * 38, 26, 10, a, 0, 7); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(cx, H / 2, 14, 0, 7); ctx.fillStyle = dim; ctx.fill();
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (!glow) { ctx.shadowColor = "rgba(255,190,90,0.55)"; ctx.shadowBlur = 18; }
    ctx.fillStyle = gold;
    let px = 112; ctx.font = `800 ${px}px "Instrument Sans", "Arial Black", Arial, sans-serif`;
    while (ctx.measureText("WELCOME TO WAYANAD").width > W - 420) ctx.font = `800 ${(px -= 4)}px "Instrument Sans", "Arial Black", Arial, sans-serif`;
    ctx.fillText("WELCOME TO WAYANAD", W / 2, H * 0.37);
    ctx.font = `600 62px "Noto Sans Malayalam", "Malayalam Sangam MN", "Malayalam MN", Kartika, sans-serif`;
    ctx.fillText("വയനാട്ടിലേക്ക് സ്വാഗതം", W / 2, H * 0.76);
  }, glow ? 9 : 8, false);
}

/** Wooden lattice: diagonal slats over a warm-lit inside (`glow`: the gaps white, the wood black). `open`: the gaps
 * see-through instead (alpha), for the screen over the name board. */
function lattice(glow: boolean, open = false) {
  return canvasTex(256, 256, (ctx, W, H) => {
    if (open) ctx.clearRect(0, 0, W, H);
    else { ctx.fillStyle = glow ? "#fff" : "#f2b45e"; ctx.fillRect(0, 0, W, H); }
    ctx.strokeStyle = glow ? "#000" : "#3b2416"; ctx.lineWidth = 14;
    for (let k = -W; k <= W * 2; k += 48) {
      ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + H, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(k, H); ctx.lineTo(k + H, 0); ctx.stroke();
    }
    ctx.lineWidth = 18; ctx.strokeRect(0, 0, W, H);
  }, 2);
}

/** A soft round glow, white on black (additive). */
function glowDisc() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const ctx = c.getContext("2d")!, g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.3, "rgba(255,255,255,0.45)"); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

/** One fern frond: a stem with paired leaflets; green on transparent. */
function frond() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.strokeStyle = "#3e5a22"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(64, 512); ctx.lineTo(64, 8); ctx.stroke();
  for (let y = 490; y > 20; y -= 14) {
    const k = (y - 10) / 500, len = 56 * Math.sin(Math.PI * Math.min(1, k * 1.15)) + 4, shade = 70 + Math.round(40 * k);
    ctx.fillStyle = `rgb(${shade - 30},${shade + 50},${shade - 45})`;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(64, y);
      ctx.quadraticCurveTo(64 + side * len * 0.5, y - 12, 64 + side * len, y - 16);
      ctx.quadraticCurveTo(64 + side * len * 0.5, y + 2, 64, y + 6); ctx.fill();
    }
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
function fernClump(x: number, z: number, size: number, seed: number) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const parts: BufferGeometry[] = [];
  const count = 9 + Math.floor(r() * 4);
  for (let i = 0; i < count; i++) {
    const len = size * (0.7 + r() * 0.45), geo = new PlaneGeometry(len * 0.32, len, 1, 4);
    geo.translate(0, len / 2, 0);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) { const u = p.getY(k) / len; p.setZ(k, p.getZ(k) + u * u * len * 0.45); }
    geo.rotateX(0.55 + r() * 0.5); geo.rotateY((i / count) * Math.PI * 2 + r() * 0.5); geo.translate(x, 0, z);
    parts.push(geo);
  }
  return mergeGeometries(parts);
}

/* — geometry — */

/** A box whose texture coordinates are in metres / `tile` on every face (so a texture tiles evenly at any size). */
function tiledBox(w: number, h: number, d: number, tile: number) {
  const g = new BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}

/** A roof band between two rectangles (centred, y up): `lo` the eave, `hi` higher in (hz 0: the ridge). Four faces,
 * texture coordinates in metres / `tile` (u along the eave, v up the slope). */
function roofBand(lo: { hx: number; hz: number; y: number }, hi: { hx: number; hz: number; y: number }, tile: number) {
  const c = (r: typeof lo) => [new Vector3(-r.hx, r.y, -r.hz), new Vector3(r.hx, r.y, -r.hz), new Vector3(r.hx, r.y, r.hz), new Vector3(-r.hx, r.y, r.hz)];
  const a = c(lo), b = c(hi), pos: number[] = [], uv: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, along = i % 2 ? 2 * lo.hz : 2 * lo.hx;
    const slant = a[i].clone().add(a[j]).multiplyScalar(0.5).distanceTo(b[i].clone().add(b[j]).multiplyScalar(0.5));
    // u from the eave's midpoint; the high corners keep their own position along it
    const uOf = (p: Vector3) => (i % 2 ? (i === 1 ? p.z : -p.z) : (i === 0 ? p.x : -p.x)) / tile;
    const tri = (p: Vector3, v: number) => { pos.push(p.x, p.y, p.z); uv.push(uOf(p) + along, v); };
    tri(a[i], 0); tri(b[j], slant / tile); tri(a[j], 0);
    tri(a[i], 0); tri(b[i], slant / tile); tri(b[j], slant / tile);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}

/** A gable roof whose ridge runs along z (x = 0, at y1) over z ∈ [−hz, hz], its eaves at x = ±hw, y0; texture in metres / tile. */
function gableRoof(hw: number, hz: number, y0: number, y1: number, tile: number) {
  const pos: number[] = [], uv: number[] = [], slant = Math.hypot(hw, y1 - y0);
  for (const s of [-1, 1]) {
    const e0 = new Vector3(s * hw, y0, -hz), e1 = new Vector3(s * hw, y0, hz), r0 = new Vector3(0, y1, -hz), r1 = new Vector3(0, y1, hz);
    const q: [Vector3, number, number][] = [[e0, -hz, 0], [r1, hz, slant], [e1, hz, 0], [e0, -hz, 0], [r0, -hz, slant], [r1, hz, slant]];
    for (const [p, u, v] of q) { pos.push(p.x, p.y, p.z); uv.push(u / tile, v / tile); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}

/** A triangle (the gable's face) in the plane z = z, base y0 across ±hw, apex y1; uv across it 0–1. */
function pediment(hw: number, y0: number, y1: number, z: number) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-hw, y0, z, hw, y0, z, 0, y1, z], 3));
  g.setAttribute("uv", new Float32BufferAttribute([0, 0, 2.2, 0, 1.1, 1.6], 2)); g.computeVertexNormals();
  return g;
}

/** A brass finial: a dish, a pot, a spire. */
function finial(x: number, y: number, z: number, k = 1) {
  return [
    new CylinderGeometry(0.16 * k, 0.1 * k, 0.12 * k, 10).translate(x, y + 0.06 * k, z),
    new SphereGeometry(0.15 * k, 10, 8).translate(x, y + 0.24 * k, z),
    new ConeGeometry(0.07 * k, 0.5 * k, 10).translate(x, y + 0.6 * k, z),
  ];
}

/** The lamps at the pillars' heads and feet, lighting their stone: warm light falling off with distance from each (gate
 * metres), on the stone's own colour, scaled by `uLamp` each frame (dark by day). */
function uplit(mat: MeshStandardMaterial, lamps: Vector3[], uLamp: { value: number }, uCol: { value: Color }, key: string) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = uLamp; sh.uniforms.uLampCol = uCol;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGate;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGate = position;");
    const sum = lamps.map((l) => `lit += exp(-0.75 * length(vGate - vec3(${l.x.toFixed(2)}, ${l.y.toFixed(2)}, ${l.z.toFixed(2)})));`).join("\n");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGate;\nuniform float uLamp;\nuniform vec3 uLampCol;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float lit = 0.0;
        ${sum}
        totalEmissiveRadiance += uLamp * uLampCol * diffuseColor.rgb * min(lit, 1.6);`);
  };
  mat.customProgramCacheKey = () => "gate-kerala-uplit-" + key;
}

/** The ENTER WAYANAD DISTRICT board's face. */
function districtBoard() {
  return canvasTex(512, 300, (ctx, W, H) => {
    ctx.fillStyle = "#1f6b45"; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = "#f4f4ef"; ctx.lineWidth = 9; ctx.strokeRect(12, 12, W - 24, H - 24);
    ctx.fillStyle = "#f4f4ef"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `700 74px "Instrument Sans", Arial, sans-serif`;
    ["ENTER", "WAYANAD", "DISTRICT"].forEach((l, i) => ctx.fillText(l, W / 2, H * (0.22 + i * 0.28)));
  }, 12, false);
}

type Night = {
  lamp: { value: number }; col: { value: Color }; sign: MeshStandardMaterial; panels: MeshStandardMaterial; lanterns: MeshStandardMaterial;
  kiosk: MeshStandardMaterial; walls: MeshStandardMaterial; halos: MeshBasicMaterial; wet: MeshStandardMaterial[]; lampsAt: { x: number; y: number; z: number; lantern: boolean }[];
};

function build(): { group: Group; night: Night } {
  const g = new Group(), parts = new Map<Material, BufferGeometry[]>();
  const put = (m: Material, ...geos: BufferGeometry[]) => { const l = parts.get(m) ?? parts.set(m, []).get(m)!; for (const x of geos) l.push(x.index ? x.toNonIndexed() : x); };
  const lamp = { value: 0 }, col = { value: WARM.clone() };

  // materials
  const stoneTex = sandstone(), lateriteTex = laterite(), tileTex = roofTiles(), wood = timber(), woodLight = timber("#5a3720");
  const stone = new MeshStandardMaterial({ map: stoneTex, roughness: 0.88 });
  const block = new MeshStandardMaterial({ map: lateriteTex, roughness: 0.92 });
  const tiles = new MeshStandardMaterial({ map: tileTex, roughness: 0.7, side: DoubleSide });
  const beam = new MeshStandardMaterial({ map: wood, roughness: 0.55 });
  const timberLight = new MeshStandardMaterial({ map: woodLight, roughness: 0.65, side: DoubleSide });
  const brass = new MeshStandardMaterial({ color: 0xc8962e, roughness: 0.35, metalness: 0.85 });
  const iron = new MeshStandardMaterial({ color: 0x1c1d1e, roughness: 0.55, metalness: 0.6 });
  const plinthTex = rubble({ seed: 23 }); plinthTex.repeat.set(2, 0.8);
  const plinth = new MeshStandardMaterial({ map: plinthTex, roughness: 0.95 });

  // lamps lighting the pillars: at the feet (front and back) and under the capitals
  const lampLocal = [new Vector3(0, 0.3, -1.6), new Vector3(0, 0.3, 1.6), new Vector3(0, 6.75, -1.25), new Vector3(0, 6.75, 1.25), new Vector3(-1.4, 0.3, 0)];
  const lamps = [1, -1].flatMap((s) => lampLocal.map((l) => new Vector3(s * (P.x + l.x), l.y, l.z))); // (x: out from the pillar's centre, − toward the road)
  uplit(stone, lamps, lamp, col, "stone"); uplit(block, lamps, lamp, col, "block");

  // the pillars
  for (const s of [1, -1]) {
    const x = s * P.x;
    put(plinth, tiledBox(P.w + 0.6, LOW.y0 + BELOW, P.w + 0.6, 1.5).translate(x, (LOW.y0 - BELOW) / 2, 0));
    put(stone, tiledBox(P.w, LOW.y1 - LOW.y0, P.w, 2).translate(x, (LOW.y0 + LOW.y1) / 2, 0));
    put(stone, tiledBox(P.w + 0.3, 0.3, P.w + 0.3, 2).translate(x, LOW.y1 + 0.15, 0));   // the cornice
    put(stone, tiledBox(P.w + 0.15, 0.12, P.w + 0.15, 2).translate(x, LOW.y1 + 0.36, 0));
    put(block, tiledBox(HIGH.w, HIGH.y1 - HIGH.y0, HIGH.w, 1.2).translate(x, (HIGH.y0 + HIGH.y1) / 2, 0));
    put(stone, tiledBox(HIGH.w + 0.3, 0.22, HIGH.w + 0.3, 2).translate(x, HIGH.y1 + 0.11, 0)); // the capital
    // brackets under the board, on the inner face
    put(beam, new BoxGeometry(0.55, 0.22, BOARD.d + 0.1).translate(s * (P.x - P.w / 2 - 0.27), BOARD.y0 - 0.11, 0));
    put(beam, new BoxGeometry(0.32, 0.2, BOARD.d).translate(s * (P.x - P.w / 2 - 0.16), BOARD.y0 - 0.32, 0));
  }

  // the elephant panels: on each pillar's faces toward the traffic both ways and its face toward the road
  const panels = new MeshStandardMaterial({ map: elephantPanel(false), emissive: 0xffb466, emissiveMap: elephantPanel(true), emissiveIntensity: 0, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2 });
  const panelGeo: BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const ph = 2.75, pw = ph * 512 / 896, y = (LOW.y0 + LOW.y1) / 2 + 0.05, off = P.w / 2 + 0.012;
    panelGeo.push(new PlaneGeometry(pw, ph).rotateY(Math.PI).translate(s * P.x, y, -off));     // toward oncoming (−z)
    panelGeo.push(new PlaneGeometry(pw, ph).translate(s * P.x, y, off));                       // toward the other way
    panelGeo.push(new PlaneGeometry(pw, ph).rotateY(-s * Math.PI / 2).translate(s * (P.x - off), y, 0)); // the road
  }
  put(panels, ...panelGeo);

  // the name board, its words on both faces
  const boardLen = 2 * (P.x - P.w / 2) + 0.3;
  put(beam, new BoxGeometry(boardLen, BOARD.y1 - BOARD.y0, BOARD.d).translate(0, (BOARD.y0 + BOARD.y1) / 2, 0));
  const face = signFace(false), glowFace = signFace(true);
  const sign = new MeshStandardMaterial({ map: face, emissive: 0xffc45a, emissiveMap: glowFace, emissiveIntensity: 0.25, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  const sh = BOARD.y1 - BOARD.y0 - 0.08, sw = sh * 2048 / 240;
  put(sign, new PlaneGeometry(sw, sh).rotateY(Math.PI).translate(0, (BOARD.y0 + BOARD.y1) / 2, -BOARD.d / 2 - 0.006), new PlaneGeometry(sw, sh).translate(0, (BOARD.y0 + BOARD.y1) / 2, BOARD.d / 2 + 0.006));
  // trim above and below it
  for (const y of [BOARD.y0 - 0.04, BOARD.y1 + 0.04]) put(timberLight, new BoxGeometry(boardLen, 0.1, BOARD.d + 0.12).translate(0, y, 0));

  // the screen above the board: open lattice between thin posts
  const screen = new MeshStandardMaterial({ map: lattice(false, true), alphaTest: 0.5, side: DoubleSide, roughness: 0.7 });
  const scH = FRAME_Y - 0.2 - (BOARD.y1 + 0.09), scY = (FRAME_Y - 0.2 + BOARD.y1 + 0.09) / 2, scGeo = new PlaneGeometry(boardLen - 0.2, scH);
  const uv = scGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (boardLen - 0.2) / 0.6, uv.getY(i) * scH / 0.6);
  put(screen, scGeo.translate(0, scY, 0));
  for (let x = -boardLen / 2 + 0.1; x <= boardLen / 2; x += 1.6) put(timberLight, new BoxGeometry(0.12, scH, 0.16).translate(x, scY, 0));

  // the timber frame on the pillars' heads, the eaves' fascia and the slatted valance under them
  put(beam, new BoxGeometry(2 * (P.x + 1.3), 0.4, 2.3).translate(0, FRAME_Y, 0));
  put(beam, new BoxGeometry(2 * (P.x + 1.3), 0.18, 1.2).translate(0, FRAME_Y - 0.29, 0));
  for (const z of [-1, 1]) for (let x = -P.x - 1.1; x <= P.x + 1.1; x += 0.32) put(timberLight, new BoxGeometry(0.07, 0.36, 0.07).translate(x, FRAME_Y + 0.38, z * 1.1));
  // rafters' ends showing under the eave
  for (const z of [-1, 1]) for (let x = -ROOF.eave.hx + 0.3; x <= ROOF.eave.hx - 0.3; x += 0.75) put(beam, new BoxGeometry(0.1, 0.12, 1.4).translate(x, ROOF.eave.y - 0.12, z * (ROOF.eave.hz - 0.55)));

  // the roof: a flared skirt, the hip above it, the soffit under it, and the carved gable across the middle
  put(tiles, roofBand(ROOF.skirt, ROOF.eave, 1.2), roofBand(ROOF.eave, { hx: ROOF.ridge.hx, hz: 0, y: ROOF.ridge.y }, 1.2));
  put(beam, new PlaneGeometry(2 * ROOF.eave.hx, 2 * ROOF.eave.hz).rotateX(Math.PI / 2).translate(0, ROOF.eave.y - 0.02, 0));
  put(tiles, gableRoof(GABLE.w + 0.35, GABLE.z, GABLE.y0 - 0.25, GABLE.y1, 1.2));
  const gableFace = new MeshStandardMaterial({ map: lattice(false), emissive: 0xffa040, emissiveMap: lattice(true), emissiveIntensity: 0, roughness: 0.7, side: DoubleSide });
  put(gableFace, pediment(GABLE.w - 0.1, GABLE.y0, GABLE.y1 - 0.35, -GABLE.z + 0.3), pediment(GABLE.w - 0.1, GABLE.y0, GABLE.y1 - 0.35, GABLE.z - 0.3));
  // barge boards along the gable's slopes, and its tie beam
  const slope = Math.atan2(GABLE.y1 - GABLE.y0, GABLE.w), blen = Math.hypot(GABLE.w + 0.35, GABLE.y1 - GABLE.y0 + 0.25);
  for (const z of [-GABLE.z + 0.05, GABLE.z - 0.05]) for (const s of [-1, 1]) {
    put(timberLight, new BoxGeometry(blen, 0.28, 0.12).rotateZ(-s * slope).translate(s * (GABLE.w + 0.35) / 2, (GABLE.y0 - 0.25 + GABLE.y1) / 2 + 0.08, z));
  }
  for (const z of [-GABLE.z + 0.3, GABLE.z - 0.3]) put(beam, new BoxGeometry(2 * GABLE.w, 0.22, 0.2).translate(0, GABLE.y0, z));
  // the ridge's cap and the brass finials
  put(tiles, new BoxGeometry(2 * ROOF.ridge.hx, 0.16, 0.3).translate(0, ROOF.ridge.y + 0.04, 0), new BoxGeometry(0.3, 0.16, 2 * GABLE.z).translate(0, GABLE.y1 + 0.04, 0));
  put(brass, ...finial(0, GABLE.y1 + 0.1, -GABLE.z + 0.05, 1.2), ...finial(0, GABLE.y1 + 0.1, GABLE.z - 0.05, 1.2), ...finial(-ROOF.ridge.hx, ROOF.ridge.y + 0.1, 0), ...finial(ROOF.ridge.hx, ROOF.ridge.y + 0.1, 0));

  // brass lanterns: hanging off each pillar's outer side (front and back), and the lamps under the capitals
  const lanterns = new MeshStandardMaterial({ color: 0x3a2a12, emissive: LANTERN, emissiveIntensity: 0.15, roughness: 0.3 });
  const lampsAt: Night["lampsAt"] = [];
  for (const s of [1, -1]) for (const z of [-0.55, 0.55]) {
    const x0 = s * (P.x + HIGH.w / 2), x = s * (P.x + HIGH.w / 2 + 0.6), y = 5.55;
    put(iron, new BoxGeometry(0.7, 0.06, 0.06).translate((x0 + x) / 2, 6.25, z), new CylinderGeometry(0.012, 0.012, 0.36, 4).translate(x, 6.05, z));
    put(brass, new ConeGeometry(0.2, 0.16, 6).translate(x, 5.83, z), new CylinderGeometry(0.15, 0.09, 0.08, 6).translate(x, 5.33, z));
    put(lanterns, new CylinderGeometry(0.15, 0.15, 0.36, 6).translate(x, y, z));
    lampsAt.push({ x, y, z, lantern: true });
  }
  for (const s of [1, -1]) for (const z of [-1, 1]) {
    put(lanterns, new BoxGeometry(0.34, 0.14, 0.16).translate(s * P.x, 6.72, z * (HIGH.w / 2 + 0.08)));
  }

  // ground lamps at the pillars' feet, their pools of light
  const poolGeo: BufferGeometry[] = [];
  for (const s of [1, -1]) for (const z of [-1.6, 1.6]) {
    put(iron, new BoxGeometry(0.34, 0.24, 0.3).translate(s * P.x, 0.12, z));
    put(lanterns, new BoxGeometry(0.26, 0.05, 0.22).translate(s * P.x, 0.26, z));
    poolGeo.push(new PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2).translate(s * P.x, 0.03, z));
    lampsAt.push({ x: s * P.x, y: 0.3, z, lantern: false });
  }
  const halos = new MeshBasicMaterial({ map: glowDisc(), color: 0xff9a45, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const pools = new Mesh(mergeGeometries(poolGeo), halos); pools.renderOrder = 1; g.add(pools);

  // the kiosks either side: a stone base, timber posts, lattice walls lit inside, a tiled hip roof with a finial
  const kiosk = new MeshStandardMaterial({ map: lattice(false), emissive: 0xffa040, emissiveMap: lattice(true), emissiveIntensity: 0, roughness: 0.75 });
  for (const s of [1, -1]) {
    const kx = s * KIOSK.x, kz = KIOSK.z, { w, d, h } = KIOSK;
    put(plinth, tiledBox(w + 0.5, 0.55 + BELOW, d + 0.5, 1.5).translate(kx, (0.55 - BELOW) / 2, kz));
    put(beam, tiledBox(w, 0.9, d, 1).translate(kx, 0.55 + 0.45, kz)); // the lower panelling
    const wall = tiledBox(w - 0.1, h - 1.0, d - 0.1, 0.9); put(kiosk, wall.translate(kx, 0.55 + 0.9 + (h - 1.0) / 2 - 0.05, kz));
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put(beam, new BoxGeometry(0.16, h, 0.16).translate(kx + cx * (w / 2), 0.55 + h / 2, kz + cz * (d / 2)));
    put(beam, tiledBox(w + 0.3, 0.2, d + 0.3, 1).translate(kx, 0.55 + h + 0.1, kz));
    const top = 0.55 + h + 0.2;
    const roof = [roofBand({ hx: w / 2 + 0.95, hz: d / 2 + 0.95, y: top - 0.2 }, { hx: w / 2 + 0.55, hz: d / 2 + 0.55, y: top }, 1.2), roofBand({ hx: w / 2 + 0.55, hz: d / 2 + 0.55, y: top }, { hx: 0.35, hz: 0, y: top + 1.35 }, 1.2)];
    put(tiles, ...roof.map((r) => r.translate(kx, 0, kz)));
    put(beam, new PlaneGeometry(w + 1.1, d + 1.1).rotateX(Math.PI / 2).translate(kx, top - 0.01, kz));
    put(brass, ...finial(kx - 0.35, top + 1.38, kz, 0.8), ...finial(kx + 0.35, top + 1.38, kz, 0.8));
    // a lamp on the post toward the road
    put(lanterns, new BoxGeometry(0.18, 0.24, 0.18).translate(kx - s * (w / 2 + 0.12), 0.55 + h - 0.45, kz - d / 2));
    lampsAt.push({ x: kx - s * (w / 2 + 0.12), y: 0.55 + h - 0.45, z: kz - d / 2, lantern: true });
  }

  // ferns and red heliconia round the pillars' footings and the kiosks
  const fernMat = new MeshStandardMaterial({ map: frond(), alphaTest: 0.45, side: DoubleSide, roughness: 0.75 });
  const ferns: BufferGeometry[] = []; let seed = 101;
  for (const s of [1, -1]) for (const [x, z, size] of [[P.x + 1.6, -1.8, 1.3], [P.x + 0.4, -2.4, 1.1], [P.x + 1.7, 1.7, 1.3], [KIOSK.x - 2.0, KIOSK.z - 1.9, 1.4], [KIOSK.x + 2.2, KIOSK.z + 1.2, 1.5]] as const) {
    ferns.push(fernClump(s * x, z, size, (seed += 37)));
  }
  const fernMesh = new Mesh(mergeGeometries(ferns), fernMat); g.add(fernMesh);
  const red = new MeshStandardMaterial({ color: 0xc8281e, roughness: 0.6 }), stem = new MeshStandardMaterial({ color: 0x3f5f25, roughness: 0.8 });
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
    const x = s * (P.x + 1.2 + i * 0.25), z = -2.0 + i * 0.3, h = 0.9 + i * 0.2;
    put(stem, new CylinderGeometry(0.02, 0.025, h, 5).translate(x, h / 2, z));
    for (let k = 0; k < 4; k++) put(red, new ConeGeometry(0.06, 0.26, 5).rotateZ((k % 2 ? 1 : -1) * 1.1).translate(x + (k % 2 ? 0.07 : -0.07), h - 0.1 - k * 0.11, z));
  }

  // the ENTER WAYANAD DISTRICT board, 15 m before the gate on the driver's left, on a lit stone base
  const bx = 6.6, bz = -15;
  put(plinth, tiledBox(2.6, 0.9 + BELOW, 0.7, 1.5).translate(bx, (0.9 - BELOW) / 2, bz));
  put(stone, tiledBox(2.75, 0.12, 0.85, 2).translate(bx, 0.96, bz));
  put(new MeshStandardMaterial({ color: 0x1f6b45, roughness: 0.6 }), new BoxGeometry(2.4, 1.45, 0.08).translate(bx, 1.82, bz + 0.04));
  const boardFace = new MeshStandardMaterial({ map: districtBoard(), roughness: 0.6, emissive: 0xffffff, emissiveMap: districtBoard(), emissiveIntensity: 0 });
  put(boardFace, new PlaneGeometry(2.3, 1.35).rotateY(Math.PI).translate(bx, 1.82, bz - 0.005));
  put(lanterns, new BoxGeometry(0.3, 0.08, 0.2).translate(bx, 1.04, bz - 0.45));
  const bpool = new Mesh(new PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2).translate(bx, 0.03, bz - 0.6), halos); bpool.renderOrder = 1; g.add(bpool);

  // one mesh per material
  const shadowless = new Set<Material>([panels, sign, halos, lanterns, screen]);
  for (const [m, geos] of parts) {
    const mesh = new Mesh(mergeGeometries(geos), m);
    mesh.castShadow = !shadowless.has(m); mesh.receiveShadow = true; g.add(mesh);
  }

  return {
    group: g,
    night: { lamp, col, sign, panels, lanterns, kiosk: gableFace, walls: kiosk, halos, wet: [stone, block, beam, tiles], lampsAt },
  };
}

export default function Gateway({ curve }: { curve: CatmullRomCurve3 }) {
  const { group, night } = useMemo(() => {
    const b = build(), t = archT(), p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    b.group.position.set(p.x, p.y - 0.6, p.z);
    b.group.rotation.y = Math.atan2(tan.x, tan.z);
    b.group.scale.setScalar(0.1); // metres → scene units
    b.group.name = "gateway";
    // the lanterns and ground lamps, mirrored in the wet road at night (lib/neon)
    b.group.updateMatrixWorld(true);
    const v = new Vector3();
    setLights("gate", b.night.lampsAt.slice(0, 12).map((l) => { v.set(l.x, l.y, l.z).applyMatrix4(b.group.matrixWorld); return { x: v.x, y: v.y, z: v.z, color: l.lantern ? GOLD_GLOW : NEON.pink, power: l.lantern ? 0.6 : 0.8 }; }));
    return b;
  }, [curve]);

  // after dusk the lamps come on: the pillars lit from their heads and feet, the gold words glowing, the lanterns and
  // the kiosks lit inside; at night the pillars' light turns a little neon (lib/neon); in the rain, everything shines
  useFrame(() => {
    const n = nightness(), k = Math.max(n, 0.6 * duskness());
    night.lamp.value = 0.85 * k;
    night.sign.emissiveIntensity = 0.25 + 1.6 * k;
    night.panels.emissiveIntensity = 0.3 * k;
    night.lanterns.emissiveIntensity = 0.15 + 2.2 * k;
    night.kiosk.emissiveIntensity = 1.4 * k;
    night.walls.emissiveIntensity = 1.6 * k;
    night.halos.opacity = 0.55 * k;
    const wet = weather.wet;
    for (const m of night.wet) { m.roughness = (m.userData.dry ??= m.roughness) * (1 - 0.5 * wet); m.color.setScalar(1 - 0.2 * wet); }
  });
  return <primitive object={group} />;
}

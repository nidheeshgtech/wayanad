"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending, Box3, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, Group, Material, MathUtils, Matrix4, Mesh, MeshStandardMaterial,
  Object3D, PlaneGeometry, Quaternion, Raycaster, SphereGeometry, SpotLight, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type PerspectiveCamera,
} from "three";
import { CAR, game, setVehicle, type View } from "@/lib/game";
import { collideRemotes, net } from "@/lib/net";
import { followWatched } from "@/lib/watch";
import { settle, simulate, type RoadInfo } from "@/lib/carPhysics";
import { legRoad, mainRoom, projectMain, street, streets, switchRoads } from "@/lib/streets";
import { collideOnMain, fleetsOf } from "@/lib/streetTraffic";
import { stationRoom, town } from "@/lib/townLife";
import { collidePlayer, trafficControl } from "@/lib/traffic";
import { collidePeople } from "@/components/scene/Pedestrians";
import { loadVehicle, mergeInto } from "@/lib/vehicleAssets";
import { forestRoad, height, roadShapeAt, SECTION, shoulderDrop } from "@/lib/terrain";
import { splitStill, trueAxle } from "@/lib/wheelStill";
import { offRoadInfo } from "@/lib/offroad";
import { scrollState } from "@/lib/scrollState";
import { driveT, driveT2, driveT7, driveT8, FOREST_ROUTE } from "@/lib/drive";
import { weather } from "@/lib/weather";
import { duskness, nightness } from "@/lib/theme";
import { tickBadges } from "@/lib/badges";
import { prepareVehicle } from "@/lib/carModel";
import { cutBikeWheels } from "@/lib/bikeWheels";
import { instanceWheels } from "@/lib/wheelInstances";
import { modelWheels } from "@/lib/modelWheels";
import { blurDisc, blurFor, blurMaterial, RIM_INSET } from "@/lib/wheelBlur";
import { carOf, colourOf, type Choice, type Plate } from "@/data/cars";
import { driverOf, personHeight } from "@/data/drivers";
import { fitHeadroom, hideStandIn, loadCast, makeActor, poseSeat, seat, type Actor, type Seat } from "@/lib/people";
import { hit, impact, noteCrash } from "@/lib/impact";
import { announce, crash, drive as scoreDrive, scrape as scoreScrape, score } from "@/lib/score";
import { frameTimed } from "@/lib/perf";
import { mirror } from "@/lib/mirror";
import type { ActId } from "@/data/acts";
import { lightBar, own } from "@/lib/emergency";

/* The car you drive: a compact SUV, unbranded (CC BY — public/models/traffic/ATTRIBUTION.md; scripts/retouch/player-suv.mjs
 * takes the maker's badges off and puts WAYANAD on the plates), 4.0 m long, in units
 * of 10 m with +z forward and +x its left. Camera views (C cycles them): behind it, close behind, on the bonnet. */
/** Phase one ends just past the Lakkidi gate: the car brakes by itself over the last `brake` units and stops `after`
 * units (400 m) beyond the arch, and the HUD says goodbye. */
const GATE = { after: 40, brake: 12 };
const END_T = 0.995; // where the road from Adivaram ends, at Kalpetta (the card for the road on to Sulthan Bathery)
/** Speed felt: from `from` units/s (~32 km/h) over `span` to full (~90 km/h); the view widens by `fov` degrees, the chase
 * camera sits `back` (a fraction) further behind. The speed streaks at the screen's edges (DriveHud) read game.speedFx. */
const SPEED_FX = { from: 0.9, span: 1.6, fov: 12, back: 0.18 };
/** A soft round glow for the lamp sprites (one texture for all). */
let glowTex: CanvasTexture | null = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,255,255,0.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (glowTex = new CanvasTexture(c));
}
const VIEW = {
  // (both chase views sit well above the roof, as racing games' do, so you see over your own car to the traffic ahead:
  // at 1.8 m up — 40 cm over a roof — the car hid the road for ~18 m in front of it)
  chase: { back: 0.8, up: 0.28, ahead: 1.2, aimUp: 0.02 },
  back: { back: 0.62, up: 0.17, ahead: 1.2, aimUp: 0.04 }, // looking back (held): in front of the car, facing down the road
  // close behind, as racing games' near chase: a little above the roof looking down onto it, the car in the lower third,
  // aimed well down the road so bends and traffic come into view sooner (was 5 m back at roof height: the car filled
  // the middle of the screen and hid what was ahead)
  near: { back: 0.55, up: 0.23, ahead: 1.5, aimUp: 0 },
  hood: { at: new Vector3(0, 0.156, 0.05), look: new Vector3(0, 0.132, 1.2) }, // eye just ahead of the windscreen, in the car's frame
  ride: { at: new Vector3(0, 0.152, 0.03), look: new Vector3(0, 0.12, 1.2) },   // a bike's "bonnet" view: the rider's eyes, over the bars
};
/** Dents (cars): a hit pushes the body in round where it struck — `depth` at full strength, fading over `radius` —
 * never more than `max` from the original shape anywhere; a new climb repairs it. Units of 10 m. */
const DENT = { depth: 0.014, radius: 0.075, max: 0.03 };
const BIKE_LEAN = 0.44; // rad (~25°): the most a bike leans into a bend; full from ~45 km/h, a third of it at a standstill
const YAW = { tau: 0.22, maxRate: 2.4 }; // the chase camera's heading: a damped follow, capped so hairpins never whip it round
const BLEND = 0.4; // s to glide between views
const up = new Vector3(0, 1, 0);

/** scroll progress (0–1) whose drive table gives road position t: the inverse of lib/drive's lookups */
function progressFor(fn: (q: number) => number, t: number) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fn(mid) < t) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** The plane of a set of points (the steering wheel's rim): its centre and normal, from the points' covariance. */
function plane(points: Vector3[]) {
  const c = points.reduce((a, p) => a.add(p), new Vector3()).divideScalar(points.length);
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of points) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += d[i] * d[j]; }
  const mul = (v: Vector3) => new Vector3(m[0] * v.x + m[1] * v.y + m[2] * v.z, m[3] * v.x + m[4] * v.y + m[5] * v.z, m[6] * v.x + m[7] * v.y + m[8] * v.z);
  const power = (v: Vector3, not?: Vector3) => { for (let i = 0; i < 40; i++) { v = mul(v); if (not) v.addScaledVector(not, -v.dot(not)); v.normalize(); } return v; };
  const e1 = power(new Vector3(1, 0.3, 0.2)), e2 = power(new Vector3(0.2, 1, 0.3), e1);
  return { centre: c, normal: new Vector3().crossVectors(e1, e2).normalize() };
}

/** The rear number plate (data/cars.ts `plate`): the box round that part's faces behind the middle of the car, in the
 * car's own frame (+z forward). Names in the file lose their dots in three.js ("boot_grille.2_0" → "boot_grille2_0"). */
function rearPlate(model: Object3D, spec: Plate) {
  if (spec.at) {
    // no plate in the file: on the back of the car at that height (the first surface met coming from behind)
    const y = spec.at.y / 10, hits = new Raycaster(new Vector3(0, y, -5), new Vector3(0, 0, 1)).intersectObject(model, true);
    if (!hits.length) return null;
    const z = hits[0].point.z, w = spec.at.w / 20, h = spec.at.h / 20;
    return new Box3(new Vector3(-w, y - h, z), new Vector3(w, y + h, z + 0.001));
  }
  const strip = (n: string) => n.replace(/[\s.:/[\]]/g, ""), want = spec.part ? strip(spec.part) : null;
  const box = new Box3(), v = new Vector3();
  model.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const hit = want ? strip(m.name) === want || strip(m.parent?.name ?? "") === want : ([m.material].flat() as Material[]).some((x) => x.name === spec.material);
    if (!hit) return;
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); if (v.z < 0) box.expandByPoint(v); }
  });
  const size = box.getSize(v);
  return box.isEmpty() || size.x < 0.02 || size.x > 0.1 ? null : box; // a plate is 30–70 cm wide; anything else is a wrong guess
}
/** A front plate where the file has none of its own: on the nose at that height (the first surface met from ahead). */
function frontPlate(model: Object3D, at: { y: number; w: number; h: number }) {
  const y = at.y / 10, hits = new Raycaster(new Vector3(0, y, 5), new Vector3(0, 0, -1)).intersectObject(model, true);
  if (!hits.length) return null;
  const z = hits[0].point.z, w = at.w / 20, h = at.h / 20;
  return new Box3(new Vector3(-w, y - h, z - 0.001), new Vector3(w, y + h, z));
}
/** Your name on a white plate, in dark letters sized to fit. */
function drawPlate(canvas: HTMLCanvasElement, name: string) {
  const g = canvas.getContext("2d")!, W = canvas.width, H = canvas.height;
  g.fillStyle = "#f4f4f1"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#1b1b1b"; g.lineWidth = H * 0.06; g.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H - H * 0.1);
  g.fillStyle = "#111"; g.textAlign = "center"; g.textBaseline = "middle";
  let size = H * 0.66;
  do { g.font = `700 ${size}px Arial, Helvetica, sans-serif`; size -= 2; } while (g.measureText(name).width > W * 0.86 && size > 10);
  g.fillText(name, W / 2, H * 0.54);
}

/** A seated driver: shirt, arms to the wheel, head with hair — simple smooth shapes, seen through the glass. */
function driver(wheel: Vector3) {
  const g = new Group(), skin = new MeshStandardMaterial({ color: 0x7a5038, roughness: 0.7 });
  const shirt = new MeshStandardMaterial({ color: 0xd9d4c6, roughness: 0.85 }), hair = new MeshStandardMaterial({ color: 0x141110, roughness: 0.6 });
  const part = (geo: BufferGeometry, mat: Material, x: number, y: number, z: number, rx = 0, rz = 0) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = false; g.add(m); return m; };
  part(new CapsuleGeometry(0.0155, 0.032, 4, 10), shirt, 0, 0.083, -0.06, -0.12);                      // torso
  part(new SphereGeometry(0.0105, 14, 12), skin, 0, 0.122, -0.052);                                    // head
  part(new SphereGeometry(0.0108, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.1245, -0.054); // hair
  for (const s of [1, -1]) part(new CapsuleGeometry(0.0045, 0.04, 4, 8), shirt, s * 0.014, 0.088, -0.03, -1.15, s * 0.25); // arms forward to the wheel
  g.position.set(wheel.x, 0, wheel.z); g.name = "simple-driver";
  return g;
}

export default function PlayerCar({ curve, forest, choice }: { curve: CatmullRomCurve3; forest: CatmullRomCurve3 | null; choice: Choice }) {
  // the car you picked (data/cars.ts), in its paint (lib/carModel), drawn at its own length; it handles like the rest
  const car = carOf(choice.car), LENGTH = car.length / 10;
  const source = use(loadVehicle(car.file));
  const camera = useThree((s) => s.camera);
  const roads = useMemo<RoadInfo[]>(() => [
    // (opening at the side streets' mouths and the petrol pumps' forecourts: lib/streets, lib/townLife)
    // (and open ground beside it, to drive out onto: the plateau past the churam, all along the forest road — lib/offroad)
    { curve, length: curve.getLength(), widen: (t: number) => roadShapeAt(t).widen, room: (s: number, side: number) => Math.max(mainRoom(curve, s, side), stationRoom(s, side)), ...offRoadInfo(curve, "plateau") },
    ...(forest ? [{ curve: forest, length: forest.getLength(), widen: () => 0, room: (s: number, side: number) => Math.max(mainRoom(forest, s, side), stationRoom(s, side, "forest")), ...offRoadInfo(forest, "forest") }] : []),
  ], [curve, forest]);
  // each leg's side streets as roads (lib/streets), by game.street
  const streetRoads = useMemo(() => [streets(curve).map((st) => st.info), forest ? streets(forest).map((st) => st.info) : []], [curve, forest]);

  const [respray, setRespray] = useState<string | null>(town.paint); // the paint garage's colour this drive (lib/townLife)
  const rig = useMemo(() => {
    // scale the model to 4.0 m, wheels on the ground, centred
    const wrap = new Group(), model = prepareVehicle(source.clone(true), car, respray ?? choice.paintHex ?? colourOf(choice.colour).hex); wrap.add(model);
    const box = new Box3().setFromObject(model), size = box.getSize(new Vector3()), k = LENGTH / size.z;
    model.scale.setScalar(k); model.updateMatrixWorld(true);
    const b2 = new Box3().setFromObject(model), c2 = b2.getCenter(new Vector3());
    model.position.set(-c2.x, -b2.min.y, -c2.z); model.updateMatrixWorld(true);
    const plateBox = rearPlate(model, car.plate), frontBox = car.plate.front ? frontPlate(model, car.plate.front) : null;

    const root = new Group(); root.name = "player-car";
    const body = new Group(); root.add(body); // pitches and rolls on its springs; the wheels stay on the road
    const looks = new Map<string, MeshStandardMaterial>(); // (plain surfaces' shared materials: lib/vehicleAssets mergeInto)
    const under = (o: Object3D, test: (n: Object3D) => boolean) => { for (let p: Object3D | null = o; p; p = p.parent) if (test(p)) return p; return null; };
    const isWheel = (n: Object3D) => /wheel_(lf|rf|lr|rr)_dummy/i.test(n.name), isSteer = (n: Object3D) => /^steer/i.test(n.name);
    const meshes: Mesh[] = []; model.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
    let stat = meshes.filter((m) => !under(m, isWheel) && !under(m, isSteer)); const steer = meshes.filter((m) => !under(m, isWheel) && under(m, isSteer));

    // wheels: a pivot at each wheel's centre (front ones steer about it), a spinner inside it that rolls
    // (`roll`: turns per unit of the game's wheel angle — it assumes a 33 cm tyre — for this wheel's real size;
    // `angle`: where it has turned to)
    const wheels: { pivot: Group; spinner: Group; front: boolean; roll?: number; angle?: number }[] = [];
    const blur = blurMaterial(); // (the wheels' motion blur, lib/wheelBlur: one material, faded with the spin)
    // (in this model one "wheel" node holds all four wheels, each a child: each child with meshes is a wheel)
    const dummies = new Set<Object3D>(); for (const m of meshes) { const d = under(m, isWheel); if (d) dummies.add(d); }
    const units: Object3D[] = [];
    for (const d of dummies) {
      const kids = d.children.filter((c) => { let any = false; c.traverse((o) => { any ||= (o as Mesh).isMesh; }); return any; });
      units.push(...(kids.length > 1 ? kids : [d]));
    }
    // a model whose wheels go by other names, or are baked into another part: found or cut out (lib/modelWheels)
    if (!units.length && car.wheels) {
      const held = new Group(); wrap.add(held);
      const found = modelWheels(model, car.wheels, held);
      const inUnit = (m: Mesh) => found.units.some((u) => under(m, (n) => n === u));
      stat = [...stat.filter((m) => !found.replaced.has(m) && !inUnit(m)), ...[...found.replaced.values()].filter((m): m is Mesh => !!m)];
      units.push(...found.units);
    }
    // (wheels cut out of a part they're baked into take the caliper and a strip of suspension with them; a model's own
    // wheel nodes don't)
    const cutWheels = !!car.wheels && "cut" in car.wheels;
    for (const d of units) {
      const box = new Box3().setFromObject(d), c = (d.userData.centre as Vector3 | undefined)?.clone() ?? box.getCenter(new Vector3());
      const r = (d.userData.radius as number | undefined) ?? box.getSize(new Vector3()).y / 2;
      const pivot = new Group(), spinner = new Group(); pivot.position.copy(c); pivot.add(spinner); root.add(pivot);
      root.updateMatrixWorld(true);
      const own: Mesh[] = []; d.traverse((o) => { if ((o as Mesh).isMesh) own.push(o as Mesh); });
      mergeInto(own, spinner, { byLook: true, looks });
      // what sits in the wheel but doesn't roll (the caliper, a strip of suspension): held on the pivot, so it steers
      // with the wheel and stays put as it turns (lib/wheelStill)
      for (const m of spinner.children.slice() as Mesh[]) {
        if (!m.isMesh || !cutWheels) continue;
        const { spin, still } = splitStill(m.geometry);
        if (!still) continue;
        m.geometry.dispose(); m.geometry = spin;
        const held = new Mesh(still, m.material); held.name = `${m.name}-still`; held.castShadow = m.castShadow; held.receiveShadow = m.receiveShadow; pivot.add(held);
      }
      // its true axle and centre (a front wheel modelled toed in or leaned wobbled as it rolled about x): the wheel laid
      // straight on x, centred on its pivot; what's held still stays where it was
      if (!car.bike) {
        const spinning = (spinner.children as Mesh[]).filter((m) => m.isMesh), fit = trueAxle(spinning.map((m) => m.geometry));
        if (fit && (fit.tilt > 2 || fit.centre.length() > 0.0005)) { // (past 2°, or 5 mm: below that it can't be seen, and the four stay one instanced draw)
          const moved = fit.centre.clone().applyQuaternion(fit.q.clone().invert());
          for (const m of spinning) { m.geometry.applyQuaternion(fit.q); m.geometry.translate(-fit.centre.x, -fit.centre.y, -fit.centre.z); }
          for (const h of pivot.children) if ((h as Mesh).isMesh && h.name.endsWith("-still")) (h as Mesh).geometry.translate(-moved.x, -moved.y, -moved.z);
          pivot.position.add(moved);
          if (process.env.NODE_ENV !== "production") console.info(`[wheels] ${car.id} wheel at z ${c.z.toFixed(3)}: straightened ${fit.tilt.toFixed(2)}°, centre moved ${(moved.length() * 1000).toFixed(2)} mm·10`);
        }
      }
      wheels.push({ pivot, spinner, front: c.z > 0, roll: r > 0.012 && r < 0.08 ? 0.033 / r : 1 });
      // the blur disc on its outer face (it steers with the wheel, and needn't turn: it's round)
      if (!car.bike && Math.abs(c.x) > 0.01) { const side = Math.sign(c.x), disc = blurDisc(r, blur); disc.position.x = (side > 0 ? box.max.x : box.min.x) - side * r * RIM_INSET - c.x; /* (its real outer face: the pivot isn't always the wheel's middle) */ disc.rotation.y = side * Math.PI / 2; disc.visible = true; pivot.add(disc); } // (shown by its material: rig.blur.visible)
    }
    const wheelSet = instanceWheels(wheels, root); // (four copies of one wheel: one draw per material for all four)
    // a bike's wheels are baked into its body in the file: cut out (lib/bikeWheels) so they roll too (the rider aside).
    // They go in `body`, not `root`: a bike leans into bends as one piece (body rolls about the tyres' contact line,
    // y = 0), so wheels left upright in `root` came apart from a leaning bike.
    if (car.bike && !wheels.length) {
      const cut = cutBikeWheels(stat.filter((m) => m.name !== "rider"), body, LENGTH);
      if (cut) {
        stat = [...cut.rest, ...stat.filter((m) => m.name === "rider")];
        for (const w of cut.wheels) { body.add(w.pivot); wheels.push(w); }
        for (const m of cut.rest) m.removeFromParent(); // (merged into the body below)
        if (process.env.NODE_ENV !== "production") (globalThis as { __bikeWheels?: unknown }).__bikeWheels = cut.wheels.map((w) => ({ at: w.pivot.position.toArray(), front: w.front, parts: w.spinner.children.length, w }));
      }
    }
    // the steering wheel: turns about its own column (the normal of the rim's plane)
    let steering: { pivot: Group; axis: Vector3 } | null = null;
    if (steer.length) {
      const pts: Vector3[] = [];
      for (const m of steer) { const p = m.geometry.getAttribute("position"); for (let i = 0; i < p.count; i += 3) pts.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); }
      const { centre, normal } = plane(pts), pivot = new Group(); pivot.position.copy(centre); body.add(pivot); body.updateMatrixWorld(true);
      mergeInto(steer, pivot, { byLook: true, looks });
      steering = { pivot, axis: normal };
      body.add(driver(centre));
    }
    mergeInto(stat, body, { byLook: true, looks });
    // lamps: the model's own light materials glow (tail and brake lamps red, headlamps warm white)
    const lamps = { head: [] as MeshStandardMaterial[], tail: [] as MeshStandardMaterial[] };
    body.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (!m || !("emissive" in m)) return;
      if (/front_light/i.test(m.name)) { m.emissive = new Color(0xfff2d6); lamps.head.push(m); }
      if (/rear_light/i.test(m.name)) { m.emissive = new Color(0xff2a1a); lamps.tail.push(m); }
    });
    const spot = new SpotLight(0xfff0d0, 0, 9, 0.5, 0.6, 1.2); spot.position.set(0, 0.07, LENGTH / 2);
    const target = new Object3D(); target.position.set(0, -0.15, 4); root.add(spot, target); spot.target = target;
    // brake and reversing glows: soft sprites over the tail lamps, so a press of the brake reads from the chase camera
    // in any light (the lamp material alone is a dull red in daylight)
    const tail = new Box3(); body.updateMatrixWorld(true);
    body.traverse((o) => { const m = o as Mesh; if (m.isMesh && lamps.tail.includes(m.material as MeshStandardMaterial)) tail.expandByObject(m); });
    if (tail.isEmpty()) tail.set(car.bike ? new Vector3(-0.012, 0.072, -LENGTH / 2 + 0.01) : new Vector3(-0.09, 0.07, -LENGTH / 2), car.bike ? new Vector3(0.012, 0.08, -LENGTH / 2 + 0.02) : new Vector3(0.09, 0.09, -LENGTH / 2 + 0.01));
    const w = tail.max.x - tail.min.x, y = (tail.min.y + tail.max.y) / 2, z = tail.min.z - 0.004;
    const glow = (color: number, size: number, xs: number[]) => {
      const material = new SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false });
      const sprites = xs.map((x) => { const sp = new Sprite(material); sp.position.set(x, y, z); sp.scale.setScalar(size); sp.visible = false; body.add(sp); return sp; });
      material.userData.sprites = sprites; // (shown only while lit: a sprite at opacity 0 is still a draw call)
      return material;
    };
    const brakeGlow = glow(0xff2a14, 0.07, [tail.min.x + w * 0.1, tail.max.x - w * 0.1]);
    const reverseGlow = glow(0xfff4e8, 0.045, [tail.min.x + w * 0.3, tail.max.x - w * 0.3]);
    // your name over the rear plate (shown once you've started with a name; else the plate's own WAYANAD)
    let plate: { mesh: Mesh; front: Mesh | null; canvas: HTMLCanvasElement; tex: CanvasTexture; text: string } | null = null;
    if (plateBox) {
      const size = plateBox.getSize(new Vector3()), mid = plateBox.getCenter(new Vector3());
      const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = Math.round(512 * Math.min(0.5, Math.max(0.18, size.y / size.x)));
      const tex = new CanvasTexture(canvas); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
      const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: new Color(0xffffff), emissiveMap: tex, emissiveIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -2 }));
      mesh.scale.set(size.x, size.y, 1); mesh.position.set(mid.x, mid.y, plateBox.min.z - 0.0006); mesh.rotation.y = Math.PI; mesh.visible = false;
      body.add(mesh);
      // (and the same on the nose, where the model has a blank front plate)
      let front: Mesh | null = null;
      if (frontBox) {
        const fs = frontBox.getSize(new Vector3()), fm = frontBox.getCenter(new Vector3());
        front = new Mesh(mesh.geometry, mesh.material); front.scale.set(fs.x, fs.y, 1); front.position.set(fm.x, fm.y, frontBox.max.z + 0.0006); front.visible = false;
        body.add(front);
      }
      plate = { mesh, front, canvas, tex, text: "" };
    }
    // the body's panels, for dents: their own copy of the shape to push in, and the original to repair from (cars only)
    const panels: { mesh: Mesh; orig: Float32Array }[] = [];
    if (!car.bike) body.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || m === plate?.mesh || m === plate?.front || !(m.geometry.getAttribute("position") instanceof BufferAttribute)) return;
      m.geometry = m.geometry.clone();
      panels.push({ mesh: m, orig: (m.geometry.getAttribute("position").array as Float32Array).slice() });
    });
    const dims = new Box3().setFromObject(body).getSize(new Vector3());
    // the police jeep and the ambulance: their light bar on the roof (lit while you drive them: see the frame loop)
    let flash: ((t: number, on?: boolean) => void) | null = null;
    if (car.siren) { const lb = lightBar(0.11, 0.24); lb.bar.position.set(0, new Box3().setFromObject(body).max.y + 0.002, 0); body.add(lb.bar); flash = lb.flash; }
    return { root, body, wheels, wheelSet, steering, lamps, spot, brakeGlow, reverseGlow, plate, panels, dims, flash, blur };
  }, [source, LENGTH, choice.colour, choice.paintHex, respray, car.plate, car.bike, car.siren, car.wheels]);
  // what you're riding sets the handling (lib/game setVehicle); a fresh body has no dents
  useMemo(() => { setVehicle(!!car.bike, car.heavy ? { halfL: LENGTH / 2, halfW: car.heavy.width / 20 } : undefined, car.handling); game.damage = 0; own.siren = !!car.siren; game.supercar = car.sound === "super"; }, [car.bike, car.heavy, car.siren, car.handling, car.sound, LENGTH, rig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { own.siren = false; }, []);
  const dentRun = useRef(-1);
  /** A dent where the car was hit: `where` in the car's own frame (x right, y up, z forward), `k` 0–1. */
  const dent = (where: Vector3, k: number) => {
    if (!rig.panels.length || k < 0.12) return;
    game.damage = Math.min(1, game.damage + k * 0.22);
    const c = new Vector3(0, rig.dims.y * 0.45, 0), v = new Vector3(), o = new Vector3(), dir = new Vector3();
    const depth = DENT.depth * k, r2 = DENT.radius * DENT.radius;
    for (const { mesh, orig } of rig.panels) {
      const pos = mesh.geometry.getAttribute("position") as BufferAttribute, a = pos.array as Float32Array;
      let touched = false;
      for (let i = 0; i < pos.count; i++) {
        v.set(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
        const d2 = v.distanceToSquared(where);
        if (d2 > r2) continue;
        const f = (1 - Math.sqrt(d2 / r2)) ** 2 * (0.75 + 0.5 * Math.random());
        v.addScaledVector(dir.subVectors(c, v).normalize(), depth * f);
        o.set(orig[i * 3], orig[i * 3 + 1], orig[i * 3 + 2]);
        if (v.distanceTo(o) > DENT.max) v.sub(o).setLength(DENT.max).add(o);
        a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; touched = true;
      }
      if (touched) { pos.needsUpdate = true; mesh.geometry.computeVertexNormals(); }
    }
  };
  const repair = () => {
    game.damage = 0;
    for (const { mesh, orig } of rig.panels) { const pos = mesh.geometry.getAttribute("position") as BufferAttribute; (pos.array as Float32Array).set(orig); pos.needsUpdate = true; mesh.geometry.computeVertexNormals(); }
  };

  // your driver (data/drivers.ts) in the seat: sitting, hands to the bars or the wheel (lib/people). Until they've
  // loaded, the simple built rider or driver stands in; then that's hidden.
  const seated = useRef<Seat | null>(null);
  useEffect(() => {
    let gone = false, placed: Actor | null = null;
    const id = choice.driver;
    void loadCast(id).then(([src, clips]) => {
      if (gone) return;
      const actor = makeActor(id, src, clips, driverOf(id).height / 10); // units of 10 m
      // (a model without its own steering wheel part says where the wheel is: data/cars `seat`)
      const wheel = rig.steering?.pivot.position ?? (car.seat ? new Vector3(car.seat.x * LENGTH, car.seat.y * LENGTH, car.seat.z * LENGTH) : null);
      seated.current = seat(actor, rig.body, !!car.bike, LENGTH, wheel, false, car.feet);
      fitHeadroom(seated.current, rig.body, driverOf(id).height / 10); // (their head under the roof, not through it)
      hideStandIn(rig.root); placed = actor;
    });
    return () => { gone = true; seated.current = null; if (placed) { placed.mixer.stopAllAction(); placed.root.removeFromParent(); } };
  }, [rig, choice.driver, car.bike, LENGTH]);
  // riding along: the driver of a vehicle you took, moved over to the passenger seat (or the back of the bike)
  const riding = useRef<Seat | null>(null);
  useEffect(() => {
    const id = choice.passenger; if (!id) return;
    let gone = false, placed: Actor | null = null;
    void loadCast(id, true).then(([src, clips]) => {
      if (gone) return;
      const actor = makeActor(id, src, clips, personHeight(id) / 10);
      const wheel = rig.steering?.pivot.position ?? (car.seat ? new Vector3(car.seat.x * LENGTH, car.seat.y * LENGTH, car.seat.z * LENGTH) : null);
      riding.current = seat(actor, rig.body, !!car.bike, LENGTH, wheel, true, car.feet); placed = actor;
      fitHeadroom(riding.current, rig.body, personHeight(id) / 10);
    }, () => {});
    return () => { gone = true; riding.current = null; if (placed) { placed.mixer.stopAllAction(); placed.root.removeFromParent(); } };
  }, [rig, choice.passenger, car.bike, car.seat, LENGTH]);
  useFrame((_, dt) => {
    rig.flash?.(performance.now() / 1000, !game.foot.on); // (the police jeep's / ambulance's lights while you drive it)
    const S = seated.current, R = riding.current;
    if (R) poseSeat(R, rig.body, dt);
    if (!S) return;
    // on a bike's own view the camera is at the rider's eyes: no rider in the way
    S.actor.root.visible = !game.foot.on && !(car.bike && cam.current.view === "hood"); // (out walking: not in the seat)
    poseSeat(S, rig.body, dt);
  });

  const footWas = useRef(false);
  const washSeen = useRef(town.washed), paintSeen = useRef(town.repaint);
  const cam = useRef({ yaw: 0, y: 0, lift: 0, boom: 1, ready: false, view: game.view as View | "back", blend: 1, from: new Vector3(), fromQ: new Quaternion() });
  const spun = useRef(game.wheel); // (the game's wheel angle last frame)
  const lastScrape = useRef(0), contact = useRef({ loss: 0, peak: 0 }), touching = useRef({ peak: 0, clear: 0 }), spring = useRef({ pitch: 0, roll: 0, vp: 0, vr: 0 }), lastReset = useRef(game.reset), lastLeg = useRef(game.leg);
  const tmp = useMemo(() => ({ p: new Vector3(), tan: new Vector3(), left: new Vector3(), fwd: new Vector3(), r: new Vector3(), n: new Vector3(), m: new Matrix4(), q: new Quaternion(), want: new Vector3(), look: new Vector3(), dir: new Vector3(), a: new Vector3(), b: new Vector3(), qa: new Quaternion() }), []);

  // before the director and traffic each frame (negative priority runs first and leaves rendering to R3F)
  useFrame((_, dt) => frameTimed("player", () => {
    const road = roads[Math.min(game.leg, roads.length - 1)];
    if (dentRun.current !== score.run) { if (dentRun.current >= 0) repair(); dentRun.current = score.run; } // a new climb: a fresh car
    // the car wash takes the dents out; the paint garage resprays it for this drive (lib/townLife)
    if (washSeen.current !== town.washed) { washSeen.current = town.washed; repair(); }
    if (paintSeen.current !== town.repaint) { paintSeen.current = town.repaint; if (town.paint !== respray) setRespray(town.paint); } // (the car is made again in it)
    if (game.reset !== lastReset.current || game.leg !== lastLeg.current) { lastReset.current = game.reset; lastLeg.current = game.leg; settle(); cam.current.ready = false; }
    let alpha = 1;
    const speedBefore = game.speed;
    if (game.hold) { game.speed = 0; Object.assign(game.input, { throttle: 0, brake: 0 }); }
    // out on foot (OnFoot): the vehicle stands where you left it, and the keys walk you instead
    if (game.foot.on) game.speed = 0;
    // watching someone drive (Watch me drive, lib/watch): their car, where the room says it is; nothing else runs
    if (net.watching && game.started) followWatched(performance.now());
    else if (game.started && game.phase === "drive" && !game.paused && !game.hold && !game.foot.on) {
      // the climb ends at the Lakkidi gate. In a private room's race everyone stops there (the room's rounds follow);
      // otherwise the road stays open past it, on through Vythiri to Kalpetta (DriveHud cheers the finish as you pass)
      const gateStop = scrollState.arch * road.length + GATE.after, ending = game.leg === 0 && !!net.party && game.s > gateStop - GATE.brake;
      if (ending) { game.input.throttle = 0; game.input.brake = game.speed > 0.02 ? 0.45 : 0; }
      // on a side street (lib/streets): the physics runs in the street's own coordinates, then back to the main road's
      const legCurve = game.leg === 1 && forest ? forest : curve, legStreets = streetRoads[game.leg] ?? [];
      const SR = game.street >= 0 ? legStreets[game.street] ?? null : null;
      if (SR) { Object.assign(game, { s: street.s, lat: street.lat, psi: street.psi }); game.prev = { ...street.prev }; }
      alpha = simulate(SR ?? road, dt);
      if (SR) { Object.assign(street, { s: game.s, lat: game.lat, psi: game.psi }); street.prev = { ...game.prev }; }
      if ((game.leg === 0 || forest) && switchRoads(legCurve)) settle();
      if (game.leg === 0) { scoreDrive(dt, game.s, game.speed); tickBadges(dt, weather.rain, nightness(), game.speed); } // points for new road, the clean-driving streak, time in rain / dark
      if (ending && (game.speed <= 0.02 || game.s >= gateStop)) { game.speed = 0; game.input.brake = 0; game.phase = "gate"; }
      // on a side street its own traffic (lib/streetTraffic), in the street's coordinates; else the highway's
      const fleets = fleetsOf(legRoad()), onSt = game.street >= 0 && !!fleets[game.street] && !!SR;
      if (onSt || (game.street < 0 && (game.leg === 1 ? !!forest : trafficControl.curve === curve))) {
        const at = onSt ? street : game;
        const p = { s: at.s, lat: at.lat, speed: game.speed, halfL: CAR.halfL, halfW: CAR.halfW, steer: game.steer, psi: at.psi };
        const knock = onSt ? collidePlayer(fleets[game.street], SR!.curve, SR!.widen, p)
          : game.leg === 1 ? Math.max(collideOnMain(legCurve, road.widen, p, "forest"), trafficControl.curve === legCurve ? collidePlayer(trafficControl.fleet, legCurve, road.widen, p) : 0)
          : Math.max(collidePlayer(trafficControl.fleet, curve, road.widen, p), collideRemotes(p), collideOnMain(curve, road.widen, p, "churam"));
        // someone knocked over on the shoulder: a jolt, the streak lost and points off, and a word
        if (!onSt && game.leg === 0 && collidePeople(p, road.length) > 0) { hit(0.45); if (game.leg === 0) { crash(); announce("Watch out for people!", "loss"); } }
        if (p.s !== at.s) { at.s = p.s; at.prev.s = p.s; }
        if (p.lat !== at.lat) { at.lat = p.lat; at.prev.lat = p.lat; at.psi = p.psi; }
        if (onSt) projectMain(legCurve);
        game.speed = p.speed; game.bump = Math.max(game.bump, knock);
        // collision feedback (lib/impact): a knock is the closing speed, 1 ≈ 36 km/h. One contact shows once (creeping
        // round a vehicle you're touching stays quiet), again only if it gets clearly harder
        const T = touching.current;
        if (knock > 0) {
          if (knock > T.peak + 0.12) {
            hit(knock); if (T.peak === 0 && knock > 0.15) crash(); if (knock > 0.3) noteCrash(game.s, game.leg); T.peak = knock;
            // the dent: the front if you were going forward into it, else the back
            dent(new Vector3((Math.random() - 0.5) * rig.dims.x * 0.6, rig.dims.y * (0.35 + Math.random() * 0.2), (speedBefore >= 0 ? 1 : -1) * rig.dims.z * 0.5), knock);
          }
          T.clear = 0;
        }
        else if ((T.clear += dt) > 0.4) T.peak = 0;
      }
      if (game.leg === 0 && game.s > road.length * END_T) { game.phase = "between"; game.speed = 0; }
      const stop = FOREST_ROUTE.stop * road.length;
      if (game.leg === 1 && game.s >= stop) { game.s = stop; game.speed = 0; game.phase = "finished"; }
    } else if (!game.paused && !game.foot.on) game.input.throttle = 0;
    if (!game.paused) game.bump *= Math.exp(-dt * 6);
    // hitting the barrier or the bank: how hard is the speed it takes off you over the contact (the edge's own number
    // only sees the angle, so a fast glancing hit read as a graze); sliding on along it at the same speed stays quiet
    const C2 = contact.current;
    // (one contact shows once, and again only if it gets clearly harder: grinding along doesn't keep the screen red)
    const scoring = game.started && game.phase === "drive" && !game.paused && game.leg === 0;
    if (game.scrape > 0.04) {
      C2.loss += Math.max(0, Math.abs(speedBefore) - Math.abs(game.speed));
      const strength = Math.min(1, Math.max(game.scrape, C2.loss * 1.6));
      if (scoring) scoreScrape(dt); // points drain while you grind along the barrier; a hard hit loses the streak
      if (strength > C2.peak + 0.12) {
        hit(strength); if (scoring && strength > 0.4 && C2.peak < 0.4) crash(false); C2.peak = strength;
        // the barrier or the bank: along the side that hit it (+lat is the road's left, the car's −x), toward the front
        dent(new Vector3(-Math.sign(game.street >= 0 ? street.lat : game.lat) * rig.dims.x * 0.5, rig.dims.y * (0.3 + Math.random() * 0.25), rig.dims.z * (0.1 + Math.random() * 0.3)), strength);
      }
    } else if (game.scrape < 0.02) { C2.loss = 0; C2.peak = 0; }
    lastScrape.current = game.scrape;

    // drawn between the last two physics steps
    // (on a street the car is drawn on it, in its coordinates; the act, the places and the km stay the main road's)
    const legSt = streetRoads[game.leg]?.[game.street], onSt = game.street >= 0 && !!legSt, R = onSt ? legSt! : road, at = onSt ? street : game;
    const s = at.prev.s + (at.s - at.prev.s) * alpha, lat = at.prev.lat + (at.lat - at.prev.lat) * alpha, psi = at.prev.psi + (at.psi - at.prev.psi) * alpha;
    const ms = onSt ? game.s : s, L = road.length, t = Math.min(1, ms / L), RL = R.length, rt = Math.min(1, s / RL);
    game.roadLength = L;
    if (game.leg === 0) game.finishS = scrollState.arch * L + GATE.after - GATE.brake; // lib/race: past here, the climb's done

    // the world follows the car: the act and its progress, so fog, light, the minimap and which world shows all match
    let act: ActId, q: number;
    if (game.leg === 0) { if (t < scrollState.churamEnd) { act = "churam"; q = progressFor(driveT, t); } else { act = "kalpetta"; q = Math.min(0.8, progressFor(driveT2, t)); } }
    else if (t < FOREST_ROUTE.muthanga) { act = "forest"; q = progressFor(driveT7, t); } else { act = "border"; q = progressFor(driveT8, t); }
    scrollState.act = act; scrollState.progress = q; scrollState.hold = 0;
    if (game.leg === 0) {
      const places = scrollState.places.filter((pl) => pl.t <= t);
      game.bends = scrollState.bends.filter((b) => b <= t).length;
      game.place = t < scrollState.arch ? (game.bends ? `Hairpin ${game.bends}` : "Adivaram") : places.length ? places[places.length - 1].name : "Lakkidi";
      // past the gate: the next town on the plateau, and the road's end at Kalpetta
      const ahead = scrollState.places.find((pl) => pl.t > t + 0.002), roadEnd = END_T * L;
      [game.next, game.nextM] = t < scrollState.arch ? ["Lakkidi gate", (scrollState.arch - t) * L * 10]
        : net.party ? ["End of the drive", Math.max(0, scrollState.arch * L + GATE.after - ms) * 10]
        : ahead ? [ahead.name, (ahead.t - t) * L * 10] : ["Kalpetta", Math.max(0, roadEnd - ms) * 10];
      // the km readout: road distance from Adivaram (units of 10 m → km), out of the climb's length — and once over the
      // top (the road open beyond), out of the whole road to Kalpetta
      game.km = ms / 100; game.kmTotal = (!net.party && t >= scrollState.arch ? roadEnd : scrollState.arch * L + GATE.after) / 100;
    } else {
      const places = (forestRoad()?.places ?? []).filter((pl) => pl.t <= t);
      game.place = places.length ? places[places.length - 1].name : "Sulthan Bathery";
      [game.next, game.nextM] = ["Border gate", Math.max(0, FOREST_ROUTE.stop - t) * L * 10];
    }

    // pose: on the road at s, `lat` across it, turned `psi` from its direction, pitched with the slope
    const { p, tan, left, fwd, n, m, q: rot } = tmp, { root, body, wheels, steering, lamps, spot, brakeGlow, reverseGlow } = rig;
    R.curve.getPointAt(rt, p); R.curve.getTangentAt(rt, tan);
    left.set(tan.z, 0, -tan.x).normalize();
    p.addScaledVector(left, lat); p.y -= 0.588; // the asphalt (as Traffic's lanePoint)
    const rise = R.curve.getPointAt(Math.min(1, (s + 0.2) / RL)).y - R.curve.getPointAt(Math.max(0, (s - 0.2) / RL)).y;
    fwd.copy(tan).setY(0).normalize().multiplyScalar(Math.cos(psi)).addScaledVector(left, Math.sin(psi)).setY(rise / 0.4).normalize();
    const right = tmp.r.copy(up).cross(fwd).normalize(); n.copy(fwd).cross(right).normalize();
    rot.setFromRotationMatrix(m.makeBasis(right, n, fwd));
    root.position.copy(p).addScaledVector(n, 0.002); root.quaternion.copy(rot);
    // on the shoulder: down on the gravel, a few cm below the asphalt, leaning out as the outer wheels drop off it
    const track = CAR.halfW * 0.8, d = Math.abs(lat) - R.widen(rt) - (R.room?.(s, Math.sign(lat)) ?? 0), inner = shoulderDrop(d - track), outer = shoulderDrop(d + track);
    // (a bike runs on one line: it just drops onto the gravel, no tilting as if outer wheels had gone over the edge)
    if (car.bike) { const drop = shoulderDrop(d); if (drop > 0) root.position.y -= drop; }
    else if (outer > 0) { root.position.y -= (inner + outer) / 2; root.rotateZ(Math.sign(lat) * Math.atan((outer - inner) / (2 * track))); }
    // out past the shoulder, on open ground (lib/offroad): on the ground under its wheels, pitched and leaning with it
    if (!onSt && R.open && d + track > SECTION.shoulder - 0.04) {
      const k = MathUtils.smoothstep(d, SECTION.shoulder - 0.06, SECTION.shoulder + 0.12), reach = CAR.halfL * 0.7, o = root.position;
      const at = (f: number, r: number) => height(o.x + fwd.x * reach * f + right.x * track * r, o.z + fwd.z * reach * f + right.z * track * r);
      const hf = (at(1, 1) + at(1, -1)) / 2, hb = (at(-1, 1) + at(-1, -1)) / 2, hr = (at(1, 1) + at(-1, 1)) / 2, hl = (at(1, -1) + at(-1, -1)) / 2;
      o.y += ((hf + hb) / 2 + 0.002 - o.y) * k;
      const roadPitch = Math.atan2(rise, 0.4), groundPitch = Math.atan2(hf - hb, 2 * reach);
      root.rotateX(-(groundPitch - roadPitch) * k); root.rotateZ(Math.atan((hr - hl) / (2 * track)) * k);
    }

    // springs: the body dips under braking, squats when pulling away, leans out of bends
    if (!game.paused) {
      const sp = spring.current, k = 140, c = 16, d = Math.min(dt, 0.05);
      // (a bike leans into the bend instead, as far as the turn needs: atan(sideways / g), the units in 10 m; at most
      // BIKE_LEAN, a road rider's lean, and less at walking pace, where 43° read as the bike falling over)
      const wantP = Math.max(-0.035, Math.min(0.035, -game.accel * 0.03)) * (car.bike ? 0.4 : 1);
      const lean = BIKE_LEAN * Math.min(1, 0.35 + Math.abs(game.speed) * 0.5);
      const wantR = car.bike ? Math.max(-lean, Math.min(lean, -Math.atan((game.sideways * 10) / 9.8) - game.steer * 0.12 * Math.min(1, Math.abs(game.speed))))
        : Math.max(-0.045, Math.min(0.045, game.sideways * 0.05));
      sp.vp += (k * (wantP - sp.pitch) - c * sp.vp) * d; sp.pitch += sp.vp * d;
      sp.vr += (k * (wantR - sp.roll) - c * sp.vr) * d; sp.roll += sp.vr * d;
      body.rotation.set(sp.pitch, 0, sp.roll);
    }
    // the plate follows the name you start with
    const plate = rig.plate, name = game.started ? (game.driver ?? "").toUpperCase() : "";
    if (plate && plate.text !== name) { plate.text = name; plate.mesh.visible = !!name; if (plate.front) plate.front.visible = !!name; if (name) { drawPlate(plate.canvas, name); plate.tex.needsUpdate = true; } }
    // the wheels roll as far as the car goes, for their own size, at their true rate; past a spoke's width a frame
    // that would strobe (stand still or turn backwards to the eye), so the motion blur fades in over them with the spin
    // (lib/wheelBlur) — they used to be held to a slow clean spin, and looked lazy at speed
    const dW = game.wheel - spun.current; spun.current = game.wheel;
    if (process.env.NODE_ENV !== "production") (globalThis as { __playerWheels?: unknown }).__playerWheels = { wheels, instanced: !!rig.wheelSet, car: car.id, dW, wheel: game.wheel };
    let fastest = 0;
    for (const w of wheels) {
      const step = dW * (w.roll ?? 1);
      w.angle = ((w.angle ?? 0) + step) % (Math.PI * 2); fastest = Math.max(fastest, Math.abs(step));
      w.spinner.rotation.x = w.angle; w.pivot.rotation.y = w.front ? game.steer * 0.55 : 0;
    }
    { const o = blurFor(fastest / Math.max(1e-3, dt)); rig.blur.opacity = o; rig.blur.visible = o > 0.02; }
    rig.wheelSet?.update();
    if (steering) steering.pivot.quaternion.setFromAxisAngle(steering.axis, game.steer * 2.6);

    // lamps: brake lights whenever the brake is pressed (slowing or reversing), reversing lights going backwards; tail
    // and head lamps on in rain, mist, gloom and after dusk; the beam only then
    const dark = Math.min(1, weather.gloom + weather.mist * 0.6 + weather.rain * 0.5 + duskness());
    const braking = !game.paused && game.input.brake > 0, reversing = game.speed < -0.01;
    for (const l of lamps.tail) l.emissiveIntensity = braking ? 4 : 0.3 + dark * 1.2;
    brakeGlow.opacity += ((braking ? 0.95 : dark * 0.18) - brakeGlow.opacity) * Math.min(1, dt * 18);
    reverseGlow.opacity += ((reversing ? 0.9 : 0) - reverseGlow.opacity) * Math.min(1, dt * 12);
    for (const g of [brakeGlow, reverseGlow]) for (const sp of g.userData.sprites as Sprite[]) sp.visible = g.opacity > 0.004;
    for (const l of lamps.head) l.emissiveIntensity = 0.15 + dark * 2.5;
    // (always in the scene, at zero by day: switching a light on or off rebuilds every material's shader — a stall)
    spot.intensity = dark * 6;

    // the rear-view mirror (lib/mirror): while reversing, or about to (the brake held at a standstill reverses), seen
    // from just behind the boot, facing back down the road
    const backing = game.phase === "drive" && !game.paused && !game.lookBack && (reversing || (game.input.brake > 0 && game.speed < 0.03));
    mirror.amount += ((backing ? 1 : 0) - mirror.amount) * Math.min(1, dt * 10);
    if (mirror.amount > 0.01) {
      root.updateMatrixWorld();
      mirror.camera.position.set(0, 0.13, -LENGTH / 2 - 0.03).applyMatrix4(root.matrixWorld);
      mirror.camera.lookAt(tmp.a.set(0, 0.08, -LENGTH / 2 - 1.5).applyMatrix4(root.matrixWorld));
    }

    // the camera
    const C = cam.current, camera3 = camera as PerspectiveCamera, view = game.lookBack ? "back" : game.view, { want, look, dir } = tmp;
    if (view !== C.view) { C.from.copy(camera.position); C.fromQ.copy(camera.quaternion); C.blend = 0; C.view = view; }
    // back in from a walk: glide from the walking camera (OnFoot moves it after this) to the car's
    if (footWas.current && !game.foot.on) { C.from.copy(camera.position); C.fromQ.copy(camera.quaternion); C.blend = 0; }
    footWas.current = game.foot.on;
    // speed (game.speedFx, 0 below ~32 km/h … 1 at ~90): the view widens, the chase camera drops back, the road rumbles
    if (!game.paused) game.speedFx += (Math.min(1, Math.max(0, (Math.abs(game.speed) - SPEED_FX.from) / SPEED_FX.span)) + (game.boosting ? 0.45 : 0) - game.speedFx) * Math.min(1, dt * (game.boosting ? 5 : 3));
    const fx = view === "back" ? 0 : game.speedFx, fov = (view === "hood" ? 66 : 60) + fx * SPEED_FX.fov;
    if (Math.abs(camera3.fov - fov) > 0.01) { camera3.fov += (fov - camera3.fov) * Math.min(1, dt * 8); camera3.updateProjectionMatrix(); }
    // the chase camera looks a little toward where the road goes (its direction ~12 m ahead), not only where the car
    // points, so on a hairpin the way out comes into view as you turn instead of the bank
    const ahead = R.curve.getTangentAt(Math.min(1, (s + 1.2) / RL), tmp.a), carYaw = Math.atan2(fwd.x, fwd.z);
    const roadYaw = Math.atan2(ahead.x, ahead.z), toRoad = Math.atan2(Math.sin(roadYaw - carYaw), Math.cos(roadYaw - carYaw));
    const heading = carYaw + toRoad * 0.3 * Math.min(1, Math.abs(game.speed) / 0.3);
    if (!C.ready) { C.yaw = heading; C.y = root.position.y; C.ready = true; }
    if (!game.paused) {
      const dy = Math.atan2(Math.sin(heading - C.yaw), Math.cos(heading - C.yaw));
      // damped follow, capped softly (a hard cap kinked the turn: steady swing, then a sudden ease)
      const cap = YAW.maxRate * dt;
      C.yaw += cap * Math.tanh((dy * (1 - Math.exp(-dt / YAW.tau))) / cap);
      C.y += (root.position.y - C.y) * (1 - Math.exp(-dt / 0.15));
    }
    if (view === "hood") {
      root.updateMatrixWorld();
      const hv = car.bike ? VIEW.ride : VIEW.hood;
      want.copy(hv.at).applyMatrix4(root.matrixWorld); look.copy(hv.look).applyMatrix4(root.matrixWorld);
    } else {
      // a bike is half a car's size: the camera comes in closer and lower, so it fills the view the same
      // (and a bus or lorry twice a car's size: further back and higher)
      const big = car.heavy ? Math.max(1, LENGTH / 0.55) : 1;
      const v0 = VIEW[view], bk = car.bike ? 0.62 : big, v = { back: v0.back * bk, up: v0.up * (car.bike ? 0.7 : big), ahead: v0.ahead, aimUp: v0.aimUp * (car.bike ? 0.75 : big) };
      // (swiped round: the camera swings about the car, and eases back behind it once let go)
      if (!game.look.held && game.look.yaw !== 0) { game.look.yaw *= Math.exp(-dt / 0.45); if (Math.abs(game.look.yaw) < 0.002) game.look.yaw = 0; }
      const swing = game.foot.on ? 0 : game.look.yaw;
      dir.set(Math.sin(C.yaw + swing), 0, Math.cos(C.yaw + swing));
      if (view === "back") dir.negate();
      want.set(root.position.x, C.y, root.position.z).addScaledVector(dir, -v.back * (1 + fx * SPEED_FX.back)).addScaledVector(up, v.up * (1 - fx * 0.12));
      look.set(root.position.x, C.y, root.position.z).addScaledVector(dir, v.ahead).addScaledVector(up, v.aimUp);
      // keep the hillside out of the shot. On a hairpin the camera swings out over the cut face: it comes in closer to
      // the car (as racing games do) and rises over whatever ground is still between — at once, never through it (it
      // used to rise only halfway at first, and the view went inside the mountain); it eases back out and down slowly.
      // (sighted from just over the car's roof, not from its wheels: from the road itself, the road counted as ground in
      // the way and the camera always came right in over the roof)
      const ground = (wx: number, wy: number, wz: number) => {
        const top = C.y + 0.1 * (car.bike ? 0.7 : car.heavy ? Math.max(1, LENGTH / 0.55) : 1);
        let lift = 0;
        for (let i = 2; i <= 6; i++) {
          const f = i / 6, x = root.position.x + (wx - root.position.x) * f, z = root.position.z + (wz - root.position.z) * f;
          const need = height(x, z) + 0.05 - (top + (wy + lift - top) * f);
          if (need > 0) lift += need / f;
        }
        return lift;
      };
      const full = ground(want.x, want.y, want.z);
      const boom = full > 0.03 ? Math.max(0.55, 1 - (full - 0.03) * 1.4) : 1;
      if (!game.paused) C.boom += (boom - C.boom) * (1 - Math.exp(-dt / (boom < C.boom ? 0.06 : 0.6)));
      want.set(root.position.x + (want.x - root.position.x) * C.boom, C.y + (want.y - C.y) * C.boom, root.position.z + (want.z - root.position.z) * C.boom);
      const lift = ground(want.x, want.y, want.z);
      if (!game.paused) C.lift = lift > C.lift ? lift : C.lift + (lift - C.lift) * (1 - Math.exp(-dt / 0.5));
      want.y += Math.max(C.lift, lift);
    }
    // an impact shakes the view: smooth noise (a few sines, not random jitter), mostly up-down and side to side,
    // fading with lib/impact; ~6 cm and a fraction of a degree at full strength
    const k = impact.shake, st = impact.time * 26;
    if (k > 0.002) want.add(tmp.a.set(Math.sin(st * 1.3) + 0.5 * Math.sin(st * 2.9 + 0.7), 0.8 * (Math.sin(st * 1.7 + 1.1) + 0.5 * Math.sin(st * 3.3)), 0).multiplyScalar(k * 0.006));
    if (fx > 0.01 && !game.paused) { const rt = performance.now() / 1000; want.y += (Math.sin(rt * 37) + 0.6 * Math.sin(rt * 23 + 1.3)) * fx * 0.0012; }
    camera.position.copy(want); camera.lookAt(look);
    if (k > 0.002) camera.rotateZ(Math.sin(st * 1.1 + 0.3) * k * 0.012);
    if (C.blend < 1) {
      C.blend = Math.min(1, C.blend + dt / BLEND);
      const e = C.blend * C.blend * (3 - 2 * C.blend);
      tmp.qa.copy(camera.quaternion);
      camera.position.lerpVectors(C.from, want, e); camera.quaternion.slerpQuaternions(C.fromQ, tmp.qa, e);
    }
  }), -1);

  return <primitive object={rig.root} />;
}

"use client";
import { timed, frameTimed, perfStats } from "@/lib/perf";
import { quality } from "@/lib/quality";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4,
  MeshStandardMaterial, Quaternion, SphereGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SECTION, archT, bendTs, height, placesT, roadShapeAt } from "@/lib/terrain";
import { inTown, townPlan } from "./Town";
import { weather } from "@/lib/weather";
import { CAR, game } from "@/lib/game";
import { sideContact, trafficControl, type Obstacle, type Player } from "@/lib/traffic";
import { honking } from "@/lib/horn";
import { lastCrash } from "@/lib/impact";
import { DRIVERS, EXTRAS, personHeight, type PersonId } from "@/data/drivers";
import { loadCast, makeActor, settleHands, type Actor, type Move } from "@/lib/people";
import { whenReady } from "@/lib/loading";

/* People on foot along the road: mostly in and around the towns (Lakkidi, Vythiri, Chundale, Kalpetta…), a sparse few on
 * the churam (never at a hairpin). They walk slowly up and down a stretch of shoulder, between the asphalt and the
 * barrier posts (on the churam mostly on the uphill side, away from the drop), alone or in pairs; some stand, as at a
 * bus stop. Men in white or kasavu mundu or a coloured lungi and shirt, women in saree or churidar; about half carry a
 * black umbrella and open it in the rain.
 * Built in code: a handful of stylised parts per person (skirt, torso, head, hair, two arms, umbrella), each part one
 * InstancedMesh with per-instance colour, so ~6 draw calls for everyone. Each frame only the people within VIEW are
 * written (matrices and colours packed to the front, `count` set), with a walk: a little bob, arms swinging.
 * True scale: a person ~1.7 m (0.17 units). Units of 10 m. */
const COUNT = { full: 120, small: 60 };
const VIEW = { full: 25, small: 15 };              // drawn within this many units of the camera
const LANE: [number, number] = [SECTION.half + 0.07, SECTION.half + 0.13]; // walking line from the centre (posts stand at +0.18)
const WALK = { speed: [0.1, 0.14] as [number, number], range: [2, 7] as [number, number] }; // units/s (1–1.4 m/s); half the stretch walked
const TOWN_SHARE = 0.75, PAIR = 0.35, STAND = 0.15, STAND_PAIR = 0.45, UMBRELLA = 0.5;
/** Standing, nobody just stands: on the phone, chatting in twos (facing each other), looking at a shop, or waiting for
 * the bus (looking up the road for it now and then). Shares of the single ones. */
const ACTS: [Act, number][] = [["phone", 0.35], ["gaze", 0.3], ["wait", 0.35]];
type Act = "phone" | "chat" | "talk" | "gaze" | "wait";
const ACT_MOVE: Record<Act, Move> = { phone: "phone", chat: "chat", talk: "talk", gaze: "gaze", wait: "idle" };
/** Crossing the road, in the towns: at the end of their stretch some (`share`) cross to the other side, if it has a
 * shoulder to walk too. They wait at the kerb, looking both ways, until nothing's coming within `clear` units (plus
 * `per` units for each unit/s it's doing) — at most `wait` s, then they walk on instead — and cross a little brisker
 * than they walk (`pace`); a horn hurries them (`hurry`). The traffic stops for anyone out on the road (crossingBlocks).
 * At most `max` out at once. Only while driving (the traffic only gives way then). */
const CROSS = { share: 0.4, clear: 2, per: 3, wait: 8, pace: 1.3, hurry: 1.8, max: 6 };
const BODY = 0.03; // a person's half-width, units (for the car on the shoulder)
/** Up close, people are the cast as real 3D people (lib/people), walking: the nearest `max` within `near` units of the
 * camera, at most `per` of any one person at once; further off, the simple built figures. Phones load fewer of the cast. */
// (and a middle ring, `mid` units, of up to `midMax` in their light copies: so nearly everyone you can make out is real)
const CLOSE = { full: { near: 9, max: 10, per: 3, mid: 18, midMax: 22 }, small: { near: 6, max: 5, per: 2, mid: 11, midMax: 8 } };
const WOMEN_CAST: PersonId[] = ["racer", "trekker", ...EXTRAS.filter((e) => e.woman).map((e) => e.id)];
const MEN_CAST: PersonId[] = ["rider", "guard", "auto", "mechanic", "estate", ...EXTRAS.filter((e) => !e.woman).map((e) => e.id)];
// (dev: ?nocast leaves everyone as the built figures, to compare the frame rate)
const NO_CAST = process.env.NODE_ENV !== "production" && typeof location !== "undefined" && location.search.includes("nocast");
const SMALL_CAST = new Set<PersonId>(["rider", "auto", "estate", "trekker", "racer", "saree", "lungi", "churidar", "school", "student"]);

/* The people now walking (the mounted component's), and where one stands across the road: units left of the centre
 * line, as the car's `lat`. The car can run onto the shoulder they walk (lib/carPhysics OFF_ROAD): it stops for them,
 * and they turn round at it. */
let walking: { people: Person[]; length: number } | null = null;
const latOf = (p: Person, length: number) => p.side * (p.lane + roadShapeAt(Math.min(1, Math.max(0, p.s / length))).widen) * (p.cross !== undefined ? 1 - 2 * p.cross : 1);
/** The people out on the road crossing it, as things the traffic stops for (components/scene/Traffic, leg 0). */
const blocks: Obstacle[] = [];
export function crossingBlocks(): Obstacle[] {
  blocks.length = 0;
  if (walking) for (const p of walking.people) if (p.cross !== undefined)
    blocks.push({ distance: p.s, length: 0.06, lanes: [1, -1], speed: 0, keep: 0.25, lat: latOf(p, walking.length), halfW: 0.12 });
  return blocks;
}
/** Keep the car (on the main road, `length` long) out of the people on the shoulder: end on, it stops at them; alongside,
 * it's pushed out sideways. Hit faster than a walk, the person goes over onto the shoulder (away from the road), lies a
 * moment and gets up again (FALL). `p` changed in place; returns how hard someone was knocked over (0: nobody new). */
export function collidePeople(p: Player, length: number) {
  let knocked = 0;
  if (!walking || walking.length !== length) return knocked;
  for (const w of walking.people) {
    const g = w.s - p.s, reach = p.halfL + BODY;
    if (Math.abs(g) >= reach) continue;
    const dLat = p.lat - latOf(w, length), side = p.halfW + BODY;
    if (Math.abs(dLat) >= side || sideContact(p, dLat, side, reach - Math.abs(g)) >= 0) continue;
    if (Math.abs(p.speed) > FALL.speed && !((w.down ?? 0) > 0)) { w.down = FALL.down; w.fall ??= 0; knocked = Math.max(knocked, Math.min(1, Math.abs(p.speed))); }
    if (g > 0 && p.speed > 0) { p.s = w.s - reach - 0.005; p.speed = 0; }
    else if (g < 0 && p.speed < 0) { p.s = w.s + reach + 0.005; p.speed = 0; }
  }
  return knocked;
}
/** Knocked over by the car: above this speed (units/s, ~4 km/h), down this long (s), then up again over `up` s. */
const FALL = { speed: 0.12, down: 2.6, over: 0.35, up: 0.9, angle: 1.45 };

const SKIN = [0x8d5a3b, 0x7a4a2e, 0x9c6845, 0x6a3f27, 0xa87452].map((c) => new Color(c));
const HAIR = new Color(0x141110);
const MUNDU = [0xf1eee4, 0xf1eee4, 0xe8dcbc, 0x3a5a8a, 0x7a2e2e, 0x2f5a3a, 0x5a4a6a].map((c) => new Color(c));
const SHIRT = [0xf3f1ea, 0x9db8d6, 0xe5dcc5, 0x8a8f96, 0x7c3b3b, 0x5f7f9a, 0xc9b98f].map((c) => new Color(c));
const SAREE = [0xb03a5b, 0xc9772f, 0x2f6fa8, 0x6b8f3a, 0x8e3b8e, 0xd4b24a, 0xeadfc0, 0x2f8f8a, 0xa8323a].map((c) => new Color(c));
const UMBRELLA_COLOR = [0x151515, 0x151515, 0x151515, 0x1d2a4a, 0x4a1d24].map((c) => new Color(c));

type Person = {
  s: number; from: number; to: number; dir: 1 | -1; speed: number; side: 1 | -1; lane: number; scale: number;
  phase: number; skip: number; umbrella: boolean; skin: Color; lower: Color; upper: Color; brolly: Color; woman: boolean; stand: boolean; yaw: number;
  /** knocked over by the car: seconds left lying down, and how far over (0 standing … 1 down) */
  down?: number; fall?: number;
  /** startled by your horn: seconds left of the jump aside (they hop away from the road, arms up), and how far over */
  startle?: number; aside?: number;
  /** at the end of their stretch (or blocked): seconds left standing there; they turn round partway through */
  pause?: number;
  /** standing: what they're doing (ACTS) */
  act?: Act;
  /** crossing the road (CROSS): how far across (0 their side … 1 the other), whether they're about to (waiting at the
   * kerb, `waited` s so far), whether their stretch has a shoulder on the other side, and seconds left hurrying */
  cross?: number; crossNext?: boolean; waited?: number; canCross?: boolean; hurry?: number;
  /** who they are up close (data/drivers.ts: the cast walks the road too), and the 3D body they have while near */
  cast: PersonId; actor?: Actor | null; lo?: boolean;
};
/** One person in view this frame: where, turned how, doing what (the frame's first pass), to be drawn in the second. */
type Slot = { p: Person; x: number; y: number; z: number; far2: number; q: Quaternion; walking: boolean; step: number; hop: number; jumping: boolean; over: number; paused: boolean };
/** Turning round: standing at the end of the stretch this long (s, plus up to 1.5 more), turning when `at` s are left;
 * stopped by the car in the way, this long. */
const TURN = { end: 1.4, at: 0.8, blocked: 1.0 };
/** The horn: people up to `ahead` units in front of the car (and a little behind) within `side` of it hop aside. */
const GAWK = { time: 6000, near: 4 }; // ms they stand and look after a crash; how near (units along the road)
const STARTLE = { ahead: 3.2, behind: 0.4, side: 0.9, time: 0.7, hop: 0.012, step: 0.045 };

function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];

export default function Pedestrians({ curve, small }: { curve: CatmullRomCurve3; small: boolean }) {
  const built = useMemo(() => timed("pedestrians", () => {
    const L = curve.getLength(), r = rng(1979), up = new Vector3(0, 1, 0), plan = townPlan(curve);
    const gate = archT() * L, bends = bendTs().map((t) => t * L), towns = [gate + 3, ...placesT().map((p) => p.t * L)];
    const frame = (s: number) => {
      const t = Math.min(0.999, Math.max(0.001, s / L)), p = curve.getPointAt(t), tan = curve.getTangentAt(t).setY(0).normalize();
      return { t, p, tan, left: new Vector3().crossVectors(up, tan).normalize() };
    };
    // a spot on the shoulder: on the ground beside the road (not down the drop, not up the bank, not in a building)
    const foot = (s: number, side: 1 | -1, lane: number) => {
      const { t, p, left } = frame(s), d = lane + roadShapeAt(t).widen;
      const x = p.x + left.x * side * d, z = p.z + left.z * side * d;
      return { x, z, y: height(x, z), road: p.y - 0.6, left };
    };
    const ok = (s: number, side: 1 | -1, lane: number) => {
      if (s < 2 || s > L - 2) return false;
      const t = s / L;
      if (roadShapeAt(t).widen > 0.04) return false; // round a hairpin: no room, and no one stands there
      const f = foot(s, side, lane), beyond = foot(s, side, lane + 0.08);
      if (Math.abs(f.y - f.road) > 0.05 || Math.abs(beyond.y - f.y) > 0.06) return false;
      return !inTown(f.x, f.z, plan);
    };
    const people: Person[] = [], total = small ? COUNT.small : COUNT.full;
    for (let tries = 0; people.length < total && tries < total * 30; tries++) {
      // where: around a town (spread over a few hundred metres), or anywhere on the churam away from the bends
      let s: number;
      if (r() < TOWN_SHARE) s = pick(r, towns) + (r() + r() + r() - 1.5) * 16;
      else { s = 4 + r() * (gate - 8); if (bends.some((b) => Math.abs(b - s) < 3)) continue; }
      const onChuram = s < gate;
      let side: 1 | -1 = r() < 0.5 ? 1 : -1;
      if (onChuram) {
        // the uphill side, away from the barrier and the drop (mostly)
        const a = foot(s, 1, 1.0), b = foot(s, -1, 1.0), uphill = a.y - a.road > b.y - b.road ? 1 : -1;
        side = r() < 0.85 ? uphill : (-uphill as 1 | -1);
      }
      const lane = LANE[0] + r() * (LANE[1] - LANE[0]);
      if (!ok(s, side, lane)) continue;
      // the stretch they walk: as far as the shoulder stays good either way, up to the range
      const want = WALK.range[0] + r() * (WALK.range[1] - WALK.range[0]);
      let from = s, to = s;
      while (from > s - want && ok(from - 0.4, side, lane)) from -= 0.4;
      while (to < s + want && ok(to + 0.4, side, lane)) to += 0.4;
      const stand = r() < STAND || to - from < 1;
      const pair = r() < (stand ? STAND_PAIR : PAIR) && people.length + 1 < total;
      // (in a town, walking alone, with a shoulder across the road along all of their stretch: they may cross over)
      let canCross = !stand && !pair && !onChuram;
      for (let q = from; canCross && q <= to; q += 0.4) canCross = ok(q, -side as 1 | -1, lane);
      for (let k = 0; k < (pair ? 2 : 1); k++) {
        const woman = r() < 0.45, dir: 1 | -1 = r() < 0.5 ? 1 : -1;
        const sareeColor = pick(r, SAREE);
        people.push({
          s, from, to, dir, speed: WALK.speed[0] + r() * (WALK.speed[1] - WALK.speed[0]),
          side, lane: lane + (k ? 0.055 * (lane < (LANE[0] + LANE[1]) / 2 ? 1 : -1) : 0), scale: (woman ? 0.92 : 1) * (0.94 + r() * 0.12),
          phase: r() * 10, skip: 0, umbrella: r() < UMBRELLA, skin: pick(r, SKIN), woman, stand,
          lower: woman ? sareeColor : pick(r, MUNDU), upper: woman ? (r() < 0.6 ? sareeColor.clone().multiplyScalar(0.8) : pick(r, SAREE)) : pick(r, SHIRT),
          brolly: pick(r, UMBRELLA_COLOR), yaw: 0, cast: "rider", canCross,
        });
        const me = people[people.length - 1], who = (woman ? WOMEN_CAST : MEN_CAST).filter((id) => !small || SMALL_CAST.has(id));
        me.cast = pick(r, who);
      }
      // a pair walks together: same way, same pace, side by side
      if (pair) {
        const [a, b] = people.slice(-2); b.dir = a.dir; b.speed = a.speed; b.s = a.s;
        // (and two different people, not twins)
        if (b.cast === a.cast) { const others = (b.woman ? WOMEN_CAST : MEN_CAST).filter((id) => id !== a.cast && (!small || SMALL_CAST.has(id))); if (others.length) b.cast = others[Math.floor(r() * others.length)]; }
      }
      // standing people are doing something: two face each other and talk; one alone is on the phone, looking in at a
      // shop (their back to the road) or waiting for the bus (facing the road)
      if (stand) {
        const { left } = foot(s, side, lane), { tan } = frame(s), road = Math.atan2(-left.x * side, -left.z * side);
        if (pair) {
          const [a, b] = people.slice(-2);
          b.lane = a.lane; b.s = a.s + 0.07; a.speed = b.speed = 0;
          a.act = "chat"; b.act = "talk";
          // (turned a little toward the road, as people talking at the roadside stand)
          a.yaw = Math.atan2(tan.x - left.x * side * 0.35, tan.z - left.z * side * 0.35); b.yaw = Math.atan2(-tan.x - left.x * side * 0.35, -tan.z - left.z * side * 0.35);
        } else {
          const p = people[people.length - 1]; let u = r(); p.speed = 0;
          p.act = ACTS.find(([, w]) => (u -= w) < 0)?.[0] ?? "wait";
          p.yaw = p.act === "gaze" ? road + Math.PI + (r() - 0.5) * 0.6 : p.act === "phone" ? road + (r() - 0.5) * 2.4 : road;
        }
      }
    }

    if (process.env.NODE_ENV !== "production") (globalThis as { __peds?: unknown }).__peds = people;
    if (process.env.NODE_ENV !== "production") console.info("[pedestrians]", JSON.stringify({ placed: people.length, towns: people.filter((p) => p.s >= gate).length }));
    // parts, built at the person's feet (y up, facing +z), scaled per person
    // (the mundu or saree from the waist, down to the ankle (women) or mid-shin (men: legs and feet below, stepping))
    const skirt = new CylinderGeometry(0.022, 0.029, 0.085, 8).translate(0, 0.0425, 0);
    const torso = new CylinderGeometry(0.024, 0.021, 0.06, 8).translate(0, 0.115, 0);
    const head = mergeGeometries([
      new SphereGeometry(0.0115, 10, 8).translate(0, 0.157, 0),
      new CylinderGeometry(0.0055, 0.0065, 0.014, 6).translate(0, 0.145, 0), // neck
    ]) as BufferGeometry;
    const leg = mergeGeometries([ // pivot at the hip
      new CylinderGeometry(0.0078, 0.0058, 0.079, 6).translate(0, -0.0395, 0),
      new BoxGeometry(0.0115, 0.0065, 0.024).translate(0, -0.0818, 0.0055), // foot
    ]) as BufferGeometry;
    const hand = new SphereGeometry(0.0058, 6, 4).scale(0.8, 1.25, 0.9).translate(0, -0.063, 0); // at the arm's end
    const hair = new SphereGeometry(0.0123, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 0.159, -0.002);
    const arm = new CylinderGeometry(0.0065, 0.0055, 0.058, 6).translate(0, -0.029, 0); // pivot at the shoulder
    const brolly = mergeGeometries([
      new ConeGeometry(0.055, 0.022, 10, 1, true).translate(0, 0.011, 0),
      new CylinderGeometry(0.0018, 0.0018, 0.075, 4).translate(0, -0.03, 0),
    ]) as BufferGeometry;
    const mat = (rough = 0.85) => new MeshStandardMaterial({ color: 0xffffff, roughness: rough, metalness: 0 });
    const n = people.length, group = new Group(); group.name = "pedestrians";
    const make = (g: BufferGeometry, count: number, m: MeshStandardMaterial, shadow: boolean) => {
      const mesh = new InstancedMesh(g, m, count);
      mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = shadow && !small; mesh.receiveShadow = true;
      mesh.setColorAt(0, new Color()); group.add(mesh); return mesh;
    };
    const umbrellaMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: DoubleSide });
    const parts = {
      skirt: make(skirt, n, mat(), true), torso: make(torso, n, mat(), true), head: make(head, n, mat(0.7), false),
      hair: make(hair, n, mat(0.6), false), arms: make(arm, n * 2, mat(), false), brolly: make(brolly, n, umbrellaMat, true),
      legs: make(leg, n * 2, mat(), true), hands: make(hand, n * 2, mat(0.7), false),
    };
    return { group, people, parts, frame, length: L };
  }), [curve, small]);

  useEffect(() => {
    const mine = { people: built.people, length: built.length };
    walking = mine;
    (window as unknown as { __wayanadPeople?: unknown }).__wayanadPeople = mine; // for testing
    return () => { if (walking === mine) walking = null; };
  }, [built]);

  const tmp = useMemo(() => ({
    base: new Matrix4(), m: new Matrix4(), local: new Matrix4(), q: new Quaternion(), q2: new Quaternion(), pos: new Vector3(), sc: new Vector3(), up: new Vector3(0, 1, 0),
    shoulder: new Vector3(), open: 0,
    // (each one in view this frame, before they're drawn nearest first)
    slots: [] as Slot[], order: [] as Slot[],
  }), []);

  // the cast up close: loaded once the drive is under way, then bodies made one a frame as they're needed, kept and reused
  // (pools keyed by person and detail: "saree" up close, "saree:lo" further off)
  const cast = useRef({ ready: new Map<string, Awaited<ReturnType<typeof loadCast>>>(), free: new Map<string, Actor[]>(), out: new Map<string, number>(), group: new Group(), made: false });
  useEffect(() => {
    const C = cast.current; C.group.name = "pedestrians-3d"; built.group.add(C.group);
    let gone = false;
    const ids = [...DRIVERS.map((d) => d.id), ...EXTRAS.map((e) => e.id)].filter((id) => !small || SMALL_CAST.has(id));
    // once the road is ready (lib/loading whenReady), so Start isn't held up by them: the light copies first (they're
    // most of who you see), then the full ones. Until then the built stand-ins walk.
    void whenReady().then(() => {
      if (gone) return;
      for (const id of ids) loadCast(id, true).then((v) => { if (!gone) C.ready.set(`${id}:lo`, v); }, () => {});
      // (phones: the light copies only, up close too — a fraction of the download)
      if (!small) for (const id of ids) loadCast(id).then((v) => { if (!gone) C.ready.set(id, v); }, () => {});
    });
    return () => {
      gone = true; built.group.remove(C.group);
      for (const p of built.people) p.actor = null;
      for (const list of C.free.values()) for (const a of list) a.mixer.stopAllAction();
      C.free.clear(); C.out.clear(); C.group.clear();
    };
  }, [built, small]);

  useFrame(({ camera }, dt) => frameTimed("pedestrians", () => {
    const { people, parts, frame } = built, T = tmp, view = small ? VIEW.small : VIEW.full;
    // (fewer of them as the auto quality steps down: lib/quality `people`, to none on the lowest level)
    const base = NO_CAST ? { near: 0, max: 0, per: 0, mid: 0, midMax: 0 } : small ? CLOSE.small : CLOSE.full, share = quality.people;
    const C = cast.current, close = { ...base, max: Math.round(base.max * share), midMax: Math.round(base.midMax * share) };
    let bodies = 0, lights = 0, madeOne = false;
    const keyOf = (p: Person, lo: boolean) => `${p.cast}${lo ? ":lo" : ""}`;
    /** A 3D body for `p` now, full or light (theirs already, a spare one, or a new one — at most one made a frame), or null. */
    const bodyFor = (p: Person, lo: boolean) => {
      if (p.actor && p.lo === lo) { if (lo ? lights < close.midMax : bodies < close.max) return p.actor; letGo(p); return null; } // (over the limit now: the quality stepped down)
      if (p.actor) letGo(p);
      const k = keyOf(p, lo);
      if (lo ? lights >= close.midMax : bodies >= close.max || (C.out.get(k) ?? 0) >= close.per) return null;
      let a = C.free.get(k)?.pop() ?? null;
      if (!a) {
        const src = C.ready.get(k);
        if (!src || madeOne) return null;
        a = makeActor(p.cast, src[0], src[1], personHeight(p.cast) / 10); madeOne = true; C.group.add(a.root);
      }
      a.root.visible = true; a.root.userData.snap = true; a.play(p.speed > 0 ? "walk" : "idle", 0); a.mixer.setTime(p.phase % 4);
      // a pace their legs can keep: near the walk's own speed for this person (a man's stride in the shared walk is a
      // slower stroll than a woman's), so the steps match the ground going by
      if (p.speed > 0) { const own = a.pace("walk") * p.scale; p.speed = Math.min(own * 1.25, Math.max(own * 0.85, p.speed)); }
      C.out.set(k, (C.out.get(k) ?? 0) + 1); p.actor = a; p.lo = lo;
      return a;
    };
    const letGo = (p: Person) => {
      const a = p.actor; if (!a) return;
      const k = keyOf(p, !!p.lo);
      a.root.visible = false; p.actor = null;
      C.out.set(k, Math.max(0, (C.out.get(k) ?? 1) - 1));
      (C.free.get(k) ?? C.free.set(k, []).get(k)!).push(a);
    };
    dt = game.paused ? 0 : Math.min(dt, 0.1);
    // umbrellas open together as the rain sets in, and close after it
    T.open += ((weather.rain > 0.2 ? 1 : 0) - T.open) * Math.min(1, dt * 1.5);
    let i = 0, b = 0, nv = 0, crossers = 0;
    const L = built.length, driving = game.active && game.started && game.leg === 0 && game.phase === "drive";
    for (const p of people) if (p.cross !== undefined) crossers++;
    /** Nothing coming, either way, near enough to matter: they can step out (CROSS). */
    const clearToCross = (p: Person) => {
      if (crossers >= CROSS.max) return false;
      if (Math.abs(game.s - p.s) < CROSS.clear + Math.abs(game.speed) * CROSS.per || game.foot.on && Math.abs(game.foot.s - p.s) < 0.6) return false;
      if (trafficControl.curve === curve) for (const v of trafficControl.fleet) {
        const gap = (p.s - v.distance) * v.direction;
        if (gap > -0.6 && gap < CROSS.clear + Math.max(0, v.speed) * CROSS.per) return false;
      }
      return true;
    };
    for (const p of people) {
      // knocked over: down (falling like a weight), lying a moment, then getting up; no walking meanwhile
      if ((p.down ?? 0) > 0) { p.down = Math.max(0, p.down! - dt); p.fall = Math.min(1, (p.fall ?? 0) + dt / FALL.over); }
      else if ((p.fall ?? 0) > 0) p.fall = Math.max(0, p.fall! - dt / FALL.up);
      const over = p.fall ?? 0, crossing = p.cross !== undefined;
      // your horn close by: a startled hop away from the road (and they stay a step further over for a while); out on
      // the road crossing, they hurry across instead
      if (game.started && game.leg === 0 && !over && honking() && !(p.startle! > 0)) {
        const ds = p.s - game.s;
        if (ds > -STARTLE.behind && ds < STARTLE.ahead && Math.abs(latOf(p, L) - game.lat) < STARTLE.side) { if (crossing) p.hurry = 2; else { p.startle = STARTLE.time; p.aside = 0; } }
      }
      if (p.startle! > 0) { p.startle = Math.max(0, p.startle! - dt); p.aside = Math.min(1, (p.aside ?? 0) + dt / 0.35); }
      else if ((p.aside ?? 0) > 0) p.aside = Math.max(0, p.aside! - dt / 6);
      if ((p.hurry ?? 0) > 0) p.hurry = Math.max(0, p.hurry! - dt);
      const jumping = p.startle! > 0, hop = jumping ? Math.sin(Math.PI * (1 - p.startle! / STARTLE.time)) : 0;
      // a crash close by: they stop where they are and turn to look, for a few seconds (GAWK) — not out in the road
      const gawk = !over && !jumping && !crossing && game.leg === lastCrash.leg && performance.now() - lastCrash.at < GAWK.time && Math.abs(p.s - lastCrash.s) < GAWK.near;
      if (crossing && dt > 0 && !over) {
        // across the road, at a brisk walk: then on along the other side
        const w = p.lane + roadShapeAt(Math.min(1, p.s / L)).widen, pace = p.speed * CROSS.pace * ((p.hurry ?? 0) > 0 ? CROSS.hurry : 1);
        p.cross = Math.min(1, p.cross! + (pace * dt) / (2 * w)); p.phase += pace * dt * 62;
        if (p.cross >= 1) { p.cross = undefined; p.side = -p.side as 1 | -1; }
      }
      // walk the stretch, turning round at either end
      else if (gawk) p.phase += dt * 0.6;
      else if (p.speed > 0 && dt > 0 && !over && (p.pause ?? 0) > 0) {
        p.pause = Math.max(0, p.pause! - dt); p.phase += dt * 0.6;
        // at the kerb, to cross: when it's clear (else a little longer, looking; and in the end they don't bother)
        if (p.pause === 0 && p.crossNext) {
          p.waited = (p.waited ?? 0) + TURN.at;
          if (driving && clearToCross(p)) { p.crossNext = false; p.cross = 0; p.waited = 0; crossers++; }
          else if (p.waited < CROSS.wait && driving) p.pause = TURN.at;
          else { p.crossNext = false; p.waited = 0; }
        }
      } else if (p.speed > 0 && dt > 0 && !over) {
        p.s += p.dir * p.speed * dt; p.phase += p.speed * dt * 62;
        // the car pulled onto the shoulder in their way: they stop, turn round, and go back
        if (game.started && game.leg === 0 && Math.abs(p.s - game.s) < CAR.halfL + BODY && Math.abs(latOf(p, L) - game.lat) < CAR.halfW + BODY) {
          p.s -= p.dir * p.speed * dt; p.dir = p.dir === 1 ? -1 : 1; p.pause = TURN.blocked;
        }
        // the end of their stretch: a moment standing, then round and back (not spun round mid-stride) — or over the road
        const end = p.s > p.to ? 1 : p.s < p.from ? -1 : 0;
        if (end) {
          p.s = end > 0 ? p.to : p.from; p.dir = end > 0 ? -1 : 1; p.pause = TURN.end + (p.phase % 1) * 1.5;
          p.crossNext = !!p.canCross && driving && (p.phase * 7.31) % 1 < CROSS.share;
        }
      } else p.phase += dt * 0.6;
      // well out of view last time: look again only every dozen frames (they walk on meanwhile)
      if (p.skip > 0) { p.skip--; if (p.actor) letGo(p); continue; }
      const { t, p: c, tan, left } = frame(p.s);
      const w = p.lane + roadShapeAt(t).widen, d = crossing ? w * (1 - 2 * p.cross!) : w + STARTLE.step * (p.aside ?? 0);
      const x = c.x + left.x * p.side * d, z = c.z + left.z * p.side * d;
      const far2 = (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2;
      if (far2 > view * view) { if (p.actor) letGo(p); if (far2 > (view + 10) ** 2) p.skip = 12; continue; }
      const paused = (p.pause ?? 0) > 0 || gawk, walking = crossing || p.speed > 0 && !over && !jumping && !paused, step = Math.sin(p.phase);
      // startled: they turn to face the road (the noise) as they hop back; stopped at an end, they face the way they
      // came for a moment, then turn (standing) to go back; at the kerb to cross, they face the road and look each way;
      // crossing, they face across
      const facing = paused && p.pause! > TURN.at ? -p.dir : p.dir, across = Math.atan2(-left.x * p.side, -left.z * p.side);
      let yaw = gawk ? Math.atan2(-left.x * p.side + tan.x * Math.sign(lastCrash.s - p.s) * 0.6, -left.z * p.side + tan.z * Math.sign(lastCrash.s - p.s) * 0.6)
        : jumping || crossing ? across
        : p.crossNext && paused ? across + Math.sin(p.phase * 2.2) * 0.9
        : walking || (paused && p.speed > 0) ? Math.atan2(tan.x * facing, tan.z * facing) : p.yaw;
      // waiting for the bus: now and then a look up the road for it
      if (p.act === "wait" && !gawk && !jumping) yaw += Math.max(0, Math.sin(p.phase * 0.5 + p.s)) ** 3 * 0.8 * p.side;
      // on the asphalt (crossing): its surface, not the ground it's cut into
      const y = crossing && Math.abs(d) < SECTION.half + roadShapeAt(t).widen + 0.02 ? c.y - 0.588 : height(x, z);
      const S = (T.slots[nv] ??= { p, x: 0, y: 0, z: 0, far2: 0, q: new Quaternion(), walking: false, step: 0, hop: 0, jumping: false, over: 0, paused: false });
      S.p = p; S.x = x; S.y = y + (walking ? Math.abs(step) * 0.0025 : 0) + hop * STARTLE.hop; S.z = z; S.far2 = far2;
      S.q.setFromAxisAngle(T.up, yaw);
      // over onto the shoulder, away from the road: tipped about the road's line at their feet
      if (over) { const k = (p.down ?? 0) > 0 ? over * over : over * over * (3 - 2 * over); T.q2.setFromAxisAngle(tan, -p.side * FALL.angle * k); S.q.premultiply(T.q2); }
      S.walking = walking; S.step = step; S.hop = hop; S.jumping = jumping; S.over = over; S.paused = paused;
      nv++;
    }
    // the nearest first: they get the 3D bodies (there are only so many), the furthest the built figures
    const order = T.order; order.length = 0;
    for (let k = 0; k < nv; k++) order.push(T.slots[k]);
    order.sort((u, v) => u.far2 - v.far2);
    for (const S of order) {
      const { p, far2, walking, step, hop, jumping, over, paused } = S;
      T.base.compose(T.pos.set(S.x, S.y, S.z), S.q, T.sc.setScalar(p.scale));
      // up close: the cast member, walking (their step matched to their pace) or standing at what they're doing; the
      // built figure otherwise
      const near = far2 < close.near * close.near ? bodyFor(p, false) ?? bodyFor(p, true) : far2 < close.mid * close.mid ? bodyFor(p, true) : (p.actor && letGo(p), null);
      const doing = !walking && !over && !jumping && p.act && !(p.pause! > 0) ? p.act : null;
      if (near) {
        if (p.lo) lights++; else bodies++;
        // turning round at the end of their stretch (or to face your horn) takes a moment, not a frame
        near.root.position.copy(T.pos); near.root.scale.setScalar(p.scale);
        if (near.root.userData.snap || dt === 0) { near.root.quaternion.copy(S.q); near.root.userData.snap = false; }
        else near.root.quaternion.slerp(S.q, 1 - Math.exp(-dt / (over ? 0.05 : paused ? 0.3 : 0.22)));
        const pace = p.cross !== undefined ? p.speed * CROSS.pace * ((p.hurry ?? 0) > 0 ? CROSS.hurry : 1) : p.speed;
        const act = near.play(walking ? "walk" : doing ? ACT_MOVE[doing] : "idle");
        if (act) act.timeScale = walking ? pace / (near.pace("walk") * p.scale) : 1;
        near.mixer.update(dt); settleHands(near);
        continue;
      }
      for (const part of [parts.skirt, parts.torso, parts.head, parts.hair]) part.setMatrixAt(i, T.base);
      // (a man's mundu to mid-shin, his legs and feet below it; a saree to the ankle)
      if (!p.woman) parts.skirt.setMatrixAt(i, T.m.multiplyMatrices(T.base, T.local.makeScale(1, 0.62, 1).setPosition(0, 0.032, 0)));
      parts.skirt.setColorAt(i, p.lower); parts.torso.setColorAt(i, p.upper); parts.head.setColorAt(i, p.skin); parts.hair.setColorAt(i, HAIR);
      // arms swing opposite to each other while walking (and the legs opposite to the arms); holding an open umbrella,
      // the right one comes up to the chest; on the phone, up in front to read it; talking, a hand moves with the words
      const holding = p.umbrella && T.open > 0.05, talk = Math.max(0, Math.sin(p.phase * 5.3)) * Math.max(0, Math.sin(p.phase * 1.7 + 1));
      for (const s of [-1, 1]) {
        const swing = walking ? step * 0.45 * s : Math.sin(p.phase) * 0.04, j = i * 2 + (s + 1) / 2;
        let angle = jumping ? -2.2 * hop - 0.4 : holding && s === 1 ? -1.25 * T.open + swing * (1 - T.open) : swing; // arms up in a fright
        if (doing === "phone" && s === 1 && !holding) angle = -1.5; // (the phone held up in front, reading it)
        else if ((doing === "chat" || doing === "talk") && s === -1) angle = -0.35 - 0.55 * talk;
        else if (doing === "gaze") angle = 0.18;
        T.local.makeRotationX(angle).setPosition(T.shoulder.set(0.028 * s, 0.142, 0));
        if (doing === "phone" && s === 1 && !holding) T.local.premultiply(T.m.makeRotationY(-0.45)).setPosition(T.shoulder);
        T.m.multiplyMatrices(T.base, T.local);
        parts.arms.setMatrixAt(j, T.m); parts.hands.setMatrixAt(j, T.m);
        parts.arms.setColorAt(j, p.woman ? p.skin : p.upper); parts.hands.setColorAt(j, p.skin); // blouse sleeves are short
        T.local.makeRotationX(walking ? -step * 0.42 * s : jumping ? 0.25 * hop * s : 0).setPosition(T.shoulder.set(0.0105 * s, 0.085, 0));
        parts.legs.setMatrixAt(j, T.m.multiplyMatrices(T.base, T.local)); parts.legs.setColorAt(j, p.skin);
      }
      if (holding) {
        T.local.makeScale(T.open, T.open, T.open).setPosition(T.shoulder.set(0.012, 0.2, 0.018));
        parts.brolly.setMatrixAt(b, T.m.multiplyMatrices(T.base, T.local)); parts.brolly.setColorAt(b, p.brolly); b++;
      }
      i++;
    }
    for (const part of [parts.skirt, parts.torso, parts.head, parts.hair]) part.count = i;
    parts.arms.count = parts.hands.count = parts.legs.count = i * 2; parts.brolly.count = b;
    perfStats.people.near = bodies; perfStats.people.mid = lights;
    for (const part of Object.values(parts)) {
      if (!part.count) continue;
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
    }
  }));

  return <primitive object={built.group} />;
}

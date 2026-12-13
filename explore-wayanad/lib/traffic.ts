import { CatmullRomCurve3, Vector3, Quaternion, Matrix4 } from 'three';

/** World units are ten metres. Models face +Z; left is tangent × world-up. */
export const VEHICLES = [
  // real models (Sketchfab, CC BY; see public/models/traffic/ATTRIBUTION.md), sized to their own proportions. Both buses
  // keep the 9.4 m length the passing-zone footprint assumes (busFootprint).
  { name: 'ksrtc-real', height: .262, length: .94, width: .225, speed: .62 },
  { name: 'wagonr-real', height: .169, length: .36, width: .171, speed: .8 },
  { name: 'innova-real', height: .168, length: .458, width: .208, speed: .76 },
  // (the street bike without a rider in the file: Traffic seats one — the cast up close, a built rider further off)
  { name: 'pulsar-real', height: .129, length: .2, width: .093, speed: .72 },
  { name: 'lorry-real', height: .324, length: .78, width: .271, speed: .52 },
  { name: 'auto-real', height: .17, length: .265, width: .146, speed: .55 },
  { name: 'omni-real', height: .171, length: .34, width: .174, speed: .65 },
  { name: 'privatebus-real', height: .262, length: .94, width: .225, speed: .66 },
  { name: 'tourbus-real', height: .288, length: .94, width: .225, speed: .64 },
  // emergency services (lib/emergency): a Kerala Police patrol (the white Bolero, a light bar, KERALA POLICE on its
  // doors) and an ambulance (the Omni van in white with a red cross, as many Kerala ambulances are); a few of each,
  // handed out by createFleet
  { name: 'police', file: 'bolero-real', height: .177, length: .42, width: .195, speed: .7 },
  { name: 'ambulance', file: 'omni-real', height: .171, length: .34, width: .174, speed: .95 },
  // (added after the emergency services, so their kinds keep their numbers)
  { name: 'jimny-real', height: .172, length: .345, width: .163, speed: .78 },
] as const;
export const POLICE = 9, AMBULANCE = 10;
/** The model file a kind is drawn from (most are named after theirs). */
export const fileOf = (kind: number) => { const v = VEHICLES[kind] as { name: string; file?: string }; return v.file ?? v.name; };
/** How a vehicle is behaving toward the viewer: see interactWithViewer. `shift` (0–1) eases it toward its own road edge. */
export type Mode = 'cruise' | 'follow' | 'yield' | 'passed' | 'caution';
export type Vehicle = { id: number; kind: number; direction: 1 | -1; distance: number; speed: number; mode?: Mode; shift?: number; wait?: number;
  /** a two-wheeler knocked over by the player (collidePlayer): seconds left lying on the road, which way it went over
   * (+1: toward the road's left), and how far over it's drawn (0 upright … 1 down; eased by Traffic) */
  down?: number; fallSide?: 1 | -1; fall?: number;
  /** …and thrown by the hit: sliding along the road (units/s, + toward the road's end) and across it (units/s, + toward
   * the road's left), how far across it has gone (units, road-left), and how far it has turned (radians); see SKID */
  skid?: number; skidLat?: number; slide?: number; slideYaw?: number;
  /** a car, bus or lorry hit hard by the player: seconds left stopped (hazards blinking), seconds since the hit, how hard
   * (0–1) and which way its tail was knocked (Traffic draws the jolt: a wobble that settles, a hop) */
  jolt?: number; joltT?: number; joltKick?: number; joltSide?: 1 | -1; shove?: number;
  /** an ambulance is coming: seconds left pulled over to its edge and slowed (advanceTraffic) */
  aside?: number;
  /** a bus at a stop (lib/townLife busStops): seconds left standing at its edge, doors open */
  dwell?: number;
  /** going round something stopped in its lane (OVERTAKE): how far it has moved out across the centre line (units),
   * where the thing it's passing stands (`around`, along the road; undefined when it isn't passing), and how long it
   * has sat stopped behind it (`stuck`, s) */
  out?: number; around?: number; aroundLen?: number; stuck?: number };
/** Round something stopped in the lane — your car left in the road, a vehicle shaken by a crash: after a few seconds
 * stuck behind it (`wait`, more for buses and lorries), and only where it's safe — the road ahead turning less than
 * `maxBend` over `straight` units, no oncoming vehicle within `look` units (≈ 90 m), nobody else already out — a vehicle
 * pulls out across the centre line (`cross` units at `rate` units/s), goes by at a crawl-to-moderate pace and moves back
 * in `clear` units past it. Oncoming traffic brakes for anyone out in its lane; if something comes before it's alongside,
 * it gives up and pulls back in. */
export const OVERTAKE = { wait: 2.6, waitBig: 4.5, cross: 0.36, rate: 0.32, maxBend: 0.32, straight: 4, look: 9, clear: 0.45, pace: 0.55 };
/** Hit harder than this (closing speed, units/s ≈ 11 km/h) a car, bus or lorry jolts and stops this long. */
export const JOLT = { min: 0.3, stop: 3.2 };
/** Two-wheelers fall over when you hit them (the rest are solid and just stop you). */
export const isTwoWheeler = (kind: number) => /bike|scooter|pulsar|enfield/.test(VEHICLES[kind].name);
/** A knocked-over bike: down for this long (s), then the rider picks it up (Traffic eases the bike upright) and rides on. */
export const KNOCKED = { down: 6, min: 0.05 };
/** A bike you hit is thrown, not just tipped: it takes a share of the hit (`along`: a little more than your closing
 * speed, it's light; `across`: away from you, more the further off-centre you caught it) and slides on its side,
 * slowed by the asphalt (`grip`, units/s², ≈ 6 m/s²) — about 5–10 m from a 30–40 km/h hit; it turns as it goes (`spin`)
 * and keeps on the road (`edge`: the asphalt and shoulder's half-width at the plain road, as edgeRoom). */
export const SKID = { along: 1.15, across: 0.45, grip: 0.6, max: 1.4, spin: 1.6, edge: 0.37 };
/** Shared with the dev review panel (WeatherDebug): pause/rate, what's nearby, and the viewer's seat and give-way state.
 * stage*: dev-only hooks that put a vehicle just ahead of the seat to review a catch-up or an overtake. */
export const trafficControl = { paused: false, rate: 1, count: 0, seat: -1, overtaking: false, following: false, held: null as string | null, horn: false, stageAhead: 0, stageMode: 'cruise' as Mode, staged: -1, stagedInfo: '',
  fleet: [] as Vehicle[], curve: null as CatmullRomCurve3 | null }; // stageAhead: dev review only
const up = new Vector3(0, 1, 0);
export function lanePoint(curve: CatmullRomCurve3, distance: number, direction: number, widen: (t: number) => number, out = new Vector3(), edge = 0) {
  const t = Math.max(0, Math.min(1, distance / curve.getLength()));
  const tangent = curve.getTangentAt(t), left = new Vector3(tangent.z, 0, -tangent.x).normalize();
  curve.getPointAt(t, out).addScaledVector(left, direction * ((.4 + widen(t)) * .5 + edge));
  out.y -= .588; // exact Road.tsx ribbon bed + asphalt lift
  return out;
}
/** How far (units) a vehicle may ease toward its road edge: up to DRIVE.edge, less for wide ones so the outer wheels
 * stay on the asphalt and shoulder (Traffic hides any vehicle whose corners leave it). */
export function edgeRoom(kind: number) { return Math.max(0, Math.min(DRIVE.edge, .37 - .2 - VEHICLES[kind].width / 2)); }
export function vehiclePose(curve: CatmullRomCurve3, v: Vehicle, widen: (t: number) => number) {
  const spec = VEHICLES[v.kind], halfAxle = spec.length * .31, edge = (v.shift ?? 0) * edgeRoom(v.kind) + (v.slide ?? 0) * v.direction - (v.out ?? 0);
  const front = lanePoint(curve, v.distance + halfAxle * v.direction, v.direction, widen, undefined, edge);
  const rear = lanePoint(curve, v.distance - halfAxle * v.direction, v.direction, widen, undefined, edge);
  const forward = front.clone().sub(rear).normalize(), right = up.clone().cross(forward).normalize();
  const normal = forward.clone().cross(right).normalize();
  return { position: front.add(rear).multiplyScalar(.5).addScaledVector(normal, .003), rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, normal, forward)) };
}
/** The mix, in the order vehicles are handed out: cars and two-wheelers most, then buses (state, private, tourist),
 * lorries, autos and vans — about one bus in five. */
const MIX = [0, 1, 2, 3, 11, 4, 5, 7, 1, 6, 3, 2, 8, 11, 2, 3]; // (11: the Jimny)
/** Up to 340 vehicles, half each way, spread by `density` (relative, along the road: more by the towns, fewer on the
 * hairpins) — placed at equal steps of the density's running total, so busy stretches get more of them. */
export function createFleet(length: number, density: (d: number) => number = () => 1): Vehicle[] {
  const n = Math.max(4, Math.min(340, Math.floor(length / 8)));
  const steps = 2000, cum = new Float64Array(steps + 1);
  for (let i = 0; i < steps; i++) cum[i + 1] = cum[i] + Math.max(0.05, density(2 + ((length - 4) * (i + 0.5)) / steps));
  const at = (u: number) => { let lo = 0, hi = steps; const x = u * cum[steps]; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= x) lo = mid; else hi = mid; } return 2 + ((length - 4) * (lo + (x - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]))) / steps; };
  // one vehicle in 41 a police patrol, one in 83 an ambulance (about eight and four on the churam road), spread out
  const kind = (id: number) => id % 83 === 29 ? AMBULANCE : id % 41 === 7 ? POLICE : MIX[id % MIX.length];
  return Array.from({ length: n }, (_, id) => ({ id, kind: kind(id), direction: id % 2 ? -1 : 1, distance: at((id + 0.5) / n), speed: 0 }));
}
/** Snapshot-based car following: all movement uses the same previous frame, never update-order overtaking. */
/** Something on the road traffic must not drive into: the player's car in drive mode. `lanes`: the lanes it covers;
 * `speed`: its speed along the road (+ = up it), so traffic behind a car reversing toward it backs away. */
/** `keep`: the gap to stop short of it (units) instead of the usual following distance — a person standing in the
 * road is pulled up to a couple of metres short of, so they can step to the door. */
export type Obstacle = { distance: number; length: number; lanes: (1 | -1)[]; speed?: number; keep?: number;
  /** where it stands across the road (units left of the centre line) and its half-width: a vehicle whose own line
   * clears it (one gone out round it, or it's well over on the shoulder) isn't held up by it */
  lat?: number; halfW?: number };
/** Fastest a vehicle backs away from something reversing into it (units/s; the player's reverse is CAR.reverse 0.45). */
const BACK_AWAY = .6;
/** How hard traffic brakes, and how quickly it gets going in reverse (units/s²: 1 ≈ 1 g). Speeds change at these rates,
 * never at once (they used to drop to nothing in a frame); the gap is still kept by limiting each step to the room. */
const BRAKE = .65, REVERSE = .45, ACCEL = .12;
export function advanceTraffic(fleet: Vehicle[], curve: CatmullRomCurve3, dt: number, rain: number, zones: PassingZone[] = [], viewer?: number, obstacles: Obstacle[] = [], driven?: Set<number>, widen: (t: number) => number = () => 0) {
  const length = curve.getLength(), span = length - 4;
  dt = Math.min(.05, Math.max(0, dt));
  // the viewer rides up the road (direction 1) like a bus: it holds narrow bends against oncoming traffic too
  const stops = reservePassingZones(viewer === undefined ? fleet : [...fleet, { id: -1, kind: 0, direction: 1, distance: viewer, speed: 0 }], zones);
  // the two vehicles ahead of each in its own direction: one sort per direction (checking every pair was O(n²))
  const ahead = new Map<Vehicle, Vehicle[]>();
  for (const dir of [1, -1]) {
    const lane = fleet.filter(v => v.direction === dir).sort((a, b) => (a.distance - b.distance) * dir);
    lane.forEach((v, i) => ahead.set(v, [lane[(i + 1) % lane.length], lane[(i + 2) % lane.length]].filter(o => o !== v)));
  }
  const bends = bendTable(curve);
  // an ambulance coming, siren going: the vehicles a little ahead of it on its side of the road, and those coming the
  // other way alongside it, pull over to their edge and slow right down; it goes by between them
  for (const a of fleet) if (a.kind === AMBULANCE && !(a.jolt ?? 0)) for (const v of fleet) {
    if (v === a || v.kind === AMBULANCE) continue;
    const gap = (v.distance - a.distance) * a.direction;
    if (v.direction === a.direction ? gap > 0 && gap < 3.5 : Math.abs(gap) < 2.5) v.aside = 1.2;
  }
  // out round something: the oncoming traffic brakes for them (below), and only one goes at a time each way
  const outs = fleet.filter(v => (v.out ?? 0) > .06);
  const moves = fleet.map(v => {
    if (driven?.has(v.id)) return { speed: v.speed, move: 0 }; // (a police chaser: lib/chase drives it)
    overtake(v, fleet, outs, obstacles, ahead.get(v) ?? [], bends, stops, widen, length, dt);
    // a knocked-over bike lies where it fell; once it's back up (Traffic eases it upright) the rider sets off again
    // (over in ~0.4 s, picked up again in ~1.2 s)
    if (v.fall !== undefined) v.fall = (v.down ?? 0) > 0 ? Math.min(1, v.fall + dt / .4) : Math.max(0, v.fall - dt / 1.2);
    if (v.down !== undefined && v.down > 0) {
      v.down = Math.max(0, v.down - dt);
      // thrown by the hit: it slides on, slowing, turning a little, held on the road
      const along = v.skid ?? 0, across = v.skidLat ?? 0, slow = Math.max(0, 1 - SKID.grip * dt / Math.max(1e-3, Math.hypot(along, across)));
      if (along || across) {
        const t = Math.min(1, Math.max(0, v.distance / length)), base = (.4 + widen(t)) * .5, lane = v.direction * base;
        const room = SKID.edge + Math.max(0, widen(t)) * .5 - VEHICLES[v.kind].width / 2; // (the road's half-width, less the bike's)
        v.slide = Math.max(-room - lane, Math.min(room - lane, (v.slide ?? 0) + across * dt));
        v.slideYaw = (v.slideYaw ?? 0) + SKID.spin * Math.hypot(along, across) * (v.fallSide ?? 1) * dt;
        v.skid = along * slow; v.skidLat = Math.abs(lane + v.slide) >= room - 1e-4 ? 0 : across * slow;
        if (Math.hypot(v.skid, v.skidLat) < .02) v.skid = v.skidLat = 0;
        return { speed: along * v.direction, move: along * v.direction * dt };
      }
      return { speed: 0, move: 0 };
    }
    // picked up and ridden back into its lane, straightened
    if (v.slide) { const k = Math.exp(-dt / .9); v.slide = Math.abs(v.slide) < 1e-3 ? 0 : v.slide * k; v.slideYaw = (v.slideYaw ?? 0) * k; }
    if (v.joltT !== undefined) v.joltT += dt;
    if ((v.jolt ?? 0) > 0) {
      v.jolt = Math.max(0, v.jolt! - dt);
      // shoved by the hit: it rolls on a little, braking (its driver's foot down), then stands, hazards on
      if (v.shove) { const m = v.shove * dt; v.shove *= Math.exp(-dt * 3.5); if (Math.abs(v.shove) < .01) v.shove = 0; return { speed: 0, move: m * v.direction }; }
      return { speed: 0, move: 0 };
    } // shaken: stopped a moment
    if ((v.fall ?? 0) > 0) return { speed: 0, move: 0 };
    const spec = VEHICLES[v.kind], bend = bendAt(bends, v.distance);
    // pulled over for an ambulance: ease to the edge (where there's room), crawl; then ease back out
    const aside = (v.aside ?? 0) > 0;
    if (v.aside !== undefined) {
      v.aside -= dt;
      if (aside && edgeRoom(v.kind) > 0) v.shift = Math.min(1, (v.shift ?? 0) + dt * 1.4);
      if (v.aside <= 0) v.aside = undefined; // (back out: interactWith* eases its shift as usual)
    }
    // an ambulance goes by vehicles pulled over for it along the centre line (shift −4 × its edge room ≈ 2 m in), then
    // eases back into its lane
    if (v.kind === AMBULANCE) v.shift = (ahead.get(v) ?? []).some(o => (o.aside ?? 0) > 0 && ((o.distance - v.distance) * v.direction + span) % span < 1.6) ? Math.max(-4, (v.shift ?? 0) - dt * 4) : Math.min(0, (v.shift ?? 0) + dt * 2);
    // each vehicle its own pace (±10%), held back while it gives way or takes care (interactWithViewer)
    // a bus at its stop: in to its edge, stopped, then off again
    const dwell = (v.dwell ?? 0) > 0;
    if (v.dwell !== undefined) { v.dwell -= dt; if (dwell && edgeRoom(v.kind) > 0) v.shift = Math.min(1, (v.shift ?? 0) + dt * 1.2); if (v.dwell <= 0) v.dwell = undefined; }
    const cap = dwell ? 0 : aside ? .2 : v.mode === 'yield' ? DRIVE.yieldPace : v.mode === 'caution' ? DRIVE.cautionPace : v.around !== undefined ? OVERTAKE.pace : 1;
    let desired = Math.min(spec.speed * pace(v.id) * cap, .23 / Math.max(.3, bend)) * (1 - .22 * rain);
    const safe = .65 + Math.max(0, v.speed) * (2 + rain * 2);
    let room = stops.get(v.id) ?? Infinity;
    // something ahead coming back at it (you reversing, or the vehicle in front backing away from you): back off at
    // its pace, so you can reverse down the road as far as you like and the queue behind you reverses with you
    let back = 0;
    for (const other of ahead.get(v)!) {
      if (v.kind === AMBULANCE && (other.aside ?? 0) > 0 || (v.aside ?? 0) > 0 && other.kind === AMBULANCE) continue; // (it goes by them)
      const gap = ((other.distance - v.distance) * v.direction + span) % span;
      const clearance = gap - (spec.length + VEHICLES[other.kind].length) / 2;
      room = Math.min(room, clearance - safe);
      if (other.speed < 0 && clearance - safe < 0) back = Math.max(back, -other.speed);
    }
    // anyone coming the other way out in this lane, round something on their side: stop short of them
    for (const o of outs) if (o.direction !== v.direction && (o.out ?? 0) > .14) {
      const gap = (o.distance - v.distance) * v.direction;
      if (gap > 0 && gap < 12) room = Math.min(room, gap - (spec.length + VEHICLES[o.kind].length) / 2 - .5);
    }
    const myLat = vehicleLat(v, widen, length);
    for (const o of obstacles) if (o.lanes.includes(v.direction)) {
      const gap = (o.distance - v.distance) * v.direction;
      if (gap <= 0) continue;
      if (o.lat !== undefined && Math.abs(myLat - o.lat) > spec.width / 2 + (o.halfW ?? 0) + .015) continue; // (clear of it across the road)
      const r = gap - (spec.length + o.length) / 2 - (o.keep ?? safe), toward = -(o.speed ?? 0) * v.direction;
      room = Math.min(room, r);
      // only a car reversing into it (you, backing down the road onto the queue behind you) makes it back away; an
      // oncoming vehicle you drive at stops and waits — it used to reverse, and the queue behind it reversed with it
      if (toward > 0 && (o.speed ?? 0) < 0 && r < 0) back = Math.max(back, toward + .05);
    }
    if (back > 0 && room < 0) {
      // backing away: brake first if it was going forward, then pick up reverse speed gradually
      const speed = Math.max(-Math.min(BACK_AWAY, back), v.speed - (v.speed > 0 ? BRAKE : REVERSE) * dt);
      return { speed, move: Math.max(speed * dt, room) };
    }
    desired = Math.min(desired, Math.max(0, room * .5));
    // speed up gently, brake firmly but not at once; coming out of reverse, it slows to a stop first
    const speed = v.speed < 0 ? Math.min(0, v.speed + BRAKE * dt)
      : v.speed < desired ? Math.min(desired, v.speed + ACCEL * dt) : Math.max(desired, v.speed - BRAKE * dt);
    return { speed, move: speed < 0 ? speed * dt : Math.min(speed * dt, Math.max(0, room)) };
  });
  fleet.forEach((v,i) => { v.speed = moves[i].speed; v.distance = 2 + ((v.distance - 2 + v.direction * moves[i].move) % span + span) % span; });
}

const pace = (id: number) => { const x = Math.sin(id * 12.9898) * 43758.5453; return .9 + .2 * (x - Math.floor(x)); };

/** Going round something stopped in the lane (OVERTAKE): decides when to go, eases it out and back in. */
function overtake(v: Vehicle, fleet: Vehicle[], outs: Vehicle[], obstacles: Obstacle[], ahead: Vehicle[], bends: Float32Array, stops: Map<number, number>,
  widen: (t: number) => number, length: number, dt: number) {
  const spec = VEHICLES[v.kind], d = v.direction, half = spec.length / 2;
  if ((v.jolt ?? 0) > 0 || (v.down ?? 0) > 0 || v.kind === AMBULANCE) { v.stuck = 0; return; }
  // the nearest thing stopped in its lane just ahead: an obstacle (your car, you, your parked car) or a vehicle stopped
  // shaken by a crash
  let block: { at: number; len: number; gap: number } | null = null;
  for (const o of obstacles) {
    if (!o.lanes.includes(d) || o.lanes.includes(-d as 1 | -1) || Math.abs(o.speed ?? 0) > .03) continue; // (one across both lanes can't be passed)
    const gap = (o.distance - v.distance) * d - (half + o.length / 2);
    if (gap > -half && gap < 1.4 && (!block || gap < block.gap)) block = { at: o.distance, len: o.length, gap };
  }
  const front = ahead[0];
  if (front) {
    const gap = (front.distance - v.distance) * d - (half + VEHICLES[front.kind].length / 2);
    if (gap > -half && gap < 1.4 && (!block || gap < block.gap)) block = (front.jolt ?? 0) > 0.4 || ((front.down ?? 0) > 0) ? { at: front.distance, len: VEHICLES[front.kind].length, gap } : null;
  }
  if (v.around === undefined) {
    v.out = Math.max(0, (v.out ?? 0) - OVERTAKE.rate * dt); // (back in its lane)
    if (!block || v.speed > .05) { v.stuck = 0; return; }
    v.stuck = (v.stuck ?? 0) + dt;
    const big = /bus|lorry|ksrtc|truck/.test(spec.name);
    if (v.stuck < (big ? OVERTAKE.waitBig : OVERTAKE.wait) + (v.id % 5) * .4) return;
    if (!clearToPass(v, fleet, outs, bends, stops, length)) return;
    v.around = block.at; v.aroundLen = block.len; v.stuck = 0;
    return;
  }
  // out and going by: back in once clear of it; give up while still behind it if something's coming
  const past = (v.distance - v.around) * d, need = (v.aroundLen ?? .4) / 2 + half + OVERTAKE.clear;
  const coming = fleet.some(u => u.direction !== d && (u.distance - v.distance) * d > -.5 && (u.distance - v.distance) * d < 3.5);
  if (past > need || (coming && past < -(v.aroundLen ?? .4) / 2 - half * .5)) { v.around = undefined; v.aroundLen = undefined; return; }
  v.out = Math.min(OVERTAKE.cross + Math.max(0, widen(Math.min(1, v.distance / length))) * .5, (v.out ?? 0) + OVERTAKE.rate * dt);
}
/** Is the way round clear: fairly straight ahead, not a one-at-a-time bend, nobody coming, nobody else already out? */
function clearToPass(v: Vehicle, fleet: Vehicle[], outs: Vehicle[], bends: Float32Array, stops: Map<number, number>, length: number) {
  const d = v.direction;
  if (stops.has(v.id)) return false;
  for (let k = 0; k <= OVERTAKE.straight; k += .5) { const at = v.distance + d * k; if (at < 2 || at > length - 2 || bendAt(bends, at) > OVERTAKE.maxBend) return false; }
  if (outs.some(o => o !== v && Math.abs(o.distance - v.distance) < 6)) return false;
  return !fleet.some(u => u.direction !== d && (u.distance - v.distance) * d > -1 && (u.distance - v.distance) * d < OVERTAKE.look);
}

/** Driving up the road with the viewer (units of 10 m, seconds). */
export const DRIVE = {
  ahead: 1.5, behind: 1.1, spacing: .35,  // clear space kept in front of / behind the seat, and between vehicles moved on
  approach: 3,                            // a slower vehicle this close ahead (rear bumper) is being followed
  autoYield: 2.2,                         // after this long following on a safe stretch it gives way by itself (horn: at once)
  yieldPace: .55, cautionPace: .5,        // share of normal speed while giving way / while oncoming past an overtake
  edge: .05, ease: .45,                   // how far toward its edge a vehicle moves (0.5 m), and how gently (time constant)
  look: 4, maxBend: .22,                  // overtaking needs the road ahead this far to turn less than this (radians)
};
const tangentAt = (curve: CatmullRomCurve3, d: number) => curve.getTangentAt(Math.max(0, Math.min(1, d / curve.getLength())));
/** Somewhere a slower vehicle can let the viewer by: the road ahead fairly straight and open (no hairpin widening, no
 * one-at-a-time bend), and no oncoming vehicle right alongside. */
export function safeToPass(curve: CatmullRomCurve3, widen: (t: number) => number, zones: PassingZone[], fleet: Vehicle[], seat: number) {
  const L = curve.getLength(), t0 = tangentAt(curve, seat);
  for (let d = 1; d <= DRIVE.look; d++) {
    if (Math.acos(Math.max(-1, Math.min(1, t0.dot(tangentAt(curve, seat + d))))) > DRIVE.maxBend) return false;
    if (widen(Math.min(1, (seat + d) / L)) > .015) return false;
  }
  if (zones.some(z => seat + DRIVE.look > z.from && seat - 1 < z.to)) return false;
  return !fleet.some(v => v.direction === -1 && v.distance > seat - .5 && v.distance < seat + 1.2);
}

/**
 * The viewer's seat rides up the road (direction 1) at scroll pace, on the centre line. Uphill traffic:
 * - catching up with a slower vehicle, the viewer follows it (it's moved on ahead, keeping DRIVE.ahead clear);
 * - on a safe stretch, after DRIVE.autoYield s of following — or at once on the horn — it gives way: eases toward the
 *   left edge and slows, and the viewer passes on its right; once behind, it drifts back into its lane;
 * - on bends, hairpins and one-at-a-time sections nobody gives way: traffic stays in line;
 * - vehicles behind the seat stay DRIVE.behind back; the ones ahead are moved on in turn so nothing overlaps.
 * Oncoming traffic carries on in its lane, except while the viewer is overtaking: those just ahead slow and keep to
 * their edge (caution). `fits(v)` says whether a vehicle may stand at its edge here (Traffic checks the ground).
 */
export function interactWithViewer(fleet: Vehicle[], curve: CatmullRomCurve3, widen: (t: number) => number, zones: PassingZone[],
  seat: number, seatSpeed: number, dt: number, horn: boolean, fits: (v: Vehicle) => boolean = () => true) {
  const length = curve.getLength(), span = length - 4, wrap = (d: number) => 2 + ((d - 2) % span + span) % span;
  const signed = (v: Vehicle) => { const g = ((v.distance - seat) % span + span) % span; return g > span / 2 ? g - span : g; };
  const half = (v: Vehicle) => VEHICLES[v.kind].length / 2;
  const mine = fleet.filter(v => v.direction === 1);
  // vehicles being passed: back to normal once well behind, or once they've pulled away (the viewer stopped)
  for (const v of mine) if (v.mode === 'yield' || v.mode === 'passed') {
    const g = signed(v);
    if (g + half(v) < -DRIVE.behind || g - half(v) > DRIVE.approach + 1) v.mode = 'cruise';
    else if (v.mode === 'yield' && g + half(v) < 0) v.mode = 'passed';
  }
  const passing = (v: Vehicle) => v.mode === 'yield' || v.mode === 'passed';
  const ahead = mine.filter(v => signed(v) >= -half(v)).sort((a, b) => signed(a) - signed(b));
  // the nearest vehicle ahead that isn't already giving way: is the viewer stuck behind it?
  const lead = ahead.find(v => !passing(v));
  let held: string | null = null; // why the vehicle ahead isn't giving way (review)
  for (const v of mine) if (v !== lead) { v.wait = 0; if (v.mode === 'follow') v.mode = 'cruise'; }
  if (lead && signed(lead) - half(lead) < DRIVE.approach && signed(lead) > 0) {
    if (seatSpeed > .02) lead.wait = (lead.wait ?? 0) + dt; // only while the viewer presses on
    const asked = horn || (lead.wait ?? 0) > DRIVE.autoYield;
    held = !asked ? 'waiting' : !safeToPass(curve, widen, zones, fleet, seat) ? 'not safe here' : !fits(lead) ? 'no room at the edge' : null;
    if (!held) { lead.mode = 'yield'; lead.wait = 0; } else lead.mode = 'follow';
  }
  // keep the seat clear: vehicles ahead (in order) moved on as needed; anyone giving way stays put and is passed
  let edge = DRIVE.ahead;
  for (const v of ahead) {
    const g = signed(v);
    if (passing(v)) { edge = Math.max(edge, g + half(v) + DRIVE.spacing); continue; }
    if (g - half(v) < edge) v.distance = wrap(seat + edge + half(v));
    edge = signed(v) + half(v) + DRIVE.spacing;
  }
  edge = DRIVE.behind;
  for (const v of mine.filter(v => signed(v) < -half(v) && !passing(v)).sort((a, b) => signed(b) - signed(a))) {
    const g = -signed(v); if (g - half(v) >= edge) break;
    v.distance = wrap(seat - edge - half(v)); v.speed = 0; edge += 2 * half(v) + DRIVE.spacing;
  }
  // oncoming traffic takes care while the viewer is alongside a vehicle it's overtaking
  const overtaking = mine.some(v => passing(v) && Math.abs(signed(v)) < half(v) + 1.5);
  for (const v of fleet) if (v.direction === -1) {
    const g = signed(v);
    if (overtaking && g > -1 && g < 6) v.mode = 'caution'; else if (v.mode === 'caution') v.mode = 'cruise';
  }
  // ease toward the edge (or back into the lane) gently
  const k = 1 - Math.exp(-dt / DRIVE.ease);
  for (const v of fleet) if (v.kind !== AMBULANCE && !((v.aside ?? 0) > 0) && !((v.dwell ?? 0) > 0)) v.shift = (v.shift ?? 0) + ((passing(v) || v.mode === 'caution' ? 1 : 0) - (v.shift ?? 0)) * k; // (an ambulance, and those pulled over for one: advanceTraffic)
  return { overtaking, following: !!lead && lead.mode === 'follow', held };
}

/* ---- drive mode: the player's bus among the traffic ---- */
/** `steer`: the wheel, −1…1 (lets you creep round a vehicle you're touching: collidePlayer). `psi`: heading off the
 * road's direction (a side contact straightens it). */
export type Player = { s: number; lat: number; speed: number; halfL: number; halfW: number; steer?: number; psi?: number };
/** Side by side with something (overlapping more along the road than across it): pushed out sideways, heading into it
 * straightened as at the barrier, never moved round to its nose or tail. Returns the knock, or -1 when it's end on. */
export function sideContact(p: Player, dLat: number, side: number, endOn: number) {
  const across = side - Math.abs(dLat);
  if (across >= endOn) return -1;
  const out = Math.sign(dLat) || 1, into = -p.speed * Math.sin(p.psi ?? 0) * out; // closing speed across the road
  p.lat += out * (across + 0.005);
  if (into > 0 && p.psi !== undefined) p.psi *= 0.3;
  return Math.min(1, Math.max(0, into));
}
/** The lanes the player's bus covers: its own (left, 1) and/or the oncoming one (right, −1). */
export const playerLanes = (p: Player): (1 | -1)[] => [...(p.lat + p.halfW > 0.02 ? [1 as const] : []), ...(p.lat - p.halfW < -0.02 ? [-1 as const] : [])];
/** A vehicle's centre, units left of the road's centre line (oncoming traffic: negative). */
export const vehicleLat = (v: Vehicle, widen: (t: number) => number, length: number) =>
  v.direction * ((.4 + widen(Math.min(1, Math.max(0, v.distance / length)))) * .5 + (v.shift ?? 0) * edgeRoom(v.kind) - (v.out ?? 0)) + (v.slide ?? 0);

/**
 * Traffic and the player's bus (drive mode). Same states as with the viewer's seat, but the bus is real:
 * - a slower vehicle ahead in your lane: after a while behind it, or at once on the horn, it gives way where it's safe
 *   (eases left, slows) so you can pass; on bends and hairpins it doesn't;
 * - pull out into the oncoming lane and the oncoming vehicles ahead take care: slow and keep to their edge, and car
 *   following (advanceTraffic's obstacles) stops them short of you rather than through you;
 * - nobody is moved about: you brake, they brake.
 */
export function interactWithPlayer(fleet: Vehicle[], curve: CatmullRomCurve3, widen: (t: number) => number, zones: PassingZone[],
  p: Player, dt: number, horn: boolean, fits: (v: Vehicle) => boolean = () => true) {
  const length = curve.getLength(), lanes = playerLanes(p), half = (v: Vehicle) => VEHICLES[v.kind].length / 2;
  const mine = fleet.filter(v => v.direction === 1), passing = (v: Vehicle) => v.mode === 'yield' || v.mode === 'passed';
  for (const v of mine) if (passing(v)) {
    const g = v.distance - p.s;
    if (g + half(v) < -p.halfL - DRIVE.behind || g - half(v) > DRIVE.approach + 1) v.mode = 'cruise';
    else if (v.mode === 'yield' && g + half(v) < -p.halfL) v.mode = 'passed';
  }
  // the vehicle you're stuck behind: nearest ahead in your lane, close, and not faster than you
  const lead = lanes.includes(1) ? mine.filter(v => !passing(v) && v.distance - p.s > 0).sort((a, b) => a.distance - b.distance)[0] : undefined;
  let held: string | null = null;
  for (const v of mine) if (v !== lead) { v.wait = 0; if (v.mode === 'follow') v.mode = 'cruise'; }
  if (lead && lead.distance - half(lead) - (p.s + p.halfL) < DRIVE.approach) {
    if (p.speed > .05 || horn) lead.wait = (lead.wait ?? 0) + dt;
    const asked = horn || (lead.wait ?? 0) > DRIVE.autoYield;
    held = !asked ? 'waiting' : !safeToPass(curve, widen, zones, fleet, p.s) ? 'not safe here' : !fits(lead) ? 'no room at the edge' : null;
    if (!held) { lead.mode = 'yield'; lead.wait = 0; } else lead.mode = 'follow';
  }
  // oncoming: take care while you're out in their lane, or alongside someone you're overtaking
  const alongside = mine.some(v => passing(v) && Math.abs(v.distance - p.s) < half(v) + p.halfL + 1);
  const out = lanes.includes(-1);
  for (const v of fleet) if (v.direction === -1) {
    const g = v.distance - p.s;
    if ((out && g > -p.halfL && g < 8) || (alongside && g > -1 && g < 6)) v.mode = 'caution'; else if (v.mode === 'caution') v.mode = 'cruise';
  }
  const k = 1 - Math.exp(-dt / DRIVE.ease);
  for (const v of fleet) if (v.kind !== AMBULANCE && !((v.aside ?? 0) > 0) && !((v.dwell ?? 0) > 0)) v.shift = (v.shift ?? 0) + ((passing(v) || v.mode === 'caution' ? 1 : 0) - (v.shift ?? 0)) * k; // (an ambulance, and those pulled over for one: advanceTraffic)
  return { overtaking: out || alongside, following: !!lead && lead.mode === 'follow', held };
}

/** Keep the player's bus out of the vehicles: where footprints overlap (along the road and across it), the bus is put
 * back at the contact and slowed to the other vehicle's pace (head-on: stopped), or, alongside it, pushed out
 * sideways (sideContact). Returns the knock (0 = none). */
const CREEP = .25; // units/s
/* How sharply the road turns at each point (the angle between its direction 12 m back and 12 m ahead), worked out
 * once per road in 0.25-unit steps: every vehicle needs it every frame to slow for the bends, and two tangent
 * lookups each, 340 vehicles a frame, was a large share of the traffic's time on phones. */
const BEND_STEP = .25, bendTables = new WeakMap<CatmullRomCurve3, Float32Array>();
function bendTable(curve: CatmullRomCurve3) {
  let table = bendTables.get(curve);
  if (table) return table;
  const length = curve.getLength(), n = Math.ceil(length / BEND_STEP) + 1;
  table = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, (i * BEND_STEP) / length);
    const a = curve.getTangentAt(Math.max(0, t - 1.2 / length)), b = curve.getTangentAt(Math.min(1, t + 1.2 / length));
    table[i] = Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
  }
  bendTables.set(curve, table);
  return table;
}
/** How sharply the road turns at `d` (radians over ~24 m): for anything else that drives the road (lib/chase). */
export const bendAtDistance = (curve: CatmullRomCurve3, d: number) => bendAt(bendTable(curve), d);
const bendAt = (table: Float32Array, d: number) => table[Math.min(table.length - 1, Math.max(0, Math.round(d / BEND_STEP)))];
export function collidePlayer(fleet: Vehicle[], curve: CatmullRomCurve3, widen: (t: number) => number, p: Player) {
  const length = curve.getLength();
  let knock = 0;
  for (const v of fleet) {
    const spec = VEHICLES[v.kind], reach = spec.length / 2 + p.halfL, g = v.distance - p.s;
    if (Math.abs(g) >= reach) continue;
    const dLat = p.lat - vehicleLat(v, widen, length), side = spec.width / 2 + p.halfW;
    if (Math.abs(dLat) >= side) continue;
    const theirs = v.direction * v.speed; // their speed along the road, in your direction
    // a bike or scooter you hit goes over, away from you (rider and all), and lies there a few seconds
    const over = (k: number) => {
      if (!isTwoWheeler(v.kind) || k < KNOCKED.min || (v.down ?? 0) > 0) return;
      v.down = KNOCKED.down; v.fall ??= 0; v.speed = 0; v.mode = 'cruise';
      v.fallSide = -Math.sign(dLat) as 1 | -1 || 1;
      // thrown: along the road with you (a little faster than the hit, it's light), and off to the side away from you
      // (more the further off-centre you caught it); its lane offset so far is kept, as the slide it starts from
      v.slide = (v.slide ?? 0) + v.direction * (v.shift ?? 0) * edgeRoom(v.kind); v.shift = 0;
      const push = Math.min(SKID.max, theirs + (p.speed - theirs) * SKID.along);
      v.skid = Math.abs(push) > .03 ? push : 0;
      v.skidLat = v.fallSide * Math.min(SKID.max, k * SKID.across * (.35 + .65 * Math.min(1, Math.abs(dLat) / side)));
    };
    const scrape = sideContact(p, dLat, side, reach - Math.abs(g));
    if (scrape >= 0) { knock = Math.max(knock, scrape); over(Math.max(scrape, Math.abs(p.speed - theirs) * .5)); continue; }
    const k = Math.min(1, Math.abs(p.speed - theirs));
    knock = Math.max(knock, k); over(k);
    // a car, bus or lorry hit hard: knocked askew, it stops a moment with its hazards on (and a horn: Traffic)
    if (!isTwoWheeler(v.kind) && k > JOLT.min && !((v.jolt ?? 0) > 0)) {
      Object.assign(v, { jolt: JOLT.stop, joltT: 0, joltKick: k, joltSide: (dLat >= 0 ? -1 : 1) * (g > 0 ? 1 : -1), speed: 0, mode: 'cruise', shift: 0,
        // shoved on by the hit (a light car further than a bus), along the road the way you were going
        shove: Math.sign(p.speed - theirs) * Math.min(.9, k * .7 * Math.min(1.6, .2 / Math.max(.12, spec.width))) });
    }
    // nose to tail with it: you can't go through, but with the wheel turned you can creep on (up to ~9 km/h with full
    // lock) so the nose swings out and you pull round it; without steering you're held at its speed, as before
    if (g > 0) { p.s = v.distance - reach - .01; p.speed = Math.min(p.speed, Math.max(0, theirs) + CREEP * Math.min(1, Math.abs(p.steer ?? 0) * 1.5)); }
    else { p.s = v.distance + reach + .01; p.speed = Math.max(p.speed, theirs); }
  }
  return knock;
}

export type PassingZone = { from: number; to: number; owner: 1 | -1 | null };
/** SAT on the largest vehicle footprint; conservative for cars and bikes. */
export function busFootprint(curve: CatmullRomCurve3, distance: number, direction: 1 | -1, widen: (t:number)=>number) {
  const pose=vehiclePose(curve,{id:0,kind:0,direction,distance,speed:0},widen);
  return [[-.14,-.47],[.14,-.47],[.14,.47],[-.14,.47]].map(([x,z])=>new Vector3(x,0,z).applyQuaternion(pose.rotation).add(pose.position));
}
export function footprintsOverlap(a: Vector3[], b: Vector3[]) {
  if(Math.abs(a[0].y-b[0].y)>.35)return false;
  for(const poly of [a,b])for(let i=0;i<4;i++) {
    const p=poly[i],q=poly[(i+1)%4],ax=-(q.z-p.z),az=q.x-p.x;
    const aa=a.map(v=>v.x*ax+v.z*az),bb=b.map(v=>v.x*ax+v.z*az);
    if(Math.max(...aa)<=Math.min(...bb)||Math.max(...bb)<=Math.min(...aa))return false;
  }
  return true;
}
/** Reserve narrow spline bends before vehicles enter, avoiding nose-to-nose deadlocks. */
export function passingZones(curve: CatmullRomCurve3, widen: (t:number)=>number): PassingZone[] {
  const zones:PassingZone[]=[];
  for(let d=3;d<curve.getLength()-3;d+=.25) {
    const a=busFootprint(curve,d,1,widen);
    if(![-1,-.5,0,.5,1].some(off=>footprintsOverlap(a,busFootprint(curve,d+off,-1,widen))))continue;
    const last=zones[zones.length-1];
    if(last && d-3<=last.to)last.to=d+3;else zones.push({from:d-3,to:d+3,owner:null});
  }
  return zones;
}
export function reservePassingZones(fleet: Vehicle[], zones: PassingZone[]) {
  const stops=new Map<number,number>();
  for(const zone of zones) {
    const inside=fleet.filter(v=>v.distance>zone.from && v.distance<zone.to);
    if(!inside.some(v=>v.direction===zone.owner))zone.owner=inside[0]?.direction??null;
    if(zone.owner===null){
      const arriving=fleet.filter(v=>v.direction===1 ? v.distance<=zone.from && zone.from-v.distance<4 : v.distance>=zone.to && v.distance-zone.to<4)
        .sort((a,b)=>Math.min(Math.abs(a.distance-zone.from),Math.abs(a.distance-zone.to))-Math.min(Math.abs(b.distance-zone.from),Math.abs(b.distance-zone.to)));
      zone.owner=arriving[0]?.direction??null;
    }
    for(const v of fleet)if(zone.owner!==null && v.direction!==zone.owner){
      const distance=v.direction===1 ? zone.from-v.distance : v.distance-zone.to;
      if(distance>=0 && distance<4)stops.set(v.id,Math.min(stops.get(v.id)??Infinity,Math.max(0,distance-.6)));
    }
  }
  return stops;
}

/** The traffic's paint for the hatch and van (Traffic tints their body by id), as a CSS colour: the same car keeps its
 * colour when you take it (components/drive/OnFoot). */
export const TRAFFIC_PAINTS = [0xffffff, 0xffffff, 0xffffff, 0xd2d6d8, 0xd2d6d8, 0xc93a32, 0x3f66b0, 0x7a2430, 0x3f7a52, 0xd8c79a, 0xe7c34a];
export const paintOf = (v: Vehicle) => `#${TRAFFIC_PAINTS[(v.id * 7 + v.kind) % TRAFFIC_PAINTS.length].toString(16).padStart(6, "0")}`;
/** How far left of the centre line a vehicle drives (its lane, eased toward its edge by `shift`), as lanePoint has it. */
export const laneLat = (v: Vehicle, widen: number) => v.direction * ((0.4 + widen) * 0.5 + (v.shift ?? 0) * edgeRoom(v.kind) - (v.out ?? 0));


"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3, type CatmullRomCurve3, type Sprite } from "three";
import { CAR, game } from "@/lib/game";
import { trafficControl, VEHICLES, vehiclePose, type Vehicle } from "@/lib/traffic";
import { driverOfVehicle, driverOut, someDriver } from "@/lib/crew";
import { loadCast, makeActor, settleHands, type Actor } from "@/lib/people";
import { personHeight, type PersonId } from "@/data/drivers";
import { height, roadShapeAt } from "@/lib/terrain";
import { honk } from "@/lib/horn";
import { bubble } from "./OnFoot";

/* The other drivers, when you're in their way (lib/traffic):
 *  - you hit their car, bus or lorry hard: it stops with its hazards on (collidePlayer's jolt) and, a moment later, its
 *    driver gets out, comes round to your door — or to you, if you're out — and lets you have it; then back in and off;
 *  - you've stopped in the lane and the one behind has sat there a while (OVERTAKE `stuck`) without a way round: they
 *    sound the horn, then get out and come to ask what's wrong. Drive off and they wave you on and go back.
 * One at a time. Their vehicle waits for them (stopped, hazards on). Lines in Manglish, as on the rest of the road.
 * Units of 10 m. */
const LINES = {
  crash: [["Eda! Kannu kaanille? 😡", "Ayyo, ente vandi! 😩", "Ithu entha cheythe? 😠"], ["Insurance undo? 📝", "Police-ne vilikkatte? 📞", "Number note cheythu! 📝", "Repair cash tharanam! 💸"]],
  blocked: [["Entha chetta, enthu patti? 🤔", "Vandi breakdown aano? 🔧", "Enthina road-il nirthiye? 😤"], ["Onnu maattiyidu! 🙏", "Ellarum wait cheyyuva! 🚗🚗", "Help venel parayu! 🔧"]],
  moved: ["Ok, pokko! 👍", "Sheri, po! 👋"],
};
const WAIT = { crash: 0.9, blocked: 10 }; // s before they get out
const WALK = 0.14, NEAR = 0.11, SAY = 2.1;  // units/s; how close they come; s per line

type Visit = {
  v: Vehicle; reason: "crash" | "blocked"; actor: Actor | null; h: number;
  x: number; z: number; yaw: number; t: number; phase: "out" | "to" | "say" | "back"; line: number; lines: string[]; said: number;
  bubble: Sprite | null; door: Vector3; started: number;
};

export default function Reactions({ churam, forest }: { churam: CatmullRomCurve3; forest: CatmullRomCurve3 | null }) {
  const holder = useMemo(() => { const g = new Group(); g.name = "road-reactions"; return g; }, []);
  const visit = useRef<Visit | null>(null);
  const watch = useRef({ cool: 0, seen: new WeakSet<Vehicle>() });
  const T = useMemo(() => ({ a: new Vector3(), b: new Vector3() }), []);
  useEffect(() => () => { const V = visit.current; V?.actor?.mixer.stopAllAction(); if (V) driverOut.delete(V.v.id); holder.clear(); }, [holder]);

  const widenOf = (curve: CatmullRomCurve3) => (curve === churam ? (t: number) => roadShapeAt(t).widen : () => 0);
  // the ground under someone on or by the road: the asphalt where they're on it, else the land
  const ground = (curve: CatmullRomCurve3, x: number, z: number, s: number) => {
    const L = curve.getLength(), p = T.a, tan = T.b;
    for (let i = 0; i < 3; i++) {
      const t = Math.min(1, Math.max(0, s / L)); curve.getPointAt(t, p); curve.getTangentAt(t, tan).setY(0).normalize();
      s += (x - p.x) * tan.x + (z - p.z) * tan.z;
    }
    const t = Math.min(1, Math.max(0, s / L)); curve.getPointAt(t, p); curve.getTangentAt(t, tan).setY(0).normalize();
    const lat = (x - p.x) * tan.z + (z - p.z) * -tan.x;
    return Math.abs(lat) < 0.42 + widenOf(curve)(t) ? p.y - 0.588 : height(x, z);
  };
  const end = () => {
    const V = visit.current; if (!V) return;
    V.actor?.mixer.stopAllAction();
    if (V.bubble) { V.bubble.material.map?.dispose(); V.bubble.material.dispose(); }
    watch.current.seen.add(V.v); holder.clear(); visit.current = null; watch.current.cool = 6;
    driverOut.delete(V.v.id); // (back in their seat)
  };

  useFrame(({ scene }, dt0) => {
    const dt = game.paused ? 0 : Math.min(dt0, 0.1), curve = trafficControl.curve, W = watch.current;
    if (!game.started || game.phase !== "drive" || !curve || (curve !== churam && curve !== forest) || game.leg !== (curve === churam ? 0 : 1) || game.street >= 0) { if (visit.current) end(); return; }
    W.cool = Math.max(0, W.cool - dt);
    const fleet = trafficControl.fleet;

    // someone to come and see you?
    if (!visit.current && W.cool <= 0) {
      let pick: { v: Vehicle; reason: "crash" | "blocked" } | null = null;
      for (const v of fleet) {
        if (Math.abs(v.distance - game.s) > 3) continue;
        const name = VEHICLES[v.kind].name;
        if (/bike|scooter|pulsar|enfield/.test(name) || name === "police" || name === "ambulance") continue;
        // hit hard just now (and not already been to see you about it)
        if ((v.jolt ?? 0) > 0 && (v.joltKick ?? 0) > 0.35 && (v.joltT ?? 9) > WAIT.crash && (v.joltT ?? 9) < WAIT.crash + 1 && !W.seen.has(v)) { pick = { v, reason: "crash" }; break; }
        // stuck behind you, stopped in the road, long enough (and it hasn't found a way round)
        if (Math.abs(game.speed) < 0.02 && (v.stuck ?? 0) > WAIT.blocked + (v.id % 4) * 2 && v.around === undefined && !W.seen.has(v)) pick = { v, reason: "blocked" };
      }
      if (pick) start(pick.v, pick.reason, curve);
    }
    const V = visit.current;
    if (process.env.NODE_ENV !== "production") (globalThis as { __wayanadReact?: unknown }).__wayanadReact = V ? { reason: V.reason, phase: V.phase, line: V.lines[V.line] ?? null, actor: !!V.actor, id: V.v.id, seatEmpty: driverOut.has(V.v.id) } : null;
    if (!V) return;
    V.t += dt;
    // their vehicle waits for them, hazards on; nobody goes round it meanwhile
    V.v.jolt = Math.max(V.v.jolt ?? 0, 0.5); V.v.speed = 0; V.v.stuck = 0;
    const A = V.actor;
    if (!A) { if (V.t > 4) end(); return; }
    // where they're going: your door, or you on foot
    const you = scene.getObjectByName("player-car");
    let tx: number, tz: number;
    if (game.foot.on) { tx = game.foot.x; tz = game.foot.z; }
    else if (you) { you.updateMatrixWorld(); const d = T.a.set(-(CAR.halfW + 0.07), 0, 0.03).applyMatrix4(you.matrixWorld); tx = d.x; tz = d.z; }
    else { end(); return; }
    const dx = tx - V.x, dz = tz - V.z, dist = Math.hypot(dx, dz);
    // you drove off: they wave you on and go back; gone too far, or too long, they're just back in
    const moved = Math.abs(game.speed) > 0.12;
    if (V.phase !== "back" && moved) {
      V.phase = "back";
      if (V.reason === "blocked" && dist < 1.2) { V.lines = [LINES.moved[V.v.id % 2]]; V.line = 0; V.said = -1; V.t = 0; }
      else V.lines = [];
    }
    if (dist > 4 || V.t > 30 && V.phase !== "back") V.phase = "back";
    const turnTo = (want: number, k: number) => { V.yaw += Math.atan2(Math.sin(want - V.yaw), Math.cos(want - V.yaw)) * Math.min(1, dt * k); };
    const walk = (toX: number, toZ: number) => {
      const ddx = toX - V.x, ddz = toZ - V.z, d = Math.hypot(ddx, ddz);
      turnTo(Math.atan2(ddx, ddz), 8);
      const k = Math.min(1, (WALK * dt) / Math.max(1e-4, d)); V.x += ddx * k; V.z += ddz * k;
      const act = A.play("walk", 0.2); if (act) act.timeScale = WALK / A.pace("walk");
      return d;
    };
    if (V.phase === "out") { A.play("idle", 0.2); turnTo(Math.atan2(dx, dz), 5); if (V.t > 0.6) V.phase = "to"; }
    else if (V.phase === "to") { if (dist > NEAR) walk(tx, tz); else { V.phase = "say"; V.t = 0; V.line = 0; V.said = -1; } }
    else if (V.phase === "say") {
      turnTo(Math.atan2(dx, dz), 6);
      A.play(V.reason === "crash" ? "talk" : V.line ? "talk" : "chat", 0.25);
      if (dist > NEAR * 2.5) V.phase = "to"; // (you stepped away: after you)
      V.line = Math.floor(V.t / SAY);
      if (V.line >= V.lines.length) { V.phase = "back"; V.lines = []; }
    } else {
      // back to their door, in, and off
      const d = walk(V.door.x, V.door.z);
      if (d < 0.02) { V.v.jolt = 0.2; end(); return; }
    }
    // their line over their head
    const line = V.phase === "say" ? V.line : V.phase === "back" && V.lines.length && V.t < SAY ? 0 : -1;
    if (line !== V.said) {
      V.said = line;
      if (V.bubble) { V.bubble.material.map?.dispose(); V.bubble.material.dispose(); V.bubble.removeFromParent(); V.bubble = null; }
      if (line >= 0 && V.lines[line]) { V.bubble = bubble(V.lines[line]); holder.add(V.bubble); }
    }
    const y = ground(curve, V.x, V.z, V.v.distance);
    A.root.position.set(V.x, y, V.z); A.root.rotation.set(0, V.yaw, 0);
    A.mixer.update(dt); settleHands(A);
    V.bubble?.position.set(V.x, y + V.h + 0.015, V.z);
  });

  function start(v: Vehicle, reason: "crash" | "blocked", curve: CatmullRomCurve3) {
    const spec = VEHICLES[v.kind], pose = vehiclePose(curve, v, widenOf(curve));
    // out by their door: the right (Indian vehicles), just ahead of the middle
    const door = new Vector3(-(spec.width / 2 + 0.05), 0, spec.length * (/bus|ksrtc|lorry/.test(spec.name) ? 0.38 : 0.12)).applyQuaternion(pose.rotation).add(pose.position);
    const fwd = new Vector3(0, 0, 1).applyQuaternion(pose.rotation);
    const pick = (a: string[], k: number) => a[(v.id + k) % a.length];
    const [first, second] = LINES[reason];
    const id: PersonId = driverOfVehicle(v.id) ?? someDriver(v.id);
    const V: Visit = { v, reason, actor: null, h: personHeight(id) / 10, x: door.x, z: door.z, yaw: Math.atan2(fwd.x, fwd.z), t: 0, phase: "out", line: 0,
      lines: [pick(first, 0), pick(second, 1)], said: -1, bubble: null, door, started: performance.now() };
    visit.current = V;
    if (reason === "blocked") honk({ audible: true, preview: true, kind: /bus|ksrtc/.test(spec.name) ? "bus" : /lorry/.test(spec.name) ? "lorry" : "car" });
    void loadCast(id, true).then(([src, clips]) => {
      if (visit.current !== V) return;
      const a = makeActor(id, src, clips, personHeight(id) / 10); a.play("idle", 0);
      V.actor = a; holder.add(a.root);
      driverOut.add(v.id); // (their seat empty while they're out)
    }, () => { if (visit.current === V) end(); });
  }

  return <primitive object={holder} />;
}

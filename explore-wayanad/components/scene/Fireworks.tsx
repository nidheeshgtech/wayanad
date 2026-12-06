"use client";
/**
 * Fireworks over Wayanad, for everyone playing at once: when someone supports the game (Buy Me a Coffee's webhook on the
 * room server, lib/live), when we set some off, and at New Year's midnight in India (lib/festival). A show is eight
 * bursts over ~12 s, high in the sky ahead of wherever your camera looks, above the hills. One set of points, one draw;
 * nothing runs between shows. Fireworks that went up while the game was closed aren't replayed.
 */
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Points, PointsMaterial, Vector3 } from "three";
import { fireworksBetween } from "@/lib/live";
import { newYearAt } from "@/lib/festival";
import { announce } from "@/lib/score";
import { height } from "@/lib/terrain";

const PER = 90, BURSTS = 5, N = PER * BURSTS, SHOW = 8, LIFE = 2.6, DIST = 180;
const COLOURS = [0xf2c14e, 0xe0533d, 0xf4f1e6, 0x6fc27a, 0x6fa8dc, 0xd98ce0];
/** Shows asked for from the game itself (Christmas Night: components/scene/ChristmasBathery), for this player only. */
let asked = 0;
export function launchFireworks() { asked++; }

export default function Fireworks() {
  const built = useMemo(() => {
    const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16); grad.addColorStop(0, "#fff"); grad.addColorStop(0.3, "rgba(255,255,255,.75)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute("color", new BufferAttribute(new Float32Array(N * 3), 3));
    const points = new Points(geo, new PointsMaterial({ size: 4, sizeAttenuation: true, vertexColors: true, map: new CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, fog: false }));
    points.frustumCulled = false; points.visible = false; points.name = "fireworks"; points.renderOrder = 10; // (drawn over the forest: the canopy hid nearly every burst)
    // each burst: where it went off, when, its colour, and each spark's direction
    const bursts = Array.from({ length: BURSTS }, () => ({ at: -1, o: new Vector3(), c: new Color(), dirs: Array.from({ length: PER }, () => new Vector3()) }));
    const B = { points, bursts, queue: [] as number[], checked: Date.now(), newYear: 0, fwd: new Vector3() };
    return B;
  }, []);

  useFrame(({ camera, clock }) => {
    const B = built, now = Date.now(), t = clock.elapsedTime;
    if (process.env.NODE_ENV !== "production") (globalThis as { __wayanadFireworks?: unknown }).__wayanadFireworks = B; // (for testing)
    // new shows: a supporter's / ours (from the server's list), New Year's midnight
    if (now - B.checked > 1000) {
      for (const f of fireworksBetween(B.checked, now)) {
        startShow(B, t);
        announce(f.support ? "🎆 Someone just bought Drive Wayanad a chaya. Fireworks for everyone!" : "🎆 Fireworks over Wayanad!", "big");
      }
      const ny = newYearAt(now);
      if (ny && ny <= now && ny > B.checked && B.newYear !== ny) { B.newYear = ny; startShow(B, t); startShow(B, t + 6); announce("🎆 Happy New Year from Wayanad!", "big"); }
      B.checked = now;
    }
    while (asked > 0) { asked--; startShow(B, t); }
    // bursts due: placed ahead of the camera now, high over the hills
    while (B.queue.length && B.queue[0] <= t) {
      B.queue.shift();
      const b = B.bursts.reduce((a, x) => (x.at < a.at ? x : a));
      camera.getWorldDirection(B.fwd); B.fwd.y = 0; B.fwd.normalize();
      const yaw = (Math.random() - 0.5) * 0.8, cs = Math.cos(yaw), sn = Math.sin(yaw);
      // 9–15° up, clear of the ground under it (on the churam a ridge often stands in the way): nearer if that's too
      // steep to see from behind the car
      const up = 0.16 + Math.random() * 0.12;
      for (const dist of [DIST, 140, 100, 70]) {
        b.o.set(B.fwd.x * cs - B.fwd.z * sn, 0, B.fwd.x * sn + B.fwd.z * cs).multiplyScalar(dist * (0.9 + Math.random() * 0.2)).add(camera.position);
        const ground = height(b.o.x, b.o.z) + 22;
        b.o.y = Math.max(camera.position.y + dist * up, ground);
        if ((b.o.y - camera.position.y) / dist < 0.42) break;
      }
      b.c.set(COLOURS[Math.floor(Math.random() * COLOURS.length)]); b.at = t;
      for (const d of b.dirs) d.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(14 + Math.random() * 6);
    }
    const active = B.bursts.some((b) => b.at >= 0 && t - b.at < LIFE);
    B.points.visible = active;
    if (!active) return;
    const pos = B.points.geometry.attributes.position as BufferAttribute, col = B.points.geometry.attributes.color as BufferAttribute;
    let k = 0;
    for (const b of B.bursts) {
      const age = t - b.at, on = b.at >= 0 && age < LIFE, spread = 1 - Math.exp(-age * 2.2), fade = on ? Math.max(0, 1 - age / LIFE) ** 1.4 : 0;
      for (const d of b.dirs) {
        pos.setXYZ(k, b.o.x + d.x * spread, b.o.y + d.y * spread - 2.4 * age * age, b.o.z + d.z * spread);
        const tw = 0.7 + 0.3 * Math.sin(age * 30 + k);
        col.setXYZ(k, b.c.r * fade * tw * 1.6, b.c.g * fade * tw * 1.6, b.c.b * fade * tw * 1.6); k++;
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  });
  return <primitive object={built.points} />;
}

/** Eight bursts over ~12 s, from `t` (the scene clock, s). */
function startShow(B: { queue: number[] }, t: number) {
  for (let i = 0; i < SHOW; i++) B.queue.push(t + 0.4 + i * 1.5 + Math.random() * 0.6);
  B.queue.sort((a, b) => a - b);
}

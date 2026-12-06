import { Vector3, type CatmullRomCurve3 } from "three";
import { CAR } from "@/lib/game";
import { height, churamEndT, SECTION } from "@/lib/terrain";
import { teaAt } from "@/lib/estates";
import { solidAt } from "@/lib/solids";

/**
 * Off the road (lib/carPhysics RoadInfo `open` / `blocked`; components/drive/OnFoot): beside the forest road (NH766
 * through Bathery and Muthanga) and on the plateau past the churam (Lakkidi to Kalpetta), the ground is open — grass,
 * clearings, the forest floor — and you can drive or walk out onto it, as far as `OPEN.far` from the road's edge.
 * Not on the churam itself (its barrier posts, the drop, the cut face). What stops you: the trunks, boulders and
 * buildings (lib/solids), a tea estate's bushes, and ground too steep (`OPEN.slope`) or too far above or below the
 * road (`OPEN.step`: an embankment or a cutting). Units of 10 m.
 */
export const OPEN = { far: 2.2, slope: 0.55, step: 0.28 };

const p = new Vector3(), tan = new Vector3();
/** Where (s, lat) is on `curve`, in the world: x, z, and the road's surface height there. */
export function worldAt(curve: CatmullRomCurve3, s: number, lat: number) {
  const t = Math.min(1, Math.max(0, s / curve.getLength()));
  curve.getPointAt(t, p); curve.getTangentAt(t, tan).setY(0).normalize();
  return { x: p.x + tan.z * lat, z: p.z - tan.x * lat, road: p.y - 0.588, tx: tan.x, tz: tan.z };
}

/** Is the ground at (x, z) somewhere you can be, next to a road whose surface is at `road`? `r`: your half-width. */
export function groundOpen(curve: CatmullRomCurve3, x: number, z: number, road: number, r: number, plateau: boolean) {
  if (solidAt(curve, x, z, r)) return false;
  const y = height(x, z);
  if (Math.abs(y - road) > OPEN.step) return false;
  const e = 0.08, gx = (height(x + e, z) - height(x - e, z)) / (2 * e), gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
  if (Math.hypot(gx, gz) > OPEN.slope) return false;
  if (plateau && teaAt(x, z, y) > 0.3) return false;
  return true;
}

/** The two RoadInfo hooks for a road with open ground beside it (`from`: the share of the road along which it opens). */
export function offRoadInfo(curve: CatmullRomCurve3, kind: "plateau" | "forest") {
  const L = curve.getLength(), from = kind === "plateau" ? churamEndT() + 0.004 : 0, plateau = kind === "plateau";
  const open = (s: number) => (s / L > from && s / L < 0.995 ? OPEN.far : 0);
  // the car's footprint: its middle and the middle of its front and back, each a car-width round
  const blocked = (s: number, lat: number, psi: number) => {
    if (s / L <= from) return false;
    const c = Math.cos(psi), sn = Math.sin(psi), r = CAR.halfW * 0.95, reach = CAR.halfL * 0.75;
    for (const k of [0, 1, -1]) {
      const w = worldAt(curve, s + c * reach * k, lat + sn * reach * k);
      // (still on the asphalt or the shoulder: nothing out there to hit)
      if (Math.abs(lat + sn * reach * k) < SECTION.half + 0.12) continue;
      if (!groundOpen(curve, w.x, w.z, w.road, r, plateau)) return true;
    }
    return false;
  };
  return { open, blocked };
}

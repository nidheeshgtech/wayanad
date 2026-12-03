/**
 * Watch me drive, the watcher's side: while you're watching (lib/net watchDriver), the car the camera follows is the
 * driver you're watching, played back from the room's updates like any other driver's (lib/net remoteState), on their
 * road and in their car (lib/choice's borrow: not saved, not sent). Nothing you press drives it. The world around it
 * (traffic, weather) is your own game's: only their car and the other drivers near them come from the room.
 */
import { game, type Leg } from "@/lib/game";
import { net, remoteState, type Snap } from "@/lib/net";
import { FOREST_ROUTE, forestAsk } from "@/lib/drive";

const snap = {} as Snap;
/** Called by PlayerCar each frame instead of the physics: true while watching (the car has been placed). */
export function followWatched(now: number) {
  const W = net.watching;
  if (!W) return false;
  Object.assign(game.input, { throttle: 0, brake: 0, steer: 0, nitro: 0 });
  game.prev = { s: game.s, lat: game.lat, psi: game.psi };
  const r = W.id ? net.remotes.get(W.id) : undefined, st = r ? remoteState(r, now, snap) : null;
  if (!st) { game.speed *= 0.9; return true; }
  // on the forest road: it loads first (a few seconds); the car waits where it was meanwhile
  if (W.leg === 1 && !FOREST_ROUTE.length) { forestAsk.want = true; game.speed = 0; return true; }
  if (game.leg !== W.leg) { game.leg = W.leg as Leg; game.street = -1; }
  const jump = Math.abs(st.s - game.s) > 5;
  Object.assign(game, { s: st.s, lat: st.lat, psi: st.psi, speed: st.v, braking: !!st.br });
  game.steer += (Math.max(-1, Math.min(1, st.psi * 3)) - game.steer) * 0.2;
  if (jump) game.prev = { s: game.s, lat: game.lat, psi: game.psi };
  return true;
}

/**
 * The online leaderboard (the room server's /board: multiplayer/src/board.ts). A finished churam climb is posted with
 * the driver's name, their college (picked from data/colleges.ts, or none) and a random id this browser keeps — no
 * account. The panel (components/drive/Board) asks for the boards when it opens. Off when there's no room server
 * (NEXT_PUBLIC_MP_URL). Plain mutable state with a version number, like lib/live; never React state per frame.
 */
import { college } from "@/data/colleges";

const BASE = (process.env.NEXT_PUBLIC_MP_URL ?? "").replace(/\/$/, "");
const PID = "wayanad-pid", COLLEGE = "wayanad-college";

export type BoardRow = { name: string; college: string; sec: number; points: number; me?: true };
export type CollegeRow = { college: string; points: number; drivers: number; sec: number; me?: true };
export type BoardAnswer = {
  week: string; fastest: BoardRow[]; allTime: BoardRow[]; colleges: CollegeRow[];
  me: { week?: { rank: number; sec: number; points: number }; allTime?: { rank: number; sec: number }; college?: { id: string; rank: number; points: number; drivers: number } };
};
type BoardState = { data: BoardAnswer | null; status: "idle" | "loading" | "ok" | "error"; v: number; college: string };

export const boardOn = !!BASE;
export const board: BoardState = ((globalThis as { __wayanadBoard?: BoardState }).__wayanadBoard ??= { data: null, status: "idle", v: 0, college: savedCollege() });
const bump = () => { board.v++; };

function savedCollege() {
  try { const id = localStorage.getItem(COLLEGE) ?? ""; return college(id) ? id : ""; } catch { return ""; }
}
/** This browser's id for the board: made once, kept. */
function pid() {
  try {
    let id = localStorage.getItem(PID);
    if (!id || !/^[a-z0-9]{12,32}$/.test(id)) { id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join(""); localStorage.setItem(PID, id); }
    return id;
  } catch { return ""; }
}

/** The player's college ("" = none), remembered on this device; it goes with their next climb. */
export function setCollege(id: string) {
  board.college = college(id) ? id : "";
  try { localStorage.setItem(COLLEGE, board.college); } catch {}
  bump();
}

async function call(path: string, body?: unknown) {
  if (!BASE) return;
  board.status = "loading"; bump();
  try {
    const r = await fetch(`${BASE}${path}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(String(r.status));
    board.data = await r.json() as BoardAnswer; board.status = "ok";
  } catch { board.status = board.data ? "ok" : "error"; }
  bump();
}

/** The boards, with where this player stands. */
export function loadBoard() { const id = pid(); return call(`/board${id ? `?pid=${id}` : ""}`); }

/** A full climb finished (not one started part-way): onto the boards. */
export function postClimb(name: string, sec: number, points: number) {
  const id = pid();
  if (!id) return;
  return call("/board", { pid: id, name, college: board.college, sec, points });
}

/** Report a name on the board (three different players' reports hide it at once; every report reaches us). */
export async function reportName(name: string) {
  const id = pid();
  if (!BASE || !id) return false;
  try { const r = await fetch(`${BASE}/board/report`, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ pid: id, name }) }); return r.ok; }
  catch { return false; }
}

/** "30 Nov – 6 Dec" for a week starting on that Monday. */
export function weekLabel(monday: string) {
  const a = new Date(`${monday}T00:00:00Z`), b = new Date(a.getTime() + 6 * 864e5);
  const f = (d: Date, month: boolean) => `${d.getUTCDate()}${month ? " " + d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" }) : ""}`;
  return `${f(a, a.getUTCMonth() !== b.getUTCMonth())} – ${f(b, true)}`;
}

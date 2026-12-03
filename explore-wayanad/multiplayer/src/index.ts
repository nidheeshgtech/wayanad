/**
 * The drive's room server: a Cloudflare Worker with two kinds of Durable Object.
 *
 *  GET /join?room=<id>   → the Lobby picks a room: the one asked for (an invite link) if it has space, else the fullest
 *                          room that isn't full, else a new one. Returns { room }.
 *  GET /room/<id>        → WebSocket upgrade into that Room.
 *  GET /create           → a private room for friends: the Lobby makes up a six-digit code ("482913", shown "482 913")
 *                          and keeps the room out of the public ones. Returns { room, code }; the room's id is "p-" + code.
 *  GET /join?code=<code> → that private room, if it exists and has space: { room, code }; 404 / 409 otherwise.
 *
 * A private room (up to PRIVATE_CAP drivers) also runs the race: its first player is the host, who picks Race or Free
 * drive and starts it. Race: a three-second countdown for everyone in the room, then the climb; each driver reports
 * their time at the Lakkidi gate and the room ranks them; the results close when everyone's in, or CLOSE_AFTER after the
 * first finisher. Free drive: everyone just drives. The host can bring the room back to its lobby at any time (Race
 * again). If the host drops out the crown waits HOST_GRACE for them to reconnect, then passes on. Players carry a key
 * (made by their browser, kept for the tab) so a dropped connection rejoins as the same racer.
 *
 * A Room is one shared churam for up to ~25 drivers (CAPACITY; an invite may take it to HARD_CAP). Players are
 * described by where they are on the road (s, lat, psi, speed, braking) — the game's own coordinates — so a state is a
 * few numbers. Each player sends ~12 a second; ten times a second the room sends each player the others within
 * NEAR units of road (600 m) — on one road, "who's near me" is just a difference in s — and once a second everyone on
 * the same leg, wherever they are (the minimap shows them). The server checks each update
 * against the car's top speed and keeps the last good one if a jump is impossible. Names are trimmed, cleaned, and
 * made unique in the room ("Arjun", "Arjun#2").
 *
 * Messages (JSON):
 *  client → { t: "hello", name, car: { m, c }, key } once; { t: "s", s, lat, psi, v, br, leg, ts } ~12/s; { t: "car", car } on a change
 *           private rooms, the host: { t: "mode", mode: "race" | "free" } · { t: "start" } · { t: "lobby" }
 *           private rooms, a racer at the gate: { t: "finish", time, points }
 *           private rooms, voice chat: { t: "voice", on } joins or leaves it; { t: "rtc", to, data } a WebRTC offer, answer
 *           or ICE candidate for another talker (relayed as is: the voices themselves go phone to phone, never through here)
 *  server → { t: "welcome", id, name, room, priv } · { t: "roster", players: [{ id, name, car }] } on joins, leaves and car changes
 *           { t: "st", now, p: [[id, s, lat, psi, v, br, ts], ...] } 10/s, the nearby ones (everyone, once a second);
 *           ts: the sender's clock when it sent that state (repeated each tick until a newer one comes)
 *           private rooms: { t: "room", host, phase, mode, round, startIn, closeIn, racers: [id], results: [{ id, name, time, points }] }
 *           on every change (phase: "lobby" | "countdown" | "race" | "results" | "free"; startIn / closeIn in ms from now)
 *           private rooms: { t: "voice", ids: [id] } who's on voice, on every change; { t: "voiceFull" } (VOICE_CAP talkers);
 *           { t: "rtc", from, data } from another talker
 *
 * GET/POST /board, POST /board/report: the online leaderboard and the college battle (src/board.ts).
 *
 * Watch me drive: a player's hello carries `w`, a random watch token their browser made; their link is
 * /?watch=<room>.<w>. A watcher opens /room/<id>?watch=1 and sends { t: "watch", w }; they aren't a player (no car, not
 * in the roster, not counted against the room's cap; up to WATCH_CAP of them). Ten times a second they get the driver's
 * state and the cars near them ({ t: "st" }), the roster, and once a second { t: "watching", id, name, car, leg } (id 0:
 * that driver isn't in this room now).
 *
 * Wayanad live's own notices (src/live.ts), ours only, with the admin key: POST /live/alert, /live/spot, /live/fireworks.
 * POST /bmc: Buy Me a Coffee's webhook (signed with the BMC_SECRET secret): a supporter sets off fireworks for everyone.
 *
 * Reports (any room): client → { t: "flag", id, why } reports another driver (why: name | voice | driving | other).
 * Each report is logged in the Lobby (kept 90 days, at most MAX_FLAGS; read with GET /flags?key=<ADMIN_KEY>, a
 * wrangler secret). Reports from FLAGS_TO_HUSH different drivers in a room "hush" the reported one at once: their name
 * becomes "Driver", they're taken off voice and can't rejoin it, for as long as the room lasts (server → { t: "renamed",
 * name } tells them). Blocking is the client's own business (lib/net setBlocked); the server isn't told.
 */
import { cleanName } from "./names";
export { Live } from "./live";
export { Board } from "./board";

export interface Env { ROOM: DurableObjectNamespace; LOBBY: DurableObjectNamespace; LIVE: DurableObjectNamespace; BOARD: DurableObjectNamespace; ADMIN_KEY?: string; BMC_SECRET?: string }

/** Buy Me a Coffee signs each webhook: hex HMAC-SHA256 of the body with the webhook's secret, in x-signature-sha256. */
async function bmcSigned(req: Request, body: string, secret: string) {
  const sig = (req.headers.get("x-signature-sha256") ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  let diff = 0; for (let i = 0; i < 64; i++) diff |= mac.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

const CAPACITY = 25, HARD_CAP = 30, PRIVATE_CAP = 8;
const WATCH_CAP = 40;        // watchers in one room (Watch me drive)
const VOICE_CAP = 4;         // talkers in a private room's voice chat (each phone connects to each other one)
const COUNTDOWN = 3000;      // ms: 3, 2, 1, GO
const CLOSE_AFTER = 90_000;  // ms after the first finisher that a race's results close
const HOST_GRACE = 30_000;   // ms a dropped host keeps the crown
const EMPTY_KEEP = 15 * 60_000; // ms an empty private room's code still works (a host sharing the link may drop out meanwhile)
// private room codes: six digits (a number pad on phones, easy to read out over a call). Rooms made with the old
// codes (a word and three digits, from WORDS) still parse until they expire.
const WORDS = ["CHAYA", "PUTTU", "APPAM", "KAPPA", "MANGO", "TIGER", "MONKEY", "CHURAM", "KABINI", "JEEP", "MIST", "RAIN",
  "COFFEE", "PEPPER", "BAMBOO", "PEACOCK", "HAIRPIN", "LAKKIDI", "VYTHIRI", "BANANA", "TEAKWOOD", "MONSOON", "HORNBILL", "ELEPHANT"];
const codeOf = (raw: string) => {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^\d{6}$/.test(s)) return s;
  const m = s.match(/^([A-Z]+)(\d{3})$/);
  return m && WORDS.includes(m[1]) ? `${m[1]}-${m[2]}` : null;
};
const NEAR = 60;          // units of road (10 m): who you're sent
const TICK = 100;         // ms between state broadcasts
const ALL_EVERY = 10;     // every 10th broadcast (1/s) carries everyone on the leg, near or not
const REPORT_EVERY = 600; // every 600th (1/min) the room tells the Lobby it's still here, so it isn't forgotten
const MAX_SPEED = 2.8;    // units/s: the car's top speed (lib/game CAR.max)
const CORS = { "Access-Control-Allow-Origin": "*" };
const WHY = ["name", "voice", "driving", "other"];
const FLAGS_TO_HUSH = 2;               // different drivers reporting someone in a room before their name and voice go
const MAX_FLAGS = 1000, FLAG_KEEP = 90 * 24 * 3600_000; // the report log: how many, how long
type Flag = { at: number; room: string; name: string; by: string; why: string };
// the cars and paints a player can pick (data/cars.ts); anything else becomes the default
const CARS = ["lakkidi", "vythiri", "kabini", "banasura", "pookode", "chembra", "kuruva", "kalpetta", "edakkal", "bathery", "muthanga"], COLOURS = ["white", "black", "red", "blue", "green", "yellow", "silver", "orange"];
// and who's driving (data/drivers.ts); older clients send none and get the first
const DRIVERS = ["rider", "racer", "guard", "trekker", "auto", "mechanic", "estate"];
const carOf = (v: unknown): { m: string; c: string; d: string } => {
  const o = (v ?? {}) as { m?: unknown; c?: unknown; d?: unknown };
  return { m: CARS.includes(String(o.m)) ? String(o.m) : CARS[0], c: COLOURS.includes(String(o.c)) ? String(o.c) : COLOURS[0], d: DRIVERS.includes(String(o.d)) ? String(o.d) : DRIVERS[0] };
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Wayanad live: weather, the sky, who's driving, today's totals (src/live.ts)
    if (url.pathname === "/live") return env.LIVE.get(env.LIVE.idFromName("live")).fetch(req);
    if (url.pathname === "/live/alert" || url.pathname === "/live/spot" || url.pathname === "/live/fireworks") {
      if (!env.ADMIN_KEY || url.searchParams.get("key") !== env.ADMIN_KEY) return new Response("not found", { status: 404 });
      return env.LIVE.get(env.LIVE.idFromName("live")).fetch(req);
    }
    if (url.pathname === "/bmc" && req.method === "POST") {
      // a new supporter on Buy Me a Coffee: fireworks over Wayanad for everyone playing (nothing about them is kept)
      const body = await req.text();
      if (!env.BMC_SECRET || !(await bmcSigned(req, body, env.BMC_SECRET))) return new Response("not found", { status: 404 });
      const type = String((JSON.parse(body || "{}") as { type?: unknown }).type ?? "");
      if (/donation|support|membership|purchase|coffee/i.test(type) && !/refund|cancel|delete/i.test(type))
        await env.LIVE.get(env.LIVE.idFromName("live")).fetch("https://live/live/fireworks?support=1", { method: "POST" });
      return new Response("ok");
    }
    // the online leaderboard and the college battle (src/board.ts)
    if (url.pathname === "/board" || url.pathname === "/board/report" || url.pathname === "/board/hide") {
      const board = env.BOARD.get(env.BOARD.idFromName("board"));
      if (url.pathname === "/board/hide" && (!env.ADMIN_KEY || url.searchParams.get("key") !== env.ADMIN_KEY)) return new Response("not found", { status: 404 });
      if (url.pathname !== "/board/report" || req.method !== "POST") return board.fetch(req);
      // a reported name: the board counts it (and may hide it), and it goes in the report log with the rooms' reports
      const body = await req.text(), res = await board.fetch(new Request(req.url, { method: "POST", headers: req.headers, body }));
      if (res.ok) {
        const r = await res.clone().json<{ name?: string }>().catch(() => ({} as { name?: string }));
        const by = String((JSON.parse(body || "{}") as { pid?: unknown }).pid ?? "").slice(0, 32);
        await env.LOBBY.get(env.LOBBY.idFromName("lobby")).fetch("https://lobby/flag", { method: "POST", body: JSON.stringify({ at: Date.now(), room: "leaderboard", name: String(r.name ?? ""), by, why: "name" } satisfies Flag) }).catch(() => {});
      }
      return res;
    }
    if (url.pathname === "/join" || url.pathname === "/create") {
      return env.LOBBY.get(env.LOBBY.idFromName("lobby")).fetch(req);
    }
    if (url.pathname === "/flags") {
      // the report log, for us: only with the admin key (a wrangler secret); without one set, it doesn't exist
      if (!env.ADMIN_KEY || url.searchParams.get("key") !== env.ADMIN_KEY) return new Response("not found", { status: 404 });
      return env.LOBBY.get(env.LOBBY.idFromName("lobby")).fetch(req);
    }
    const m = url.pathname.match(/^\/room\/([a-z0-9-]{1,24})$/);
    if (m) {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(req);
    }
    return new Response("Explore Wayanad rooms", { headers: CORS });
  },
};

/** Which rooms exist and how full they are; hands out rooms. Rooms report their counts here. The list is kept in the
 * object's storage too: Cloudflare unloads an idle Lobby after a minute or so, and a fresh one that had forgotten the
 * rooms would send the next player (your phone, a friend) into a new, empty room. */
export class Lobby {
  private rooms = new Map<string, { count: number; at: number }>();
  constructor(private state: DurableObjectState) {
    state.blockConcurrencyWhile(async () => {
      this.rooms = new Map(Object.entries((await state.storage.get<Record<string, { count: number; at: number }>>("rooms")) ?? {}));
    });
  }
  private save() { return this.state.storage.put("rooms", Object.fromEntries(this.rooms)); }

  private hits = new Map<string, { n: number; at: number }>();
  /** At most `max` calls a minute from one address (making rooms, trying codes). */
  private limited(req: Request, kind: string, max: number) {
    const ip = `${kind}:${req.headers.get("CF-Connecting-IP") ?? "local"}`, now = Date.now(), h = this.hits.get(ip);
    if (!h || now - h.at > 60_000) { this.hits.set(ip, { n: 1, at: now }); if (this.hits.size > 5000) this.hits.clear(); return false; }
    return ++h.n > max;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), now = Date.now();
    if (url.pathname === "/flag" && req.method === "POST") {
      // a driver reported (from a Room): logged, oldest dropped past 90 days or MAX_FLAGS
      const f = await req.json<Flag>();
      const log = ((await this.state.storage.get<Flag[]>("flags")) ?? []).filter((x) => now - x.at < FLAG_KEEP);
      log.push(f);
      await this.state.storage.put("flags", log.slice(-MAX_FLAGS));
      return new Response("ok");
    }
    if (url.pathname === "/flags") {
      // (the admin key was checked by the Worker) newest first, with when as a readable date
      const log = ((await this.state.storage.get<Flag[]>("flags")) ?? []).slice().reverse();
      return Response.json(log.map((f) => ({ ...f, when: new Date(f.at).toISOString() })));
    }
    if (url.pathname === "/report") {
      const { room, count } = await req.json<{ room: string; count: number }>();
      // an empty private room keeps its code for a while (EMPTY_KEEP); an empty public one is forgotten
      if (count > 0 || room.startsWith("p-")) this.rooms.set(room, { count, at: now }); else this.rooms.delete(room);
      await this.save();
      return new Response("ok");
    }
    // forget rooms that stopped reporting (crashed, evicted), and empty private rooms after a while
    for (const [id, r] of this.rooms) if (now - r.at > (id.startsWith("p-") && r.count === 0 ? EMPTY_KEEP : 10 * 60_000)) this.rooms.delete(id);
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

    // a private room for friends
    if (url.pathname === "/create") {
      if (this.limited(req, "create", 10)) return json({ error: "Too many rooms made. Try again in a minute." }, 429);
      for (let i = 0; i < 50; i++) {
        const code = String(100000 + Math.floor(Math.random() * 900000)), room = `p-${code}`;
        if (this.rooms.has(room)) continue;
        this.rooms.set(room, { count: 0, at: now });
        await this.save();
        return json({ room, code });
      }
      return json({ error: "Couldn't make a room. Try again." }, 503);
    }
    const asked = url.searchParams.get("code");
    if (asked !== null) {
      if (this.limited(req, "code", 30)) return json({ error: "Too many tries. Wait a minute." }, 429);
      const code = codeOf(asked), room = code && `p-${code.toLowerCase()}`, r = room ? this.rooms.get(room) : undefined;
      if (!room || !r) return json({ error: "No room with that code." }, 404);
      if (r.count >= PRIVATE_CAP) return json({ error: "That room is full (8 drivers)." }, 409);
      this.rooms.set(room, { count: r.count + 1, at: now });
      await this.save();
      return json({ room, code });
    }

    // the open road: the invite's room, else the fullest public room with space, else a new one
    const wanted = url.searchParams.get("room");
    let room: string | null = null;
    if (wanted && /^[a-z0-9]{1,24}$/.test(wanted) && (this.rooms.get(wanted)?.count ?? 0) < HARD_CAP) room = wanted;
    if (!room) {
      let best = -1;
      for (const [id, r] of this.rooms) if (!id.startsWith("p-") && r.count < CAPACITY && r.count > best) { best = r.count; room = id; }
    }
    room ??= Math.random().toString(36).slice(2, 8);
    // count the newcomer now, so a burst of joins doesn't overfill one room before it reports back
    const r = this.rooms.get(room); this.rooms.set(room, { count: (r?.count ?? 0) + 1, at: now });
    await this.save();
    return json({ room });
  }
}

type Car = { m: string; c: string; d: string };
type Player = { id: number; key: string; name: string; car: Car; ws: WebSocket; s: number; lat: number; psi: number; v: number; br: number; leg: number; at: number; seen: boolean; ts: number; voice?: boolean; w?: string };
type Phase = "lobby" | "countdown" | "race" | "results" | "free";
/** A driver in this round's race, by key: their time and points once at the gate (`order`: when they got there). */
type Racer = { name: string; time?: number; points?: number; order?: number };

/** One shared road: relays where everyone is to the players near them. */
export class Room {
  private players = new Map<WebSocket, Player>();
  /** Watch me drive: watchers' sockets → the watch token of the driver they follow */
  private watchers = new Map<WebSocket, string>();
  private nextId = 1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private room = "";
  // private rooms: the host (by key), the race
  private priv = false;
  private hostKey = "";
  private hostTimer: ReturnType<typeof setTimeout> | null = null;
  private phase: Phase = "lobby";
  private mode: "race" | "free" = "race";
  private round = 0;
  private startAt = 0;
  private closeAt = 0;
  private racers = new Map<string, Racer>();
  private finished = 0;
  private timer2: ReturnType<typeof setTimeout> | null = null;
  // reports: who has reported whom (by key → the reporters' keys), and who's been hushed (by key) for the room's life
  private flags = new Map<string, Set<string>>();
  private hushed = new Set<string>();

  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(req: Request): Promise<Response> {
    this.room = new URL(req.url).pathname.split("/").pop() ?? "";
    this.priv = this.room.startsWith("p-");
    const watching = new URL(req.url).searchParams.has("watch");
    if (watching ? this.watchers.size >= WATCH_CAP : this.players.size >= (this.priv ? PRIVATE_CAP : HARD_CAP)) return new Response("room full", { status: 503 });
    const pair = new WebSocketPair(), [client, server] = [pair[0], pair[1]];
    server.accept();
    if (watching) this.watch(server); else this.connect(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private connect(ws: WebSocket) {
    let me: Player | null = null;
    ws.addEventListener("message", (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : ""); } catch { return; }
      if (msg.t === "hello" && !me) {
        const key = typeof msg.key === "string" && /^[a-z0-9]{8,40}$/i.test(msg.key) ? msg.key : Math.random().toString(36).slice(2);
        me = { id: this.nextId++, key, name: this.unique(this.hushed.has(key) ? "Driver" : cleanName(String(msg.name ?? ""))), car: carOf(msg.car), ws, s: 3, lat: 0.2, psi: 0, v: 0, br: 0, leg: 0, at: Date.now(), seen: false, ts: 0,
          w: typeof msg.w === "string" && /^[a-z0-9]{6,16}$/.test(msg.w) ? msg.w : undefined };
        this.players.set(ws, me);
        ws.send(JSON.stringify({ t: "welcome", id: me.id, name: me.name, room: this.room, priv: this.priv }));
        if (this.priv) {
          // the first one in is the host; a host coming back within the grace keeps the crown
          if (!this.hostKey || (key === this.hostKey && this.hostTimer)) { this.hostKey = key; if (this.hostTimer) { clearTimeout(this.hostTimer); this.hostTimer = null; } }
          const r = this.racers.get(key); if (r) r.name = me.name;
        }
        this.roster(); this.report(); this.state_(); if (this.priv) this.voices();
        this.timer ??= setInterval(() => this.tick(), TICK);
      } else if (msg.t === "s" && me) this.move(me, msg);
      else if (msg.t === "car" && me) { me.car = carOf(msg.car); this.roster(); }
      else if (msg.t === "flag" && me) this.flag(me, msg);
      else if (this.priv && me && (msg.t === "voice" || msg.t === "rtc")) this.talk(me, msg);
      else if (this.priv && me) this.party(me, msg);
    });
    const leave = () => {
      if (!me) return;
      const gone = me;
      this.players.delete(ws); me = null;
      if (gone.voice) this.voices();
      if (this.priv) {
        // the host's crown waits a while for them, then goes to whoever's been here longest
        if (gone.key === this.hostKey && ![...this.players.values()].some((p) => p.key === gone.key)) {
          if (this.hostTimer) clearTimeout(this.hostTimer);
          this.hostTimer = setTimeout(() => {
            this.hostTimer = null;
            const next = [...this.players.values()].sort((a, b) => a.id - b.id)[0];
            if (next && ![...this.players.values()].some((p) => p.key === this.hostKey)) { this.hostKey = next.key; this.state_(); }
          }, HOST_GRACE);
        }
        this.settle();
      }
      this.roster(); this.report(); this.state_();
      if (!this.players.size && !this.watchers.size && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
    ws.addEventListener("close", leave);
    ws.addEventListener("error", leave);
  }

  /** A watcher (Watch me drive): follows one driver by their watch token; sends nothing else. */
  private watch(ws: WebSocket) {
    ws.addEventListener("message", (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : ""); } catch { return; }
      if (msg.t !== "watch" || typeof msg.w !== "string" || !/^[a-z0-9]{6,16}$/.test(msg.w)) return;
      this.watchers.set(ws, msg.w);
      try { ws.send(JSON.stringify({ t: "roster", players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, car: p.car })) })); } catch { /* closing */ }
      this.watchInfo(ws, msg.w);
      this.timer ??= setInterval(() => this.tick(), TICK);
    });
    const leave = () => {
      this.watchers.delete(ws);
      if (!this.players.size && !this.watchers.size && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
    ws.addEventListener("close", leave);
    ws.addEventListener("error", leave);
  }
  private watchInfo(ws: WebSocket, w: string) {
    const p = [...this.players.values()].find((o) => o.w === w);
    try { ws.send(JSON.stringify(p ? { t: "watching", id: p.id, name: p.name, car: p.car, leg: p.leg } : { t: "watching", id: 0 })); } catch { /* closing */ }
  }

  /** An update, if it's possible: no faster than the car can go (with room for jitter), or a reset back down the road. */
  private move(p: Player, m: Record<string, unknown>) {
    const n = (k: string) => (typeof m[k] === "number" && Number.isFinite(m[k]) ? (m[k] as number) : NaN);
    const s = n("s"), lat = n("lat"), psi = n("psi"), v = n("v");
    if ([s, lat, psi, v].some(Number.isNaN)) return;
    const now = Date.now(), dt = (now - p.at) / 1000, leg = n("leg") === 1 ? 1 : 0;
    const reset = s < p.s - 5 || leg !== p.leg; // restarted, or a new leg of the drive
    if (p.seen && !reset && Math.abs(s - p.s) > MAX_SPEED * dt * 1.6 + 0.5) return;
    const ts = n("ts"); // the sender's own clock (ms): lets everyone play the car back on its real timeline
    Object.assign(p, { s, lat: Math.max(-0.6, Math.min(0.6, lat)), psi: Math.max(-1.2, Math.min(1.2, psi)), v: Math.max(-1, Math.min(MAX_SPEED * 1.1, v)), br: n("br") ? 1 : 0, leg, at: now, seen: true, ts: Number.isFinite(ts) ? ts : 0 });
  }

  /** Ten times a second: each player gets the others on the same leg within NEAR units of road; once a second, all of them. */
  private tick() {
    const all = [...this.players.values()].filter((p) => p.seen), now = Date.now(), everyone = ++this.ticks % ALL_EVERY === 0;
    if (this.ticks % REPORT_EVERY === 0) this.report();
    for (const me of this.players.values()) {
      const near = all.filter((o) => o !== me && o.leg === me.leg && (everyone || Math.abs(o.s - me.s) < NEAR));
      if (!near.length && !me.seen) continue;
      const p = near.map((o) => [o.id, +o.s.toFixed(3), +o.lat.toFixed(3), +o.psi.toFixed(3), +o.v.toFixed(2), o.br, o.ts]);
      try { me.ws.send(JSON.stringify({ t: "st", now, p })); } catch { /* closing */ }
    }
    // watchers: the driver they follow and the cars near them, ten times a second; who and where, once a second
    for (const [ws, w] of this.watchers) {
      const d = all.find((o) => o.w === w);
      if (everyone) this.watchInfo(ws, w);
      if (!d) continue;
      const p = all.filter((o) => o.leg === d.leg && (o === d || Math.abs(o.s - d.s) < NEAR))
        .map((o) => [o.id, +o.s.toFixed(3), +o.lat.toFixed(3), +o.psi.toFixed(3), +o.v.toFixed(2), o.br, o.ts]);
      try { ws.send(JSON.stringify({ t: "st", now, p })); } catch { /* closing */ }
    }
  }

  /** Voice chat: who's on it (at most VOICE_CAP), and the WebRTC handshakes between them, passed along unread. */
  private talk(me: Player, m: Record<string, unknown>) {
    if (m.t === "voice") {
      const on = !!m.on;
      if (on && this.hushed.has(me.key)) return; // reported off voice
      if (on && !me.voice && [...this.players.values()].filter((p) => p.voice).length >= VOICE_CAP) { try { me.ws.send(JSON.stringify({ t: "voiceFull" })); } catch { /* closing */ } return; }
      if (me.voice !== on) { me.voice = on; this.voices(); }
    } else if (m.t === "rtc" && me.voice) {
      const to = [...this.players.values()].find((p) => p.id === m.to && p.voice), data = m.data;
      if (!to || JSON.stringify(data ?? null).length > 24_000) return;
      try { to.ws.send(JSON.stringify({ t: "rtc", from: me.id, data })); } catch { /* closing */ }
    }
  }
  private voices() {
    const msg = JSON.stringify({ t: "voice", ids: [...this.players.values()].filter((p) => p.voice).map((p) => p.id) });
    for (const p of this.players.values()) { try { p.ws.send(msg); } catch { /* closing */ } }
  }

  /** A report: logged in the Lobby; the FLAGS_TO_HUSH-th different reporter hushes the driver (name and voice gone). */
  private flag(me: Player, m: Record<string, unknown>) {
    const target = [...this.players.values()].find((p) => p.id === m.id);
    if (!target || target.key === me.key) return;
    const by = this.flags.get(target.key) ?? new Set<string>();
    if (by.has(me.key)) return; // one report per driver per driver
    by.add(me.key); this.flags.set(target.key, by);
    const why = WHY.includes(String(m.why)) ? String(m.why) : "other";
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"));
    this.state.waitUntil(lobby.fetch("https://lobby/flag", { method: "POST", body: JSON.stringify({ at: Date.now(), room: this.room, name: target.name, by: me.name, why } satisfies Flag) }).then(() => {}, () => {}));
    if (by.size < FLAGS_TO_HUSH || this.hushed.has(target.key)) return;
    this.hushed.add(target.key);
    for (const p of this.players.values()) {
      if (p.key !== target.key) continue;
      p.name = this.unique("Driver");
      try { p.ws.send(JSON.stringify({ t: "renamed", name: p.name })); } catch { /* closing */ }
      if (p.voice) p.voice = false;
      const r = this.racers.get(p.key); if (r) r.name = p.name;
    }
    this.roster(); if (this.priv) { this.voices(); this.state_(); }
  }

  /** A private room's own messages: the host's choices, and racers reaching the gate. */
  private party(me: Player, m: Record<string, unknown>) {
    const host = me.key === this.hostKey;
    if (m.t === "mode" && host && this.phase === "lobby" && (m.mode === "race" || m.mode === "free")) { this.mode = m.mode; this.state_(); }
    else if (m.t === "start" && host && (this.phase === "lobby" || this.phase === "results")) {
      this.round++; this.racers.clear(); this.finished = 0; this.closeAt = 0;
      if (this.timer2) { clearTimeout(this.timer2); this.timer2 = null; }
      if (this.mode === "free") { this.phase = "free"; this.state_(); return; }
      for (const p of this.players.values()) this.racers.set(p.key, { name: p.name });
      this.phase = "countdown"; this.startAt = Date.now() + COUNTDOWN;
      const round = this.round;
      this.timer2 = setTimeout(() => { if (this.round === round && this.phase === "countdown") { this.phase = "race"; this.state_(); } }, COUNTDOWN);
      this.state_();
    } else if (m.t === "lobby" && host) {
      if (this.timer2) { clearTimeout(this.timer2); this.timer2 = null; }
      this.phase = "lobby"; this.racers.clear(); this.closeAt = 0; this.round++;
      this.state_();
    } else if (m.t === "finish" && this.phase === "race") {
      const r = this.racers.get(me.key), time = Number(m.time), points = Number(m.points);
      if (!r || r.order !== undefined || !Number.isFinite(time) || time <= 0) return;
      Object.assign(r, { time: Math.round(time * 10) / 10, points: Number.isFinite(points) ? Math.max(0, Math.round(points)) : 0, order: ++this.finished });
      if (this.finished === 1) {
        this.closeAt = Date.now() + CLOSE_AFTER;
        const round = this.round;
        this.timer2 = setTimeout(() => { if (this.round === round && this.phase === "race") { this.phase = "results"; this.state_(); } }, CLOSE_AFTER);
      }
      this.settle();
      this.state_();
    }
  }

  /** The race is over when every racer still here has reached the gate. */
  private settle() {
    if (this.phase !== "race") return;
    const here = new Set([...this.players.values()].map((p) => p.key));
    const waiting = [...this.racers].some(([key, r]) => here.has(key) && r.order === undefined);
    if (!waiting && this.finished > 0) { this.phase = "results"; if (this.timer2) { clearTimeout(this.timer2); this.timer2 = null; } }
  }

  /** Where a private room is: sent to everyone on every change. */
  private state_() {
    if (!this.priv) return;
    const now = Date.now(), byKey = new Map([...this.players.values()].map((p) => [p.key, p.id]));
    const results = [...this.racers].filter(([, r]) => r.order !== undefined).sort((a, b) => a[1].order! - b[1].order!)
      .map(([key, r]) => ({ id: byKey.get(key) ?? 0, name: r.name, time: r.time, points: r.points }));
    const msg = JSON.stringify({
      t: "room", host: byKey.get(this.hostKey) ?? 0, phase: this.phase, mode: this.mode, round: this.round,
      startIn: Math.max(0, this.startAt - now), closeIn: this.closeAt ? Math.max(0, this.closeAt - now) : 0,
      racers: [...this.racers.keys()].map((k) => byKey.get(k)).filter((id) => id !== undefined), results,
    });
    for (const p of this.players.values()) { try { p.ws.send(msg); } catch { /* closing */ } }
  }

  private roster() {
    const msg = JSON.stringify({ t: "roster", players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, car: p.car })) });
    for (const p of this.players.values()) { try { p.ws.send(msg); } catch { /* closing */ } }
    for (const ws of this.watchers.keys()) { try { ws.send(msg); } catch { /* closing */ } }
  }

  private unique(name: string) {
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) if (!taken.has(`${name}#${i}`.toLowerCase())) return `${name}#${i}`;
  }

  private report() {
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"));
    this.state.waitUntil(lobby.fetch("https://lobby/report", { method: "POST", body: JSON.stringify({ room: this.room, count: this.players.size }) }).then(() => {}, () => {}));
  }
}

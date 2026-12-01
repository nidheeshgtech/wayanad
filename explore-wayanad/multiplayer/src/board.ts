/**
 * The online leaderboard: one Durable Object ("board", SQLite-backed) for everyone.
 *
 *  POST /board         body (text/plain JSON) { pid, name, college, sec, points }: a finished churam climb (Adivaram to
 *                      the Lakkidi gate, not one started part-way). pid: a random id the browser keeps (no account);
 *                      college: an id from data/colleges.ts or "" (anything else is dropped). Answers like GET.
 *  GET  /board?pid=    { week, fastest, allTime, colleges, me }
 *    week      the Monday (India) this week's boards started, "2026-11-30"
 *    fastest   this week's fastest climbs, one per driver: [{ name, college, sec, points, me? }] (top 20)
 *    allTime   the same, ever
 *    colleges  this week's college battle: [{ college, points, drivers, sec, me? }] (top 20) — points is the sum of each
 *              of its drivers' best score this week, so a college climbs by bringing more of its students, not by one
 *              driver playing all night
 *    me        { week?: { rank, sec, points }, allTime?: { rank, sec }, college?: { rank, points, drivers } }
 *  POST /board/report  { pid, name } a name on the board reported. Reports from HIDE_AFTER different drivers hide the
 *                      name at once ("Driver"); every report also goes to the room server's log (GET /flags).
 *  GET  /board/hide?key=<ADMIN_KEY>&name=  hides a name by hand (the Worker checks the key).
 *
 * Plain trust, like today's fastest in src/live.ts: a climb faster than MIN_CLIMB or with more points than MAX_POINTS
 * is refused, and one address may post a few times a minute. Rows are kept for the current and the last WEEKS_KEPT weeks.
 */
import { cleanName } from "./names";
import { COLLEGES } from "../../data/colleges";

const MIN_CLIMB = 150, MAX_SEC = 4 * 3600, MAX_POINTS = 20000, TOP = 20, HIDE_AFTER = 3, WEEKS_KEPT = 8;
const IDS = new Set(COLLEGES.map((c) => c.id));
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "content-type" };
const ALL = "all";

/** The Monday that started this week, in India. */
export function weekOf(ms: number) {
  const d = new Date(ms + 5.5 * 3600_000), day = (d.getUTCDay() + 6) % 7; // 0 = Monday
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
const okPid = (v: unknown) => typeof v === "string" && /^[a-z0-9]{12,32}$/.test(v) ? v : "";

type Row = { pid: string; name: string; college: string; sec: number; points: number };

export class Board {
  private sql: SqlStorage;
  private hits = new Map<string, { n: number; at: number }>();
  private pruned = "";

  constructor(state: DurableObjectState) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS best (period TEXT NOT NULL, pid TEXT NOT NULL, name TEXT NOT NULL, college TEXT NOT NULL,
      sec REAL NOT NULL, points INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (period, pid))`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS best_sec ON best (period, sec)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reports (name TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (name, by))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS hidden (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), now = Date.now(), week = weekOf(now);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
    this.prune(week, now);

    if (url.pathname === "/board/hide") { // (the Worker checked the admin key)
      const name = cleanName(url.searchParams.get("name") ?? "");
      this.hide(name, now);
      return json({ hidden: name });
    }
    if (url.pathname === "/board/report" && req.method === "POST") {
      if (this.limited(req, "report", 10)) return json({ error: "Too many reports. Try again in a minute." }, 429);
      const b = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
      const by = okPid(b.pid), name = String(b.name ?? "").slice(0, 16);
      if (!by || !name) return json({ error: "bad report" }, 400);
      this.sql.exec(`INSERT OR IGNORE INTO reports (name, by, at) VALUES (?, ?, ?)`, name, by, now);
      const n = this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM reports WHERE name = ?`, name).one().n;
      if (n >= HIDE_AFTER) this.hide(name, now);
      return json({ ok: true, hidden: n >= HIDE_AFTER, name });
    }

    let pid = okPid(url.searchParams.get("pid"));
    if (url.pathname === "/board" && req.method === "POST") {
      if (this.limited(req, "post", 6)) return json({ error: "Too many climbs from here. Try again in a minute." }, 429);
      const b = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
      pid = okPid(b.pid);
      const sec = num(b.sec), points = Math.round(num(b.points));
      if (!pid || !(sec >= MIN_CLIMB && sec <= MAX_SEC) || !(points >= 0 && points <= MAX_POINTS)) return json({ error: "not a climb" }, 400);
      const name = cleanName(String(b.name ?? "")), college = IDS.has(String(b.college)) ? String(b.college) : "";
      this.record({ pid, name, college, sec: Math.round(sec * 10) / 10, points }, week, now);
    }
    return json(this.answer(week, pid));
  }

  /** Keep the driver's best time and best score for this week and for all time; the name and college are their latest. */
  private record(r: Row, week: string, now: number) {
    for (const period of [week, ALL]) {
      this.sql.exec(`INSERT INTO best (period, pid, name, college, sec, points, at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (period, pid) DO UPDATE SET name = excluded.name, college = excluded.college,
          sec = MIN(best.sec, excluded.sec), points = MAX(best.points, excluded.points), at = excluded.at`,
        period, r.pid, r.name, r.college, r.sec, r.points, now);
    }
  }

  private answer(week: string, pid: string) {
    const hidden = new Set(this.sql.exec<{ name: string }>(`SELECT name FROM hidden`).toArray().map((h) => h.name));
    const shown = (name: string) => hidden.has(name) ? "Driver" : name;
    const top = (period: string) => this.sql.exec<Row>(`SELECT pid, name, college, sec, points FROM best WHERE period = ? ORDER BY sec ASC, at ASC LIMIT ?`, period, TOP)
      .toArray().map((r) => ({ name: shown(r.name), college: r.college, sec: r.sec, points: r.points, ...(r.pid === pid ? { me: true } : {}) }));
    const battle = this.sql.exec<{ college: string; points: number; drivers: number; sec: number }>(
      `SELECT college, SUM(points) AS points, COUNT(*) AS drivers, MIN(sec) AS sec FROM best WHERE period = ? AND college != '' GROUP BY college ORDER BY points DESC LIMIT ?`, week, TOP).toArray();

    const me: Record<string, unknown> = {};
    if (pid) {
      const w = this.sql.exec<Row>(`SELECT * FROM best WHERE period = ? AND pid = ?`, week, pid).toArray()[0];
      if (w) me.week = { rank: this.rankOf(week, w.sec), sec: w.sec, points: w.points };
      const a = this.sql.exec<Row>(`SELECT * FROM best WHERE period = ? AND pid = ?`, ALL, pid).toArray()[0];
      if (a) me.allTime = { rank: this.rankOf(ALL, a.sec), sec: a.sec };
      const mine = w?.college || a?.college;
      if (mine) {
        const c = this.sql.exec<{ points: number; drivers: number }>(`SELECT COALESCE(SUM(points), 0) AS points, COUNT(*) AS drivers FROM best WHERE period = ? AND college = ?`, week, mine).one();
        const ahead = this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT SUM(points) AS p FROM best WHERE period = ? AND college != '' GROUP BY college) WHERE p > ?`, week, c.points).one().n;
        me.college = { id: mine, rank: c.drivers ? ahead + 1 : 0, points: c.points, drivers: c.drivers };
      }
    }
    return { week, fastest: top(week), allTime: top(ALL), colleges: battle.map((c) => ({ ...c, ...(me.college && (me.college as { id: string }).id === c.college ? { me: true } : {}) })), me };
  }

  private rankOf(period: string, sec: number) {
    return this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM best WHERE period = ? AND sec < ?`, period, sec).one().n + 1;
  }

  private hide(name: string, now: number) { this.sql.exec(`INSERT OR REPLACE INTO hidden (name, at) VALUES (?, ?)`, name, now); }

  /** Once a week: forget weeks older than WEEKS_KEPT, and reports older than 90 days. */
  private prune(week: string, now: number) {
    if (this.pruned === week) return;
    this.pruned = week;
    const oldest = weekOf(now - WEEKS_KEPT * 7 * 24 * 3600_000);
    this.sql.exec(`DELETE FROM best WHERE period != ? AND period < ?`, ALL, oldest);
    this.sql.exec(`DELETE FROM reports WHERE at < ?`, now - 90 * 24 * 3600_000);
  }

  /** At most `max` calls a minute of one kind from one address. */
  private limited(req: Request, kind: string, max: number) {
    const ip = `${kind}:${req.headers.get("CF-Connecting-IP") ?? "local"}`, now = Date.now(), h = this.hits.get(ip);
    if (!h || now - h.at > 60_000) { this.hits.set(ip, { n: 1, at: now }); if (this.hits.size > 5000) this.hits.clear(); return false; }
    return ++h.n > max;
  }
}

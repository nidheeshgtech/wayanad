"use client";
import { useEffect, useMemo, useState } from "react";
import { COLLEGES, DISTRICTS, college, collegeLabel } from "@/data/colleges";
import { CONTACT_EMAIL } from "@/data/site";
import { board, boardOn, loadBoard, reportName, setCollege, weekLabel, type BoardRow } from "@/lib/board";
import { clock } from "@/lib/share";
import styles from "./Board.module.scss";

/* The online leaderboard: this week's fastest churam climbs, all-time, and the college battle (each college's points
 * are its students' best scores this week added up, so it climbs by bringing friends). The player's college is picked
 * here from a fixed list (data/colleges) — no typing, so nothing rude reaches the board. Any name can be reported. */

/** Re-render when lib/board changes (it's plain mutable state). */
function useBoard(ms = 300) {
  const [, setV] = useState(board.v);
  useEffect(() => { let last = board.v; const t = setInterval(() => { if (board.v !== last) { last = board.v; setV(last); } }, ms); return () => clearInterval(t); }, [ms]);
  return board;
}

export function BoardButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  if (!boardOn) return null;
  return (
    <>
      <button type="button" className={className ?? styles.open} onClick={() => setOpen(true)} onKeyDown={(e) => e.stopPropagation()}>
        <span aria-hidden>🏆</span> Leaderboard
      </button>
      {open && <BoardPanel onClose={() => setOpen(false)} />}
    </>
  );
}

type Tab = "week" | "colleges" | "all";
const REPORTED = "wayanad-board-reported";
function reportedNames(): string[] { try { return JSON.parse(localStorage.getItem(REPORTED) ?? "[]") as string[]; } catch { return []; } }

function BoardPanel({ onClose }: { onClose: () => void }) {
  const b = useBoard();
  const [tab, setTab] = useState<Tab>("week"), [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(""), [reported, setReported] = useState<string[]>(reportedNames);
  useEffect(() => { void loadBoard(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); if (picking) setPicking(false); else onClose(); } };
    addEventListener("keydown", key, true); return () => removeEventListener("keydown", key, true);
  }, [onClose, picking]);
  const mine = college(b.college), d = b.data;

  const report = async (name: string) => {
    setAsking("");
    const next = [...new Set([...reported, name])];
    setReported(next);
    try { localStorage.setItem(REPORTED, JSON.stringify(next.slice(-50))); } catch {}
    await reportName(name);
  };

  const rows = (list: BoardRow[]) => list.length === 0 ? <p className={styles.empty}>No climbs yet. Finish the churam to be the first.</p> : (
    <ol className={styles.list}>
      {list.map((r, i) => {
        const c = college(r.college), hidden = !r.me && reported.includes(r.name);
        return (
          <li key={`${i}-${r.name}`} data-me={r.me ? "" : undefined} data-top={i < 3 ? i + 1 : undefined}>
            <span className={styles.rank}>{i + 1}</span>
            <span className={styles.who}>
              <b>{hidden ? "Reported" : r.name}{r.me && <i> · you</i>}</b>
              {c && <small>{collegeLabel(c)}</small>}
            </span>
            <span className={styles.time}>{clock(r.sec)}<small>{r.points.toLocaleString("en-IN")} pts</small></span>
            {!r.me && !hidden && (asking === `${i}` ? (
              <span className={styles.ask}>
                <button type="button" onClick={() => void report(r.name)}>Report name</button>
                <button type="button" onClick={() => setAsking("")}>Cancel</button>
              </span>
            ) : <button type="button" className={styles.more} aria-label={`Report ${r.name}`} onClick={() => setAsking(`${i}`)}>⋯</button>)}
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className={styles.shade} role="dialog" aria-modal aria-label="Leaderboard" onClick={onClose} onKeyDown={(e) => e.stopPropagation()}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Leaderboard</h2>
          <p>Adivaram to the Lakkidi gate{d ? <> · this week {weekLabel(d.week)}</> : null}</p>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">✕</button>
        </header>

        {picking ? <CollegePicker onDone={() => setPicking(false)} /> : (<>
          <button type="button" className={styles.myCollege} onClick={() => setPicking(true)}>
            <span aria-hidden>🎓</span>
            <span>{mine ? <>Your college <b>{collegeLabel(mine)}</b></> : <>Pick your college <b>and climb for it</b></>}</span>
            <em>{mine ? "Change" : "Pick"}</em>
          </button>

          <div className={styles.tabs} role="tablist">
            {([["week", "This week"], ["colleges", "Colleges"], ["all", "All time"]] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {!d ? <p className={styles.empty}>{b.status === "error" ? "Couldn't reach the leaderboard. Check your connection." : "Loading…"}</p>
            : tab === "week" ? rows(d.fastest)
            : tab === "all" ? rows(d.allTime)
            : d.colleges.length === 0 ? <p className={styles.empty}>No college has climbed yet this week. Pick yours and be the first.</p> : (
              <ol className={styles.list}>
                {d.colleges.map((r, i) => {
                  const c = college(r.college);
                  return (
                    <li key={r.college} data-me={r.me ? "" : undefined} data-top={i < 3 ? i + 1 : undefined}>
                      <span className={styles.rank}>{i + 1}</span>
                      <span className={styles.who}><b>{c ? collegeLabel(c) : r.college}</b><small>{r.drivers} {r.drivers === 1 ? "driver" : "drivers"} · fastest {clock(r.sec)}</small></span>
                      <span className={styles.time}>{r.points.toLocaleString("en-IN")}<small>pts</small></span>
                    </li>
                  );
                })}
              </ol>
            )}

          {d && <Standing />}
          <p className={styles.note}>
            {tab === "colleges" ? "A college's points: every student's best score this week, added up. Bring your friends." : "Your best climb counts. The week starts again on Monday."}
          </p>
        </>)}
      </div>
    </div>
  );
}

/** Where the player stands: rank this week, and their college's. */
function Standing() {
  const me = board.data?.me, c = me?.college && college(me.college.id);
  if (!me?.week && !c) return <p className={styles.standing}>Finish a climb from Adivaram to get on the board.</p>;
  return (
    <p className={styles.standing}>
      {me.week && <span>You: <b>#{me.week.rank}</b> this week · {clock(me.week.sec)}</span>}
      {c && me.college && me.college.rank > 0 && <span>{collegeLabel(c)}: <b>#{me.college.rank}</b> · {me.college.points.toLocaleString("en-IN")} pts</span>}
    </p>
  );
}

function CollegePicker({ onDone }: { onDone: () => void }) {
  const b = useBoard(), [q, setQ] = useState("");
  const groups = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = COLLEGES.filter((c) => words.every((w) => `${c.name} ${c.short ?? ""} ${c.place} ${c.district}`.toLowerCase().includes(w)));
    return DISTRICTS.map((d) => [d, hit.filter((c) => c.district === d)] as const).filter(([, l]) => l.length);
  }, [q]);
  const pick = (id: string) => { setCollege(id); onDone(); };
  return (
    <div className={styles.picker}>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: name, town or district" aria-label="Search colleges" spellCheck={false} />
      <div className={styles.choices}>
        <button type="button" aria-pressed={!b.college} onClick={() => pick("")}>Not in college</button>
        {groups.map(([district, list]) => (
          <section key={district}>
            <h3>{district}</h3>
            {list.map((c) => (
              <button key={c.id} type="button" aria-pressed={b.college === c.id} onClick={() => pick(c.id)}>
                {c.name}<small>{c.place}</small>
              </button>
            ))}
          </section>
        ))}
        {groups.length === 0 && <p className={styles.empty}>No college found.</p>}
      </div>
      <p className={styles.note}>
        College not here? <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Add my college to the leaderboard")}`}>Email us its name and town</a> and we&apos;ll add it.
      </p>
      <button type="button" className={styles.back} onClick={onDone}>Back to the leaderboard</button>
    </div>
  );
}

/** After a climb (components/drive/Cheer): the player's place this week, once the board has answered. */
export function BoardRank() {
  const b = useBoard(), me = b.data?.me;
  if (!boardOn || !me?.week) return null;
  const c = me.college && college(me.college.id);
  return (
    <em className={styles.rankLine}>
      #{me.week.rank} on this week&apos;s leaderboard{c && me.college && me.college.rank > 0 ? <> · {collegeLabel(c)} #{me.college.rank}</> : !b.college ? <> · pick your college in 🏆</> : null}
    </em>
  );
}

"use client";
import { Suspense, lazy, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Canvas } from "@react-three/fiber";
import { CatmullRomCurve3, DirectionalLight, Points } from "three";
import { addForest, archT, bendTs, buildRoadCurve, churamEndT, forestRoad, placesT, setHeightmaps, terrainGrids } from "@/lib/terrain";
import { loading } from "@/lib/loading";
import { loadHeightmap, loadRoad } from "@/lib/heightmap";
import { scrollState } from "@/lib/scrollState";
import { DRIVER_LINE, ROUTE, forestAsk, forestStart, setForestPace, setPace } from "@/lib/drive";
import { game } from "@/lib/game";
import { estateUniforms, setEstateFrame } from "@/lib/estates";
import { patchAtmosphere } from "@/lib/atmosphere";
import Terrain from "./Terrain";
import RoadBand from "./RoadBand";
import Lighting from "./Lighting";
import Road from "./Road";
import Vegetation from "./Vegetation";
import Props from "./Props";
import Gateway from "./Gateway";
import Town, { townCircles } from "./Town";
import Animals from "./Animals";
import { loadTowns, setTowns } from "@/lib/towns";
import { device } from "@/lib/device";
import { LITE_MAX_DPR, WEAK_START } from "@/lib/quality";
import TeaHedges from "./TeaHedges";
import RetainingWalls from "./RetainingWalls";
import Creepers from "./Creepers";
import Waterfalls from "./Waterfalls";
import RoadStreams from "./RoadStreams";
import Later from "./Later";
import Monkeys from "./Monkeys";
import Pedestrians from "./Pedestrians";
import Rain from "./Rain";
import Traffic from "./Traffic";
import { stage } from "@/lib/stage";
// filming only (?scene=rockfall): its own chunk, never loaded in normal play
const Rockfall = lazy(() => import("./Rockfall"));
import WeatherDebug from "./WeatherDebug";
import ValleyClouds from "./ValleyClouds";
import Particles from "./Particles";
import Pacer from "./Pacer";
import GateChristmas from "./GateChristmas";
import Sky from "./Sky";
import Shafts from "./Shafts";
import BendSigns from "./BendSigns";
import Billboards from "./Billboards";
import Director from "./Director";
import Quality from "./Quality";
import PerfProbe from "./PerfProbe";
import Warmup from "./Warmup";
import ShowIn, { FOREST_ACTS } from "./ShowIn";
import Elephant from "./Elephant";
import Checkpost from "./Checkpost";
import type { Tier } from "@/hooks/useCapability";
import PlayerCar from "../drive/PlayerCar";
import OnFoot from "@/components/drive/OnFoot";
import Reactions from "@/components/drive/Reactions";
import ParkedCar from "@/components/drive/ParkedCar";
import DriveFx from "../drive/DriveFx";
import RearMirror from "../drive/RearMirror";
import RemoteCars from "../drive/RemoteCars";
import Coins from "../drive/Coins";
import Snapshot from "../drive/Snapshot";
import TeaStall from "../drive/TeaStall";
import Jobs from "../drive/Jobs";
import Checkposts from "../drive/Checkposts";
import ForestPosts from "../drive/ForestPosts";
import LiveSky from "./LiveSky";
import Festive from "./Festive";
import Fireworks from "./Fireworks";
import { subscribeXmas, xmasOn } from "@/lib/christmas";
import Underglow from "../drive/Underglow";
import Stops from "./Stops";
import StopCrowds from "./StopCrowds";
import Streets from "./Streets";
import TownLife from "./TownLife";
import StreetTraffic from "./StreetTraffic";
import Vista from "../drive/Vista";
import TyreSmoke from "@/components/drive/TyreSmoke";
// filming only (?film=<car>): a new garage car in place of yours, for reels
const FilmCar = lazy(() => import("@/components/drive/FilmCar"));
// Christmas Night (lib/christmas): Bathery dressed for it, loaded only when it's picked
const ChristmasBathery = lazy(() => import("./ChristmasBathery"));
import { net } from "@/lib/net";
import { useBorrow, useChoice } from "@/lib/choice";
import { carOf } from "@/data/cars";
import { loadVehicle } from "@/lib/vehicleAssets";
import { loadCast } from "@/lib/people";

patchAtmosphere(); // before any material compiles

/* Fetched once, on first import of the scene chunk. Without the heightmap everything stays procedural;
 * without the road the real terrain gets the procedural road. The forest road (Acts 7–8, far down the story; drive
 * mode ends at Lakkidi) is fetched separately once the title screen is ready, so it isn't in the first download. */
let terrainReady: Promise<void> | null = null;
const loadTerrain = () =>
  (terrainReady ??= Promise.all([
    loadHeightmap(),
    loadHeightmap("/terrain/plateau").catch((err) => void console.warn("Plateau terrain unavailable:", err)),
    loadRoad().catch((err) => void console.warn("Road unavailable, using the procedural road:", err)),
    loadTowns(),
  ])
    .then(([hm, plateau, road, towns]) => {
      setTowns(towns);
      const tiles = [{ ...hm, region: "churam" }, ...(plateau ? [{ ...plateau, region: "plateau" }] : [])];
      setHeightmaps(tiles, road ?? null, null);
      scrollState.bends = bendTs();
      scrollState.arch = archT();
      scrollState.churamEnd = churamEndT();
      scrollState.places = placesT();
    })
    .catch((err) => console.warn("Heightmap unavailable, using procedural terrain:", err)));

let forestReady: Promise<boolean> | null = null;
const loadForest = () =>
  (forestReady ??= Promise.all([loadHeightmap("/terrain/forest"), loadRoad("/terrain/forest-road.json")])
    .then(([hm, rd]) => { addForest({ ...hm, region: "forest" }, rd); return true; })
    .catch((err) => { console.warn("Forest terrain unavailable:", err); return false; }));

/** `mode`: "story" (the scroll-driven page) or "drive" (/drive: you drive the bus; components/drive). */
export default function Scene({ tier, mode = "story" }: { tier: Tier; mode?: "story" | "drive" }) {
  const small = tier === "lite", weak = small && device().weak; // (a budget phone: lighter scenery from the start, lowest quality first: lib/device)
  return (
    <Canvas
      dpr={small ? [1, LITE_MAX_DPR] : [1, 2]}
      frameloop={small ? "never" : "always"} // (phones: Pacer draws at most ~60 frames a second)
      camera={{ fov: 60, near: 0.02, far: 400 }}
      gl={{ antialias: true, powerPreference: "high-performance" }} // MSAA is cheap on phone (tile) GPUs and removes the jagged edges
      shadows={small ? false : "soft"}
      onCreated={({ gl }) => { gl.toneMappingExposure = 1.0; gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; }} // (checking each shader waits for it to compile: seconds at load on phones)
      // desktop: a light grade — richer greens, a touch more contrast (a CSS filter: no extra render pass; phones skip it)
      style={{ position: "fixed", inset: 0, zIndex: 0, filter: small ? undefined : "saturate(1.12) contrast(1.05)" }}
    >
      {small && <Pacer />}
      <Suspense fallback={null}>
        <World small={small} weak={weak} mode={mode} />
      </Suspense>
    </Canvas>
  );
}

/** Everything that samples the ground. Renders once the heightmap has loaded (or failed). */
function World({ small, weak, mode }: { small: boolean; weak: boolean; mode: "story" | "drive" }) {
  use(loadTerrain());
  const own = useChoice(), borrowed = useBorrow();
  // what you're driving: your own, or one you've waved down (OnFoot), driven by your own driver
  const choice = borrowed ? { ...borrowed, driver: own.driver } : own;
  // drive mode: your car and driver start downloading now, with the ground in, ahead of the scenery's models — they're
  // what the title screen shows, and Start waits for them (PlayerCar picks up the same requests)
  useMemo(() => { if (mode === "drive") { void loadVehicle(carOf(own.car).file).catch(() => {}); void loadCast(own.driver).catch(() => {}); } }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const curve = useMemo(() => buildRoadCurve(), []);
  useMemo(() => {
    const screens = setPace(turnProfile(curve), curve.getLength(), scrollState.arch, churamEndT());
    if (process.env.NODE_ENV !== "production") console.info("[drive] screens per act", screens);
    // tea estates: north of the gateway, outside the towns (before anything that places plants or reads the estates)
    setEstateFrame(curve.getPointAt(archT()).z, townCircles(curve));
    scrollState.roadMetres = curve.getLength() * 10;
  }, [curve]);
  // the forest road arrives after the first screen is ready (story only, or drive mode started on it with ?at=bathery
  // etc.: lib/drive forestStart): then it mounts like everything else
  const [forestIn, setForestIn] = useState(false);
  // drive mode: which road you're on (the traffic runs on that one)
  const [leg, setLeg] = useState(0);
  const xmasNow = useSyncExternalStore(subscribeXmas, xmasOn, () => false) && mode === "drive";
  useEffect(() => { if (mode !== "drive") return; const id = window.setInterval(() => setLeg(game.leg), 400); return () => clearInterval(id); }, [mode]);
  useEffect(() => {
    // (drive mode otherwise once you ask to drive on from Kalpetta: lib/drive forestAsk)
    let raf = 0, live = true, poll = 0;
    const wait = () => { if (loading.ready) void loadForest().then((ok) => { if (live && ok) setForestIn(true); }); else raf = requestAnimationFrame(wait); };
    if (mode === "story" || forestStart()) wait();
    else poll = window.setInterval(() => { if (forestAsk.want) { clearInterval(poll); wait(); } }, 300);
    return () => { live = false; cancelAnimationFrame(raf); clearInterval(poll); };
  }, [mode]);
  const forest = useMemo(() => {
    if (!forestIn) return null;
    const f = forestRoad();
    if (f) {
      estateUniforms.uForestX.value = Math.min(f.curve.getPointAt(0).x, f.curve.getPointAt(1).x) - 40;
      const screens = setForestPace(turnProfile(f.curve, 2000, 1), f.curve.getLength(), f.muthanga);
      if (process.env.NODE_ENV !== "production") console.info("[drive] forest screens", screens);
    }
    return f;
  }, [forestIn]);
  const sunRef = useRef<DirectionalLight | null>(null);
  const mistRef = useRef<Points | null>(null);
  const fliesRef = useRef<Points | null>(null);
  // each heightmap tile at full resolution on every tier: at half, the road cut smears and the camera ends up in the bank
  const grids = terrainGrids();
  // road surface segments: ~1.7 m apart (3.3 m on lite), fine enough that the painted lines stay smooth round hairpins
  const detail = Math.round(curve.getLength() * (small ? 3 : 6));
  return (
    <>
      <Lighting sunRef={sunRef} shadows={!small} />
      <Sky />
      <ShowIn acts={FOREST_ACTS} not>
      {/* (phones: half the samples each way, a quarter of the triangles: the full tiles were ~520k triangles, a third of the frame) */}
      {grids.length ? grids.filter((g) => g.region !== "forest").map((g) => <Terrain key={g.index} tile={g.index} segments={small ? Math.round((g.size - 1) / 2) : g.size - 1} />) : <Terrain segments={small ? 96 : 160} />}
      <RoadBand curve={curve} spacing={small ? 0.8 : 0.4} />
      <Road curve={curve} detail={detail} small={small} />
      {!(mode === "drive" && leg === 1 && forest) && <Suspense fallback={null}><Traffic key="churam" curve={curve} small={small} /></Suspense>}{/* (on the forest road, its own: below) */}
      {stage.scene === "rockfall" && <Suspense fallback={null}><Rockfall curve={curve} /></Suspense>}
      <RetainingWalls curve={curve} />
      <Creepers curve={curve} density={small ? (weak ? 0.3 : 0.5) : 1} />
      <Later><Waterfalls curve={curve} /></Later>{/* (seconds of building on a phone: after the start screen is up) */}
      <Later><RoadStreams curve={curve} small={small} /></Later>
      <Suspense fallback={null}><Monkeys curve={curve} /></Suspense>
      <Pedestrians curve={curve} small={small} />
      <Vegetation curve={curve} density={small ? (weak ? 0.3 : 0.45) : 1} alphaToCoverage={!small} tile={small ? 320 : undefined} />
      <Suspense fallback={null}><Props curve={curve} density={small ? (weak ? 0.25 : 0.4) : 1} /></Suspense>
      <Gateway curve={curve} />
      <Town curve={curve} />
      <Streets curve={curve} />
      <TownLife curve={curve} small={small} />
      <StreetTraffic curve={curve} small={small} />
      <TeaHedges curve={curve} density={small ? (weak ? 0.3 : 0.5) : 1} />
      <BendSigns curve={curve} />
      <Billboards curve={curve} />
      {mode === "drive" && <Festive curve={curve} />}
      {mode === "drive" && <GateChristmas curve={curve} />}
      <Shafts curve={curve} count={small ? (weak ? 8 : 20) : 40} />
      </ShowIn>
      {forest && (
        <ShowIn acts={FOREST_ACTS} defer>
          {grids.filter((g) => g.region === "forest").map((g) => <Terrain key={g.index} tile={g.index} segments={small ? Math.round((g.size - 1) / 2) : g.size - 1} />)}
          <RoadBand curve={forest.curve} spacing={small ? 0.8 : 0.4} />
          <Road curve={forest.curve} detail={Math.round(forest.curve.getLength() * (small ? 2 : 4))} kind="forest" />
          <Vegetation curve={forest.curve} density={small ? (weak ? 0.3 : 0.45) : 1} alphaToCoverage={!small} kind="forest" tile={small ? 320 : undefined} />
          <Suspense fallback={null}><Props curve={forest.curve} density={small ? 0.4 : 1} towns={false} /></Suspense>
          <Town curve={forest.curve} />
          <Streets curve={forest.curve} />
          <TownLife curve={forest.curve} small={small} xmas={xmasNow} />
          {xmasNow && <Suspense fallback={null}><ChristmasBathery curve={forest.curve} /></Suspense>}
          <StreetTraffic curve={forest.curve} small={small} />
          {mode === "drive" && leg === 1 && <Suspense fallback={null}><Traffic key="forest" curve={forest.curve} small={small} leg={1} /></Suspense>}
          {mode === "drive" && <Jobs curve={forest.curve} />}
          {mode === "drive" && <ForestPosts curve={forest.curve} small={small} />}
          <Shafts curve={forest.curve} count={small ? 40 : 90} />
          <Elephant curve={forest.curve} />
          <Checkpost curve={forest.curve} />
        </ShowIn>
      )}
      <Particles mistRef={mistRef} fliesRef={fliesRef} small={small} />
      <ValleyClouds count={small ? (weak ? 40 : 80) : 160} />
      <Rain count={small ? (weak ? 2500 : 5000) : 9000} />
      {mode === "drive" && <LiveSky />}
      {mode === "drive" && <Fireworks />}
      {mode === "drive" && <Animals curve={curve} forest={forest?.curve ?? null} />}
      {mode === "drive" && <Suspense fallback={null}><PlayerCar key={`${choice.car}:${choice.colour}:${choice.paintHex ?? ""}:${choice.passenger ?? ""}`} curve={curve} forest={forest?.curve ?? null} choice={choice} /></Suspense>}
      {mode === "drive" && <OnFoot curve={curve} forest={forest?.curve ?? null} driver={choice.driver} />}
      {mode === "drive" && <Reactions churam={curve} forest={forest?.curve ?? null} />}
      {mode === "drive" && stage.film && <Suspense fallback={null}><FilmCar id={stage.film} /></Suspense>}
      {mode === "drive" && borrowed && <Suspense fallback={null}><ParkedCar choice={own} /></Suspense>}
      {mode === "drive" && <Coins curve={curve} />}
      {mode === "drive" && <Snapshot />}
      {mode === "drive" && <TeaStall curve={curve} />}
      {mode === "drive" && <Jobs curve={curve} />}
      {mode === "drive" && <Checkposts curve={curve} />}
      {mode === "drive" && <Underglow />}
      {mode === "drive" && <Stops curve={curve} />}
      {mode === "drive" && <StopCrowds curve={curve} small={small} />}
      {mode === "drive" && <Vista curve={curve} />}
      {mode === "drive" && <TyreSmoke />}
      {mode === "drive" && <DriveFx post={!small} />}
      {mode === "drive" && <RearMirror />}
      {mode === "drive" && net.enabled && <Suspense fallback={null}><RemoteCars curve={curve} small={small} /></Suspense>}
      <Director curve={curve} forest={forest?.curve ?? null} sunRef={sunRef} mistRef={mistRef} fliesRef={fliesRef} />
      <Quality start={small ? (weak ? WEAK_START : 3) : 0} lite={small} /> {/* (phones start a step lower and climb if smooth: a weak one never begins stuck) */}
      <PerfProbe />
      <Warmup needs={mode === "drive" ? ["player-car"] : []} /> {/* (not the traffic: it loads in the background, lib/vehicleAssets) */}
      {process.env.NODE_ENV !== "production" && <WeatherDebug />}
    </>
  );
}

/** Degrees the road's heading turns over each of `steps` from t = 0 to ROUTE.end, from tangents averaged over ±8 units
 * (a driver's line, not every wobble in the mapped centre line). Feeds the climb's pace in lib/drive.ts. */
function turnProfile(curve: CatmullRomCurve3, steps = 4000, span = ROUTE.end) {
  const L = curve.getLength(), yaw = (t: number) => {
    let x = 0, z = 0;
    for (let k = -4; k <= 4; k++) { const g = curve.getTangentAt(Math.min(0.999, Math.max(0, t + (k / 4) * (DRIVER_LINE / L)))); x += g.x; z += g.z; }
    return Math.atan2(x, z);
  };
  const out = new Float32Array(steps);
  let prev = yaw(0);
  for (let i = 0; i < steps; i++) {
    const y = yaw(((i + 1) / steps) * span);
    out[i] = (Math.abs(Math.atan2(Math.sin(y - prev), Math.cos(y - prev))) * 180) / Math.PI;
    prev = y;
  }
  return out;
}

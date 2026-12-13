"use client";
/**
 * Christmas at the Lakkidi gate (only in the Christmas season: lib/festival): Christmas Papa on each side of the road,
 * waving everyone into Wayanad, coloured smoke (red, green, gold) curling up beside the stones, and fairy
 * lights along the beam under WELCOME TO WAYANAD. Placed in the gate's own frame (components/scene/Gateway: metres,
 * x across the road with the driver's left +x, z along it, oncoming traffic at −z), then scaled into the scene.
 * The smoke moves entirely in its shader (each puff's age from the time and its own phase): no work per frame on the
 * CPU beyond three uniforms. Two Papas (baked to a few meshes, arms apart), one Points draw for the smoke, one for the lights.
 */
import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Group, Matrix4, NormalBlending, Points, ShaderMaterial, Vector3 } from "three";
import { archT } from "@/lib/terrain";
import { festival } from "@/lib/festival";
import { nightness } from "@/lib/theme";
import { bake } from "./stopKit";
import { STAR_COLOURS, christmasPapa, fairyLights, pushCol } from "./christmasKit";

const PAPA_SCALE = 1.15;
/** Where each Papa stands (gate metres): on the shoulder just before the stones, facing the oncoming drivers. */
const PAPAS = [{ x: 5.0, z: -3.2, phase: 0 }, { x: -5.0, z: -2.6, phase: 1.9 }];
/** The smoke: one colour per column so each stays clear (mixed, they muddy to brown), between the pillars and the kiosks and beyond the kiosks
 * (Gateway: pillars ~6.5–8.4 m out, kiosks ~12.6–15.8 m) so the gate stays in view: red, green and gold on each side. */
const EMITTERS = [
  { x: 10.4, z: -3.2, c: 0xe0233d }, { x: 17.6, z: -1.0, c: 0x1fa84f }, { x: 17.2, z: -4.6, c: 0xf2c14e },
  { x: -10.4, z: -2.8, c: 0x1fa84f }, { x: -17.6, z: -0.6, c: 0xe0233d }, { x: -17.2, z: -4.2, c: 0xf2c14e },
];
const PUFFS = 26;      // per emitter
const LIFE = 6.5;      // s a puff lives

function puffTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.45, "rgba(255,255,255,.55)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64); return new CanvasTexture(c);
}

function smoke(toWorld: Matrix4) {
  const pos: number[] = [], col: number[] = [], seed: number[] = [], v = new Vector3();
  EMITTERS.forEach((e, ei) => {
    for (let i = 0; i < PUFFS; i++) {
      v.set(e.x, 0.2, e.z).applyMatrix4(toWorld); pos.push(v.x, v.y, v.z);
      pushCol(col, e.c);
      seed.push(i / PUFFS + ei * 0.137, Math.sin(ei * 91.7 + i * 12.9898) * 0.5 + 0.5);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("aCol", new BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute("aSeed", new BufferAttribute(new Float32Array(seed), 2));
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uLife: { value: LIFE }, uMap: { value: puffTexture() }, uNight: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aCol; attribute vec2 aSeed;
      uniform float uTime, uScale, uLife;
      varying vec3 vCol; varying float vA;
      void main() {
        float life = fract(uTime / uLife + aSeed.x);
        float a = aSeed.y * 6.2831 + aSeed.x * 17.0;
        // up ~0.9 units (9 m), spreading and drifting with a little breeze, curling as it goes
        vec3 p = position + vec3(cos(a + life * 3.0) * 0.1 * life + life * 0.12, life * life * 0.3 + life * 0.75, sin(a + life * 2.4) * 0.1 * life);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        vA = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.5, 1.0, life)) * 0.7 * clamp(1.4 - d / 40.0, 0.0, 1.0);
        vCol = aCol;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.09 + 0.42 * life) * uScale / max(d, 0.05), 1.0, 300.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uNight;
      varying vec3 vCol; varying float vA;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * (0.9 + 0.5 * uNight), a);
      }`,
    transparent: true, depthWrite: false, blending: NormalBlending,
  });
  const points = new Points(geo, mat); points.frustumCulled = false; points.name = "gate-smoke"; points.renderOrder = 2;
  return { points, mat };
}

export default function GateChristmas({ curve }: { curve: CatmullRomCurve3 }) {
  const { size, viewport } = useThree();
  const built = useMemo(() => {
    const fest = festival();
    if (!fest || !fest.id.startsWith("christmas")) return null;
    const t = archT(), p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    // the gate's frame, exactly as Gateway places it (metres → scene units)
    const frame = new Group(); frame.position.set(p.x, p.y - 0.6, p.z); frame.rotation.y = Math.atan2(tan.x, tan.z); frame.scale.setScalar(0.1);
    frame.updateMatrixWorld(true);
    const toWorld = frame.matrixWorld.clone(), root = new Group(); root.name = "gate-christmas";

    const papas: { holder: Group; arm: Group; phase: number }[] = [];
    const v = new Vector3();
    for (const s of PAPAS) {
      const papa = christmasPapa(), holder = new Group();
      v.set(s.x, 0, s.z).applyMatrix4(toWorld); holder.position.copy(v); holder.rotation.y = frame.rotation.y; holder.scale.setScalar(PAPA_SCALE);
      papa.body.remove(papa.arm); holder.add(bake(papa.body)); const armHolder = new Group(); armHolder.add(papa.arm); holder.add(armHolder);
      root.add(holder); papas.push({ holder, arm: papa.arm, phase: s.phase });
    }

    const fog = smoke(toWorld); root.add(fog.points);

    // fairy lights along the beam's underside and down its front edges, the season's colours in turn
    const lp: number[] = [], lc: number[] = [];
    for (let x = -6.3, i = 0; x <= 6.3; x += 0.45, i++) {
      for (const y of [4.82, 6.66]) { v.set(x, y, -0.45).applyMatrix4(toWorld); lp.push(v.x, v.y, v.z); pushCol(lc, STAR_COLOURS[(i + (y > 6 ? 2 : 0)) % STAR_COLOURS.length], 1.2); }
    }
    const lights = fairyLights(lp, lc, 0.03, { twinkle: 0.55, far: 40 });
    lights.points.name = "gate-fairy-lights"; root.add(lights.points);

    return { root, papas, fog: fog.mat, lights: lights.mat };
  }, [curve]);

  useFrame(({ clock }) => {
    if (!built) return;
    const t = clock.elapsedTime, n = nightness(), scale = (size.height * viewport.dpr) / 2;
    built.fog.uniforms.uTime.value = t; built.fog.uniforms.uScale.value = scale; built.fog.uniforms.uNight.value = n;
    const L = built.lights.uniforms; L.uTime.value = t; L.uScale.value = scale; L.uBright.value = 0.8 + 0.4 * n;
    for (const p of built.papas) {
      p.holder.children[0].rotation.z = 0.05 * Math.sin(t * 2.2 + p.phase);
      p.arm.rotation.z = -0.55 + 0.45 * Math.sin(t * 5 + p.phase);
    }
  });

  return built ? <primitive object={built.root} /> : null;
}

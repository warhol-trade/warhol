"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BananaArt } from "./BananaArt";
import { DEFAULT_VIBE, vibeById, type BananaShape, type BananaVibe } from "@/lib/banana-vibes";

/**
 * The banana, in the round, standing upright and turning on its own axis
 * like a piece on a turntable. Built in code, no model file: a tapered tube
 * swept along a bent spine with five soft ridges, a stem on top, a dark tip.
 *
 * Three layers that combine into the vibes:
 *  real    warm gold, waxy clearcoat, studio light, pink rim
 *  holo    a projection: translucent shell with a bright fresnel edge, fine
 *          scanlines, drifting interference bands, and a low projector flicker
 *  glitch  bursts where slices tear sideways and red/cyan ghosts split off
 *  pulse   the real fruit turns fully into the projection in short bursts,
 *          glitch-style timing, then turns back
 *  cycle   the sequence: real, then fully projection, then the projection
 *          tears in a glitch, then it snaps back to real. repeat.
 *
 * A finger on it takes the turn over: drag and it goes where you put it,
 * and it carries on from there when you let go.
 *
 * Still under prefers-reduced-motion; the flat mark when WebGL is missing.
 */
export function Banana3D({
  vibe = DEFAULT_VIBE,
  shape = "classic",
  light = false,
  onBurst,
  className = "",
}: {
  vibe?: BananaVibe;
  shape?: BananaShape;
  /** on a white stage: the projection and ghosts blend normally, since
      additive light is invisible on white */
  light?: boolean;
  /** called the moment a tear starts, so the screen can make a noise of it */
  onBurst?: () => void;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(false);

  const burstRef = useRef(onBurst);
  useEffect(() => {
    burstRef.current = onBurst;
  }, [onBurst]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const burst = () => burstRef.current?.();
    const mode = vibeById(vibe);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      // no WebGL: swap to the flat mark on the next frame
      const id = requestAnimationFrame(() => setFlat(true));
      return () => cancelAnimationFrame(id);
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = mode.pop ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    Object.assign(renderer.domElement.style, { width: "100%", height: "100%", display: "block" });

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.6, 11);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = mode.real ? 0.35 : 0;

    const key = new THREE.DirectionalLight(0xfff1cc, 2.2);
    key.position.set(-4, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xef5da2, 1.6);
    rim.position.set(5, 2, -4);
    scene.add(rim);
    scene.add(new THREE.HemisphereLight(0xdcc7ff, 0x1a1020, 0.6));

    // ---- geometry ------------------------------------------------------
    // Two bodies share everything else. "classic": an upright fruit with a
    // gentle bow. "logo": the mark itself, traced from mark-light.svg and
    // swept into the round, cream highlight and all.
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    if (shape === "logo") {
      // ---- geometry: the mark itself, in the round ---------------------
      // Traced from public/brand/mark-light.svg: centreline radius and half
      // thickness for every 2 degrees of the arc the body curves around.
      const PROFILE: [number, number, number][] = [
        [-38, 1.815, 0.161], [-36, 1.812, 0.185], [-34, 1.804, 0.204], [-32, 1.85, 0.232],
        [-30, 1.909, 0.268], [-28, 1.943, 0.289], [-26, 1.934, 0.271], [-24, 1.925, 0.255],
        [-22, 1.924, 0.252], [-20, 1.926, 0.254], [-18, 1.928, 0.258], [-16, 1.93, 0.263],
        [-14, 1.932, 0.271], [-12, 1.937, 0.282], [-10, 1.959, 0.312], [-8, 1.996, 0.355],
        [-6, 2.033, 0.4], [-4, 2.062, 0.436], [-2, 2.085, 0.469], [0, 2.107, 0.497],
        [2, 2.126, 0.523], [4, 2.144, 0.545], [6, 2.159, 0.564], [8, 2.172, 0.584],
        [10, 2.183, 0.599], [12, 2.192, 0.612], [14, 2.199, 0.622], [16, 2.204, 0.631],
        [18, 2.209, 0.639], [20, 2.213, 0.646], [22, 2.218, 0.651], [24, 2.221, 0.656],
        [26, 2.223, 0.661], [28, 2.226, 0.664], [30, 2.228, 0.668], [32, 2.231, 0.67],
        [34, 2.233, 0.672], [36, 2.233, 0.674], [38, 2.234, 0.674], [40, 2.234, 0.674],
        [42, 2.235, 0.673], [44, 2.235, 0.671], [46, 2.235, 0.669], [48, 2.234, 0.667],
        [50, 2.235, 0.664], [52, 2.233, 0.662], [54, 2.231, 0.658], [56, 2.23, 0.655],
        [58, 2.228, 0.65], [60, 2.226, 0.644], [62, 2.224, 0.638], [64, 2.223, 0.632],
        [66, 2.221, 0.625], [68, 2.218, 0.617], [70, 2.214, 0.609], [72, 2.211, 0.6],
        [74, 2.207, 0.59], [76, 2.202, 0.579], [78, 2.198, 0.567], [80, 2.191, 0.555],
        [82, 2.186, 0.542], [84, 2.178, 0.528], [86, 2.169, 0.513], [88, 2.161, 0.497],
        [90, 2.151, 0.48], [92, 2.139, 0.464], [94, 2.124, 0.448], [96, 2.107, 0.431],
        [98, 2.091, 0.413], [100, 2.075, 0.393], [102, 2.06, 0.37], [104, 2.049, 0.344],
        [106, 2.042, 0.316], [108, 2.04, 0.289], [110, 2.042, 0.258], [112, 2.049, 0.224],
        [114, 2.05, 0.189], [116, 2.031, 0.135],
      ];
      const trace: [number, number, number][] = [[-40, 1.8, 0.03], ...PROFILE, [117.5, 2.02, 0.03]];
      const centres = trace
        .filter((_, i) => i % 4 === 0 || i === trace.length - 1)
        .map(([deg, m]) => {
          const th = (deg * Math.PI) / 180;
          return new THREE.Vector3(m * Math.cos(th), -m * Math.sin(th), 0);
        });
      const spine = new THREE.CatmullRomCurve3(centres, false, "centripetal");
      const SEG = 180;
      const RAD = 28;
      const gold = new THREE.Color("#c39b3a");
      const sunlit = new THREE.Color("#dcb65a");
      const terracotta = new THREE.Color("#c56b4f");
      const cream = new THREE.Color("#efeae0");
      const endc = new THREE.Color("#3e2a0c");
      const tmp = new THREE.Color();
      const frames = spine.computeFrenetFrames(SEG, false);
      const radiusAt = (t: number) => {
        const f = t * (trace.length - 1);
        const i = Math.min(trace.length - 2, Math.floor(f));
        const k = f - i;
        return trace[i][2] * (1 - k) + trace[i + 1][2] * k;
      };
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        const p = spine.getPointAt(t);
        const N = frames.normals[i];
        const B = frames.binormals[i];
        const r = radiusAt(t);
        const endMix = Math.max(0, 1 - t / 0.05, (t - 0.97) / 0.03);
        // the mark's cream highlight runs along the inner curve of the body
        const inBody = t > 0.22 && t < 0.93;
        for (let j = 0; j <= RAD; j++) {
          const a = (j / RAD) * Math.PI * 2;
          const ridge = 1 + 0.07 * Math.cos(5 * a);
          const ca = Math.cos(a) * ridge;
          const sa = Math.sin(a) * ridge * 0.9;
          const nx = ca * N.x + sa * B.x;
          const ny = ca * N.y + sa * B.y;
          const nz = ca * N.z + sa * B.z;
          pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
          nor.push(nx, ny, nz);
          const up = 0.5 + 0.5 * ny;
          tmp.copy(terracotta).lerp(gold, Math.min(1, up * 2.6)).lerp(sunlit, Math.max(0, up - 0.65) * 1.4);
          // highlight: a narrow band facing the arc centre (N points there),
          // fading out toward the stem and the tip like the logo's stroke
          // one stroke, along the inner curve, the way the mark draws it
          const inner = Math.max(0, 1 - Math.abs(((a + Math.PI) % (Math.PI * 2)) - Math.PI) / 0.28);
          const fade = inBody ? Math.sin(((t - 0.22) / 0.71) * Math.PI) : 0;
          tmp.lerp(cream, Math.min(1, inner * fade * 1.3));
          tmp.lerp(endc, Math.min(1, endMix * 1.2));
          col.push(tmp.r, tmp.g, tmp.b);
        }
      }
      for (let i = 0; i < SEG; i++) {
        for (let j = 0; j < RAD; j++) {
          const a = i * (RAD + 1) + j;
          const b = a + RAD + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    } else {
      // ---- geometry: upright, stem at the top, bowing out to the right ---
      const spine = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.6, 2.3, 0),
        new THREE.Vector3(0.4, 1.35, 0),
        new THREE.Vector3(0.82, 0, 0),
        new THREE.Vector3(0.4, -1.35, 0),
        new THREE.Vector3(-0.6, -2.3, 0),
      ]);
      const SEG = 160;
      const RAD = 28;
      const gold = new THREE.Color("#f5c518");
      const ripe = new THREE.Color("#c9900a");
      const endc = new THREE.Color("#3e2a0c");
      const tmp = new THREE.Color();
      const frames = spine.computeFrenetFrames(SEG, false);
      const radiusAt = (t: number) => {
        const body = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.04) / 0.92))), 0.55) * 0.62;
        const stem = t < 0.07 ? 0.14 : 0;
        return Math.max(body, stem, 0.02);
      };
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        const p = spine.getPointAt(t);
        const N = frames.normals[i];
        const B = frames.binormals[i];
        const r = radiusAt(t);
        const endMix = Math.max(0, 1 - t / 0.1, (t - 0.95) / 0.05);
        for (let j = 0; j <= RAD; j++) {
          const a = (j / RAD) * Math.PI * 2;
          const ridge = 1 + 0.11 * Math.cos(5 * a);
          const rr = r * ridge;
          const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
          const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
          const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
          pos.push(p.x + nx * rr, p.y + ny * rr, p.z + nz * rr);
          nor.push(nx, ny, nz);
          const sun = 0.5 + 0.5 * nx;
          tmp.copy(ripe).lerp(gold, sun).lerp(endc, Math.min(1, endMix * 1.2));
          col.push(tmp.r, tmp.g, tmp.b);
        }
      }
      for (let i = 0; i < SEG; i++) {
        for (let j = 0; j < RAD; j++) {
          const a = i * (RAD + 1) + j;
          const b = a + RAD + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.center();

    const rig = new THREE.Group();
    scene.add(rig);
    const disposables: { dispose(): void }[] = [geo];
    // over the real fruit the projection is a thin veil, not a light source
    const uniforms = {
      uTime: { value: 0 },
      uBurst: { value: 0 },
      uSeed: { value: 0 },
      uVeil: { value: mode.pulse || mode.cycle ? 1 : mode.real ? 0.38 : 1 },
      uLight: { value: light ? 1 : 0 },
      // how much of the projection is showing right now (pulse mode fades it in and out)
      uHolo: { value: mode.pulse || mode.cycle ? 0 : 1 },
    };

    // the tear: whole horizontal bands shove sideways during a burst
    const glitchVertexGLSL = `
      uniform float uBurst; uniform float uSeed;
      float bandHash(float n) { return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453); }
      vec3 tear(vec3 p) {
        float band = floor((p.y + 2.5) * 5.0);
        float h = bandHash(band);
        if (uBurst > 0.0 && h > 0.72) {
          p.x += (h - 0.86) * 2.4 * uBurst;
          p.z += (bandHash(band + 9.0) - 0.5) * 0.4 * uBurst;
        }
        return p;
      }`;

    // ---- pop: cel shading, the way a screen print would show it --------
    if (mode.pop) {
      // this body is wound inside out, so its normals point in: the lit side
      // is the back side, and the line pushes out along the reversed normal
      const celMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { uDpr: { value: renderer.getPixelRatio() } },
        vertexShader: `
          attribute vec3 color; varying vec3 vN; varying vec3 vC; varying float vY;
          void main() { vN = -normalize(normalMatrix * normal); vC = color; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uDpr; varying vec3 vN; varying vec3 vC; varying float vY;
          void main() {
            // shaded from the viewer, so every side of the turn looks the same:
            // yellow face, a cream shine down the middle, orange toward the edges
            vec3 V = normalize(vec3(0.0, 0.25, 1.0));
            float d = abs(dot(normalize(vN), V));
            // only the very ends go black: the stem cap and the tip point
            float end = step(dot(vC, vec3(0.33)), 0.14);
            vec3 hi = vec3(1.0, 0.96, 0.62), base = vec3(1.0, 0.82, 0.15), shade = vec3(0.98, 0.6, 0.08);
            vec3 c = d > 0.8 ? hi : d > 0.38 ? base : shade;
            vec2 g = mat2(0.94, -0.34, 0.34, 0.94) * gl_FragCoord.xy / (7.0 * uDpr);
            float dotr = length(fract(g) - 0.5);
            if (d <= 0.38 && dotr < 0.24) c = vec3(0.9, 0.45, 0.02);
            if (d > 0.38 && d <= 0.5 && dotr < 0.15) c = vec3(0.98, 0.6, 0.08);
            c = mix(c, vec3(0.08), end);
            gl_FragColor = vec4(c, 1.0);
          }`,
      });
      // the black line: the same body, a touch bigger, inside out
      const inkMat = new THREE.ShaderMaterial({
        side: THREE.FrontSide,
        vertexShader: `void main() { vec3 p = position - normal * 0.07; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `void main() { gl_FragColor = vec4(0.08, 0.08, 0.08, 1.0); }`,
      });
      disposables.push(celMat, inkMat);
      rig.add(new THREE.Mesh(geo, inkMat));
      rig.add(new THREE.Mesh(geo, celMat));
    }

    // ---- real -----------------------------------------------------------
    let realMat: THREE.MeshPhysicalMaterial | null = null;
    if (mode.real) {
      const mat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.5,
        metalness: 0,
        clearcoat: 0.25,
        clearcoatRoughness: 0.55,
        sheen: 0.2,
        sheenColor: new THREE.Color("#fff3c4"),
      });
      disposables.push(mat);
      if (mode.pulse || mode.cycle) {
        // it has to be able to vanish while the projection takes over
        mat.transparent = true;
        mat.opacity = 1;
      }
      if (mode.glitch) {
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uBurst = uniforms.uBurst;
          shader.uniforms.uSeed = uniforms.uSeed;
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", `#include <common>\n${glitchVertexGLSL}`)
            .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = tear(transformed);");
        };
      }
      realMat = mat;
      rig.add(new THREE.Mesh(geo, mat));
    }

    // ---- holo -----------------------------------------------------------
    let holoShell: THREE.ShaderMaterial | null = null;
    if (mode.holo) {
      holoShell = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: `
          ${glitchVertexGLSL}
          varying vec3 vN; varying vec3 vV; varying float vY; varying float vLocalY;
          void main() {
            vec3 p = tear(position);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            vY = (modelMatrix * vec4(p, 1.0)).y;
            vLocalY = p.y;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform float uTime; uniform float uBurst; uniform float uVeil; uniform float uHolo; uniform float uLight;
          varying vec3 vN; varying vec3 vV; varying float vY; varying float vLocalY;
          float hash(float n) { return fract(sin(n) * 43758.5453); }
          void main() {
            float ndv = abs(dot(normalize(vN), normalize(vV)));
            float fres = pow(1.0 - ndv, 2.4);
            // fine scanlines, always running upward
            float scan = 0.55 + 0.45 * sin(vLocalY * 46.0 - uTime * 4.0);
            // two slow interference bands drifting through, different speeds
            float b1 = smoothstep(0.42, 0.0, abs(fract(vLocalY * 0.22 - uTime * 0.11) - 0.5));
            float b2 = smoothstep(0.3, 0.0, abs(fract(vLocalY * 0.5 + uTime * 0.07 + 0.3) - 0.5));
            // a little per-line noise, like a projector not quite steady
            float noise = 0.85 + 0.3 * hash(floor(vLocalY * 46.0) + floor(uTime * 24.0));
            // by day the projection is pink only, no yellow on paper
            vec3 gold = mix(vec3(1.0, 0.78, 0.28), vec3(0.78, 0.22, 0.52), uLight);
            vec3 pink = mix(vec3(0.96, 0.40, 0.66), vec3(0.93, 0.36, 0.64), uLight);
            vec3 ice = mix(vec3(0.75, 0.92, 1.0), vec3(0.45, 0.62, 0.85), uLight);
            vec3 c = mix(gold, pink, smoothstep(-2.2, 2.4, vLocalY));
            c = mix(c, ice, fres * 0.35);
            // on paper the projection needs a body, not just an edge
            float core = 0.05 + 0.10 * scan + uLight * (0.22 + 0.12 * scan);
            float a = core + fres * 0.9 + b1 * 0.22 + b2 * 0.12;
            a *= noise * uVeil * uHolo;
            gl_FragColor = vec4(c * (0.45 + fres * 1.1 + b1 * 0.35), a);
          }`,
      });
      disposables.push(holoShell);
      rig.add(new THREE.Mesh(geo, holoShell));

    }

    // ---- glitch ghosts -------------------------------------------------
    const ghosts: THREE.Mesh[] = [];
    if (mode.glitch) {
      for (const [hex, dx] of [
        ["#ff2d55", 0.22],
        ["#22e0ff", -0.22],
      ] as const) {
        const gm = new THREE.MeshBasicMaterial({
          color: new THREE.Color(hex),
          transparent: true,
          opacity: 0,
          blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
          depthWrite: false,
          wireframe: !mode.real || mode.cycle,
        });
        gm.onBeforeCompile = (shader) => {
          shader.uniforms.uBurst = uniforms.uBurst;
          shader.uniforms.uSeed = uniforms.uSeed;
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", `#include <common>\n${glitchVertexGLSL}`)
            .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = tear(transformed);");
        };
        disposables.push(gm);
        const ghost = new THREE.Mesh(geo, gm);
        ghost.userData.dx = dx;
        rig.add(ghost);
        ghosts.push(ghost);
      }
    }

    // ---- sizing ------------------------------------------------------
    const fit = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = w / h < 1.1 ? 11.5 : 10;
      camera.updateProjectionMatrix();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);

    // ---- motion ------------------------------------------------------
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const t0 = performance.now();
    // A finger on it takes the turn over: while you drag, the turntable
    // stops and the fruit goes where you put it; let go and it carries on
    // from there rather than snapping back. So the turn is counted up in
    // its own clock, not read off the wall clock.
    let turned = 0;
    let lastNow = t0;
    let held = false;
    let heldX = 0;
    let heldY = 0;
    let offsetYaw = 0;
    let offsetTilt = 0;
    let nextBurst = 1.2;
    let burstEnd = 0;
    let nextFlicker = 2;
    let flickerEnd = 0;
    let nextPulse = 1.6;
    let pulseEnd = 0;
    let cycleSeq: ("R" | "H" | "G")[] = ["R", "H", "G"];
    let cycleStep = 0;
    let cycleAt = 1.8;
    const tick = (now: number) => {
      const t = (now - t0) / 1000;
      uniforms.uTime.value = t;
      const arrive = still ? 1 : Math.min(1, t / 1.4);
      const e = 1 - Math.pow(1 - arrive, 3);
      rig.scale.setScalar((0.86 + 0.14 * e) * (shape === "logo" ? 1.32 : 1.12));
      // the turntable: around its own upright axis, with a slight lean.
      // the turn is not uniform: it lingers where the bow faces you (the
      // wide, good side) and hurries through the thin edge-on angles. It
      // stands still while a finger is on it, and the drag is added on top.
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      if (!held && !still) turned += dt * 0.95;
      const base = turned + (1 - e) * 1.2;
      rig.rotation.y = (still ? 0.3 : base - 0.42 * Math.sin(2 * base)) + offsetYaw;
      rig.rotation.z = shape === "logo" ? 0 : -0.08;
      rig.rotation.x = (shape === "logo" ? 0.12 : 0.16) + offsetTilt;
      rig.position.y = still ? 0 : Math.sin(t * 0.9) * 0.06;

      if (mode.holo && !still) {
        // the projector stutters now and then: a few frames dimmer
        if (t > nextFlicker) {
          flickerEnd = t + 0.04 + Math.random() * 0.08;
          nextFlicker = flickerEnd + 1.5 + Math.random() * 4;
        }
        const dim = t < flickerEnd ? 0.55 : 1;
        if (holoShell) holoShell.opacity = dim;
      }

      if (mode.pulse && !still) {
        if (t > nextPulse) {
          pulseEnd = t + 0.25 + Math.random() * 0.45;
          nextPulse = pulseEnd + 1.2 + Math.random() * 2.6;
        }
        // ramp in over 90ms, out over 160ms
        const target = t < pulseEnd ? 1 : 0;
        const rate = target > uniforms.uHolo.value ? 0.0167 / 0.09 : 0.0167 / 0.16;
        uniforms.uHolo.value += Math.sign(target - uniforms.uHolo.value) * Math.min(rate, Math.abs(target - uniforms.uHolo.value));
        // the solid fruit gives way as the projection comes up
        if (realMat) realMat.opacity = 1 - uniforms.uHolo.value;
      }

      if (mode.cycle && !still) {
        // a sequence of three states, mostly real -> projection -> tear,
        // but now and then shuffled: real -> tear -> projection, tear ->
        // projection -> real, and so on. each state keeps its own timing.
        if (t > cycleAt) {
          cycleStep += 1;
          if (cycleStep >= cycleSeq.length) {
            cycleStep = 0;
            const roll = Math.random();
            cycleSeq =
              roll < 0.55 ? ["R", "H", "G"]
              : roll < 0.68 ? ["R", "G", "H"]
              : roll < 0.8 ? ["G", "H", "R"]
              : roll < 0.9 ? ["H", "G", "R"]
              : ["R", "G", "R", "H"];
          }
          const state = cycleSeq[cycleStep];
          if (state === "R") cycleAt = t + 1.4 + Math.random() * 2.2;
          if (state === "H") cycleAt = t + 0.55 + Math.random() * 0.4;
          if (state === "G") {
            cycleAt = t + 0.14 + Math.random() * 0.16;
            uniforms.uSeed.value = Math.random() * 100;
            burst?.();
          }
        }
        const state = cycleSeq[cycleStep];
        // the projection shows during H, and stays up through a tear that
        // follows it; a tear straight out of real tears the real fruit
        const prev = cycleSeq[(cycleStep + cycleSeq.length - 1) % cycleSeq.length];
        const wantHolo = state === "H" || (state === "G" && prev === "H") ? 1 : 0;
        const rate = wantHolo > uniforms.uHolo.value ? 0.0167 / 0.12 : 0.0167 / 0.1;
        uniforms.uHolo.value += Math.sign(wantHolo - uniforms.uHolo.value) * Math.min(rate, Math.abs(wantHolo - uniforms.uHolo.value));
        if (realMat) realMat.opacity = 1 - uniforms.uHolo.value;
        const on = state === "G";
        uniforms.uBurst.value = on ? 1 : 0;
        rig.position.x = on ? (Math.random() - 0.5) * 0.12 : 0;
        const overHolo = uniforms.uHolo.value > 0.5;
        for (const ghost of ghosts) {
          const gm = ghost.material as THREE.MeshBasicMaterial;
          gm.wireframe = overHolo;
          gm.opacity = on ? (overHolo ? 0.35 : 0.55) : 0;
          ghost.position.x = on ? ghost.userData.dx * (0.6 + Math.random() * 0.8) : 0;
        }
      }

      if (mode.glitch && !mode.cycle && !still) {
        if (t > nextBurst) {
          burstEnd = t + 0.09 + Math.random() * 0.14;
          nextBurst = burstEnd + 0.5 + Math.random() * 1.6;
          uniforms.uSeed.value = Math.random() * 100;
        }
        const on = t < burstEnd;
        uniforms.uBurst.value = on ? 1 : 0;
        rig.position.x = on ? (Math.random() - 0.5) * 0.12 : 0;
        for (const ghost of ghosts) {
          (ghost.material as THREE.MeshBasicMaterial).opacity = on ? (mode.real ? 0.55 : 0.35) : 0;
          ghost.position.x = on ? ghost.userData.dx * (0.6 + Math.random() * 0.8) : 0;
        }
      }
      renderer.render(scene, camera);
      if (!still) raf = requestAnimationFrame(tick);
    };

    const canvas = renderer.domElement;
    const down = (ev: PointerEvent) => {
      held = true;
      heldX = ev.clientX;
      heldY = ev.clientY;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {}
      canvas.style.cursor = "grabbing";
    };
    const move = (ev: PointerEvent) => {
      if (!held) return;
      offsetYaw += (ev.clientX - heldX) * 0.01;
      // the lean has a stop either side, so it can never end up on its head
      offsetTilt = Math.max(-0.45, Math.min(0.45, offsetTilt + (ev.clientY - heldY) * 0.004));
      heldX = ev.clientX;
      heldY = ev.clientY;
      // under reduced motion nothing is looping, so the drag paints its own
      // frames and the fruit still answers the hand
      if (still) raf = requestAnimationFrame(tick);
    };
    const up = (ev: PointerEvent) => {
      held = false;
      canvas.style.cursor = "grab";
      if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
    };
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      ro.disconnect();
      for (const d of disposables) d.dispose();
      pmrem.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [vibe, shape, light]);

  if (flat) {
    return (
      <div className={`${className} flex items-center justify-center`} aria-hidden="true">
        <BananaArt className="h-[86%] w-auto aspect-[953/1000]" />
      </div>
    );
  }
  return <div ref={host} className={className} aria-hidden="true" />;
}

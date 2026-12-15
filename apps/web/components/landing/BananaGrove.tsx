/**
 * Banana trees along the bottom of the footer, printed like an Andy Warhol screen print: flat colour,
 * black linework laid slightly off register, a different colour set on each tree, a halftone over the
 * leaves, and his yellow bananas hanging in bunches. Drawn once on the server from a fixed seed, so it
 * ships no script; each tree sways a little in CSS (.grove .t), still for reduced motion.
 */
const W = 1200;
const H = 300;

// colour sets, one per tree, in the spirit of the repeated, recoloured panels
const SETS = [
  { a: "#ff4fa0", b: "#ff9f1c", t: "#3ec8ff" },
  { a: "#7cf06a", b: "#2fd3c7", t: "#ff5fa2" },
  { a: "#34c6ff", b: "#8a6bff", t: "#ffd400" },
  { a: "#ff8a00", b: "#ff4fa0", t: "#7cf06a" },
  { a: "#b6ff3d", b: "#34c6ff", t: "#ff6a3d" },
  { a: "#c86bff", b: "#ff4fa0", t: "#ffd400" },
];

function grove(): string {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = (a: number, b: number) => a + rnd() * (b - a);
  const f = (n: number) => n.toFixed(1);
  const INK = "#141414";

  const defs = `<defs>
    <pattern id="gv-dots" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.05" fill="${INK}"/></pattern>
  </defs>`;

  /** A leaf: out from the crown along `ang`, bending down under gravity; returns its outline and midrib. */
  const leaf = (x0: number, y0: number, ang: number, len: number, wid: number, droop: number) => {
    const dx = Math.cos((ang * Math.PI) / 180), dy = Math.sin((ang * Math.PI) / 180);
    const at = (t: number) => [x0 + dx * len * t, y0 + dy * len * t + droop * len * t * t] as const;
    const N = 12, up: string[] = [], dn: string[] = [], mid: string[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, [px, py] = at(t), [qx, qy] = at(Math.min(1, t + 0.01)), [ox, oy] = at(Math.max(0, t - 0.01));
      let tx = qx - ox, ty = qy - oy;
      const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
      const w = wid * len * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.06)), 0.65) * (t < 0.08 ? t / 0.08 : 1);
      up.push(`${f(px - ty * w)},${f(py + tx * w)}`);
      dn.unshift(`${f(px + ty * w)},${f(py - tx * w)}`);
      if (i < N) mid.push(`${f(px)},${f(py)}`);
    }
    return { d: `M${up.join(" L")} L${dn.join(" L")}Z`, mid: `M${mid.join(" L")}` };
  };

  /** One of Warhol's bananas: a fat crescent pointing up, with a stalk end and a few freckles. */
  const banana = (x: number, y: number, s: number, rot: number) => {
    const g = `translate(${f(x)},${f(y)}) rotate(${f(rot)}) scale(${f(s)})`;
    const d = "M0,0 C-3.2,-4 -3.4,-11 -0.6,-16 C0.4,-17.4 1.6,-17.2 1.7,-16 C0.4,-11 0.9,-5.5 3.4,-1.6 C2.4,0.4 1,0.6 0,0Z";
    return {
      fill: `<path transform="${g}" d="${d}" fill="#ffd400"/>`,
      line: `<g transform="${g}"><path d="${d}" fill="none" stroke="${INK}" stroke-width="${f(1.1 / s)}" stroke-linejoin="round"/>` +
        `<path d="M-0.4,-16.2 l.5,-2.2" stroke="${INK}" stroke-width="${f(1.6 / s)}" stroke-linecap="round"/>` +
        `<circle cx="-1" cy="-7" r=".45" fill="${INK}"/><circle cx="0.2" cy="-10.5" r=".35" fill="${INK}"/><circle cx="1.4" cy="-3.4" r=".4" fill="${INK}"/></g>`,
    };
  };

  const tree = (x: number, h: number, s: number, set: (typeof SETS)[number], bunches: number) => {
    const lean = R(-18, 18), top = H - h, tx = x + lean, bend = R(-10, 10);
    const wb = 3 * s, wt = 2 * s;
    const trunk = `M${f(x - wb)},${H + 2} C${f(x - wb + bend)},${f(H - h * 0.45)} ${f(tx - wt)},${f(top + h * 0.25)} ${f(tx - wt)},${f(top)} L${f(tx + wt)},${f(top)} C${f(tx + wt)},${f(top + h * 0.25)} ${f(x + wb + bend)},${f(H - h * 0.45)} ${f(x + wb)},${H + 2}Z`;
    let fills = `<path d="${trunk}" fill="${set.t}"/>`, lines = `<path d="${trunk}" fill="none" stroke="${INK}" stroke-width="1.4"/>`;
    const n = 6 + Math.floor(rnd() * 2), ls: { d: string; mid: string; c: string }[] = [];
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, k = Math.floor(i / 2), old = k >= 2;
      const ang = side === 1 ? -76 + k * R(22, 30) + R(-6, 6) : -104 - k * R(22, 30) + R(-6, 6);
      const L = leaf(tx, top, ang, R(40, 56) * s, R(0.075, 0.095), old ? R(0.8, 1.1) : R(0.2, 0.45));
      ls.push({ ...L, c: i % 3 === 2 ? set.b : set.a });
    }
    for (const L of ls.reverse()) {
      fills += `<path d="${L.d}" fill="${L.c}"/><path d="${L.d}" fill="url(#gv-dots)" opacity=".22"/>`;
      lines += `<path d="${L.d}" fill="none" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/><path d="${L.mid}" fill="none" stroke="${INK}" stroke-width=".9"/>`;
    }
    // bunches hang under the crown, one each side when there are two
    for (let b = 0; b < bunches; b++) {
      const sd = b === 0 ? (rnd() < 0.5 ? 1 : -1) : -1 * (lines.length % 2 ? 1 : -1);
      const bx = tx + sd * 7 * s, by = top + 10 * s;
      lines += `<path d="M${f(tx)},${f(top + 3)} q${f(sd * 7 * s)},${f(2 * s)} ${f(sd * 8 * s)},${f(34 * s)}" fill="none" stroke="${INK}" stroke-width="${f(1.4 * s)}" stroke-linecap="round"/>`;
      for (let r = 0; r < 3; r++) {
        const cnt = 4 - (r === 2 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          const o = i - (cnt - 1) / 2;
          const B = banana(bx + o * 4.2 * s + sd * r * 0.6 * s, by + 12 * s + r * 8 * s, 0.85 * s, o * 14 + sd * 4);
          fills += B.fill; lines += B.line;
        }
      }
      // the flower bud at the end of the stalk
      const fx = tx + sd * 8 * s, fy = top + 38 * s;
      fills += `<path d="M${f(fx)},${f(fy)} q${f(-3.4 * s)},${f(5 * s)} 0,${f(12 * s)} q${f(3.4 * s)},${f(-7 * s)} 0,${f(-12 * s)}Z" fill="#ff2e88"/>`;
      lines += `<path d="M${f(fx)},${f(fy)} q${f(-3.4 * s)},${f(5 * s)} 0,${f(12 * s)} q${f(3.4 * s)},${f(-7 * s)} 0,${f(-12 * s)}Z" fill="none" stroke="${INK}" stroke-width="1.1"/>`;
    }
    // the screen-print look: colour laid a few pixels off from the black line
    const ox = f(R(2.2, 3.6)), oy = f(-R(1.4, 2.6));
    return `<g class="t" style="--t:${f(R(5, 9))}s;--dl:${f(-R(0, 8))}s;--a:${f(R(0.5, 1.2))}deg"><g transform="translate(${ox},${oy})">${fills}</g>${lines}</g>`;
  };

  let back = "", front = "", grass = "";
  let si = 0;
  for (const [n, hmin, hmax, smin, smax, row] of [[13, 96, 128, 0.66, 0.78, 0], [10, 128, 172, 0.86, 0.98, 1]] as const) {
    for (let i = 0; i < n; i++) {
      const x = ((i + R(0.3, 0.7)) / n) * (W + 60) - 30;
      const g = tree(x, R(hmin, hmax), R(smin, smax), SETS[si++ % SETS.length], row ? (rnd() < 0.4 ? 2 : 1) : (rnd() < 0.5 ? 1 : 0));
      if (row) front += g; else back += g;
    }
  }
  for (let i = 0; i < 160; i++) {
    const x = R(-5, W + 5), h = R(6, 18), c = SETS[Math.floor(rnd() * SETS.length)].a;
    grass += `<path d="M${f(x)},${H + 1} q${f(R(-2, 2))},${f(-h * 0.6)} ${f(R(-6, 6))},${f(-h)}" fill="none" stroke="${c}" stroke-width="1.1" stroke-linecap="round"/>`;
  }
  const body = `<g opacity=".5">${back}</g>` + front + `<g opacity=".8">${grass}</g>`;
  // the same strip repeated either side, so a wide screen gets more trees, not bigger ones
  // drawn once and reused twice (<use>), not three full copies: ~7,300 SVG nodes down to ~2,450
  return defs + `<g id="grove-strip">${body}</g>` + `<use href="#grove-strip" x="-${W}"/><use href="#grove-strip" x="${W}"/>`;
}

const SVG = grove();

export function BananaGrove() {
  return (
    <div className="grove" aria-hidden="true">
      <svg viewBox={`${-W / 2} 0 ${W * 2} ${H}`} preserveAspectRatio="xMidYMax slice" dangerouslySetInnerHTML={{ __html: SVG }} />
    </div>
  );
}

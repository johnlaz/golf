// Hole layouts plus the ground: height, surface type, normals, trees. Pure JS (no three.js).
// World: tee at (0,0), the hole runs toward -z, x is right.

export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296); }
function hash2(ix, iz, seed) { let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, z, seed = 1) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uz) * 2 - 1;
}
export function fbm(x, z, seed = 1, oct = 4) { let a = 1, f = 1, s = 0, n = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f, seed + i * 17); n += a; a *= 0.5; f *= 2; } return s / n; }

// ellipse: {x,z,rx,rz,rot?} -> normalised radius (1 at the edge), wobbled so edges look natural
function ell(e, x, z, seed = 3, wob = 0.1) {
  const dx = x - e.x, dz = z - e.z;
  const rm = Math.max(e.rx, e.rz) * 1.7;
  if (dx * dx + dz * dz > rm * rm) return 9;
  const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0);
  const u = (dx * c + dz * s) / e.rx, v = (-dx * s + dz * c) / e.rz;
  const d = Math.hypot(u, v);
  if (!wob) return d;
  const ang = Math.atan2(v, u);
  return d / (1 + wob * (Math.sin(ang * 3 + e.x) * 0.6 + Math.sin(ang * 5 + e.z * 0.3) * 0.4));
}

function distToPath(pts, x, z) {
  let best = 1e9, bs = 0, acc = 0, total = 0;
  const lens = [];
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); lens.push(l); total += l; }
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) { best = d; bs = (acc + lens[i] * t) / total; }
    acc += lens[i];
  }
  return { d: best, s: bs };
}

export const HOLES = [
  {
    name: 'Hole 1', par: 4, seed: 11, wind: { dir: 40, base: 3 },
    tee: { x: 0, z: 0 },
    path: [[0, 0], [0, -110], [16, -200], [48, -275], [62, -318]],
    hw: [15, 18, 17, 13, 12],              // fairway half width at each path point
    green: { x: 62, z: -324, rx: 17, rz: 13, rot: -0.35 },
    pin: { x: 67, z: -328 },
    greenSlope: { x: 0.018, z: -0.012 },
    bunkers: [
      { x: -9, z: -218, rx: 6, rz: 14, rot: 0.1 },
      { x: 41, z: -318, rx: 7, rz: 10, rot: 0.4 },
      { x: 83, z: -333, rx: 7, rz: 9, rot: -0.3 },
      { x: 58, z: -299, rx: 10, rz: 4.5, rot: -0.2 },
    ],
    water: [],
    bounds: { x0: -180, x1: 220, z0: -420, z1: 40 },
    forests: [   // dense stands: x,z centre, rx,rz, count, [minH,maxH]
      { x: -75, z: -150, rx: 45, rz: 190, n: 260 },
      { x: 70, z: -130, rx: 30, rz: 110, n: 160 },
      { x: 95, z: -250, rx: 40, rz: 70, n: 110 },
      { x: 140, z: -330, rx: 50, rz: 90, n: 90 },
      { x: 20, z: -385, rx: 90, rz: 25, n: 70 },
      { x: -40, z: -310, rx: 40, rz: 60, n: 60 },
    ],
  },
  {
    name: 'Hole 2', par: 3, seed: 29, wind: { dir: 200, base: 3.5 },
    tee: { x: 0, z: 0 },
    path: [[0, 0], [20, -88], [17, -140]],
    hw: [10, 9, 9],
    green: { x: -2, z: -152, rx: 15, rz: 11.5, rot: 0.25 },
    pin: { x: -6, z: -155 },
    greenSlope: { x: -0.014, z: 0.02 },
    bunkers: [
      { x: 25, z: -150, rx: 6, rz: 9, rot: 0.2 },
      { x: -26, z: -158, rx: 7, rz: 8, rot: -0.4 },
      { x: -4, z: -134, rx: 9, rz: 3.8, rot: 0 },
    ],
    water: [{ x: -26, z: -104, rx: 33, rz: 32, rot: 0.1 }, { x: -8, z: -118, rx: 16, rz: 10, rot: 0 }],
    bounds: { x0: -150, x1: 150, z0: -260, z1: 40 },
    forests: [
      { x: -90, z: -90, rx: 40, rz: 130, n: 150 },
      { x: 75, z: -110, rx: 35, rz: 120, n: 140 },
      { x: 0, z: -215, rx: 80, rz: 25, n: 90 },
    ],
  },
];

export function buildCourse(index) {
  const H = HOLES[index];
  const pathLen = (() => { let t = 0; for (let i = 0; i < H.path.length - 1; i++) t += Math.hypot(H.path[i + 1][0] - H.path[i][0], H.path[i + 1][1] - H.path[i][1]); return t; })();
  const pinDist = Math.hypot(H.pin.x - H.tee.x, H.pin.z - H.tee.z);
  const greenH0 = 0;

  function halfWidth(s) {
    const n = H.hw.length - 1, f = s * n, i = Math.min(n - 1, Math.floor(f));
    return mix(H.hw[i], H.hw[i + 1], smooth(0, 1, f - i));
  }
  function corridor(x, z) { const r = distToPath(H.path, x, z); return { d: r.d, s: r.s, hw: halfWidth(r.s) }; }

  // surface name at a point
  function surface(x, z) {
    const g = ell(H.green, x, z, H.seed, 0.05);
    if (g < 1) return 'green';
    for (const b of H.bunkers) if (ell(b, x, z, H.seed + 1, 0.12) < 1) return 'sand';
    for (const w of H.water) if (ell(w, x, z, H.seed + 2, 0.1) < 1.1) return 'water';
    if (g < 1.22) return 'fringe';
    if (x > -5 && x < 5 && z > -4 && z < 5) return 'tee';
    const c = corridor(x, z);
    const e = vnoise(x * 0.11, z * 0.11, H.seed + 40) * 1.4;
    if (c.d < c.hw + e) return 'fairway';
    if (c.d < c.hw + 3 + e) return 'fringe';
    return 'rough';
  }

  function baseNoise(x, z) {
    return fbm(x / 70, z / 70, H.seed, 4) * 5.2 + fbm(x / 22, z / 22, H.seed + 5, 3) * 0.9;
  }
  const greenBase = baseNoise(H.green.x, H.green.z) * 0.12;

  function height(x, z) {
    const c = corridor(x, z);
    let mask = smooth(c.hw + 4, c.hw + 45, c.d);
    // flatter near the tee
    mask *= smooth(6, 40, Math.hypot(x - H.tee.x, z - H.tee.z));
    let h = baseNoise(x, z) * (0.12 + 0.88 * mask);
    // gentle rolls in the fairway
    h += fbm(x / 14, z / 14, H.seed + 9, 2) * 0.5 * (1 - mask);
    // green: tilted plane + soft bumps, blended into the surroundings
    const g = ell(H.green, x, z, H.seed, 0);
    if (g < 1.9) {
      const dx = x - H.green.x, dz = z - H.green.z;
      const hg = greenBase + dx * H.greenSlope.x + dz * H.greenSlope.z + fbm(x / 7, z / 7, H.seed + 3, 2) * 0.14
               + 0.45 * (1 - smooth(0.2, 1.6, g)) * Math.sin(dx * 0.11) * 0.5;
      h = mix(hg, h, smooth(1.15, 1.9, g));
    }
    for (const b of H.bunkers) {
      const d = ell(b, x, z, H.seed + 1, 0.12);
      if (d < 1.5) h += -0.95 * (1 - smooth(0.55, 1.05, d)) + 0.28 * Math.exp(-Math.pow((d - 1.15) / 0.18, 2));
    }
    for (const w of H.water) {
      const d = ell(w, x, z, H.seed + 2, 0.1);
      if (d < 1.5) h = mix(-1.3, Math.max(h, 0.1), smooth(0.85, 1.25, d));
    }
    return h;
  }
  const normalEps = 0.4;
  function normal(x, z) {
    const hx = height(x + normalEps, z) - height(x - normalEps, z);
    const hz = height(x, z + normalEps) - height(x, z - normalEps);
    const nx = -hx / (2 * normalEps), nz = -hz / (2 * normalEps);
    const l = Math.hypot(nx, 1, nz);
    return { x: nx / l, y: 1 / l, z: nz / l };
  }

  // Trees: sampled from forest stands, skipping anything on the playing surface
  const rand = rng(H.seed * 977);
  const trees = [];
  for (const f of H.forests) {
    for (let i = 0; i < f.n; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
      const x = f.x + Math.cos(a) * r * f.rx, z = f.z + Math.sin(a) * r * f.rz;
      const c = corridor(x, z);
      if (c.d < c.hw + 9) continue;
      if (Math.hypot(x - H.green.x, z - H.green.z) < 34) continue;
      if (Math.hypot(x, z) < 14) continue;
      let bad = false;
      for (const w of H.water) if (ell(w, x, z, H.seed + 2, 0.1) < 1.3) bad = true;
      for (const b of H.bunkers) if (ell(b, x, z, H.seed + 1, 0.12) < 1.3) bad = true;
      if (bad) continue;
      const kind = rand() < 0.55 ? 0 : rand() < 0.6 ? 1 : 2;       // 0 pine, 1 round, 2 tall oak
      const h = (kind === 0 ? 14 : kind === 1 ? 10 : 15) * (0.75 + rand() * 0.6);
      trees.push({ x, z, y: height(x, z), h, kind, r: h * (kind === 0 ? 0.26 : kind === 1 ? 0.42 : 0.36), rot: rand() * 6.28, tint: rand() });
    }
  }
  // spatial grid for ball collisions
  const CELL = 10, grid = new Map();
  trees.forEach((t, i) => { const k = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  function treeHit(x, y, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get((cx + i) + ',' + (cz + j)); if (!list) continue;
      for (const id of list) {
        const t = trees[id];
        const dy = y - t.y; if (dy < 0 || dy > t.h) continue;
        const d = Math.hypot(x - t.x, z - t.z);
        const trunk = t.h * 0.3;
        if (dy < trunk) { if (d < 0.4) return id; continue; }
        const f = (dy - trunk) / (t.h - trunk);
        const rad = t.kind === 0 ? t.r * (1 - f) : t.r * Math.sqrt(Math.max(0, 1 - Math.pow(f * 1.15 - 0.4, 2) * 1.6));
        if (d < rad * 0.82) return id;
      }
    }
    return -1;
  }

  const winds = (rot = 0) => {
    const w = H.wind; const a = (w.dir + rot) * Math.PI / 180;
    return { x: Math.sin(a) * w.base, z: -Math.cos(a) * w.base, speed: w.base, dirDeg: w.dir };
  };

  return { H, index, pathLen, pinDist, height, normal, surface, corridor, trees, treeHit, ell, winds, greenBase, halfWidth,
    inBounds: (x, z) => x > H.bounds.x0 && x < H.bounds.x1 && z > H.bounds.z0 && z < H.bounds.z1,
    waterLevel: -0.3 };
}

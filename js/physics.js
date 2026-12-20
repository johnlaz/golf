// Ball flight, bounce and roll. Pure JS (no three.js) so it can be unit-tested in node.
// World: x = right, y = up, z = toward the viewer, so the hole lies toward -z.
// Units: metres, seconds. Speeds shown to the player are in mph / yards.

export const MPH = 0.44704, YD = 0.9144;
export const G = 9.81, RHO = 1.19, R = 0.02135, AREA = Math.PI * R * R, MASS = 0.04593;

// Reference full-swing numbers for an average adult (club speed mph, smash, launch deg, backspin rpm).
export const CLUBS = [
  { id: 'D',   name: 'Driver',        short: 'DR',  loft: 10.5, speed: 98, smash: 1.46, launch: 12.0, spin: 2500 },
  { id: '3W',  name: '3 Wood',        short: '3W',  loft: 15,   speed: 93, smash: 1.43, launch: 11.5, spin: 3400 },
  { id: '5H',  name: '5 Hybrid',      short: '5H',  loft: 24,   speed: 86, smash: 1.40, launch: 13.5, spin: 4300 },
  { id: '5I',  name: '5 Iron',        short: '5I',  loft: 27,   speed: 82, smash: 1.38, launch: 14.5, spin: 5000 },
  { id: '6I',  name: '6 Iron',        short: '6I',  loft: 31,   speed: 79, smash: 1.36, launch: 16.0, spin: 5700 },
  { id: '7I',  name: '7 Iron',        short: '7I',  loft: 34,   speed: 76, smash: 1.34, launch: 17.5, spin: 6400 },
  { id: '8I',  name: '8 Iron',        short: '8I',  loft: 38,   speed: 73, smash: 1.32, launch: 19.5, spin: 7200 },
  { id: '9I',  name: '9 Iron',        short: '9I',  loft: 42,   speed: 70, smash: 1.30, launch: 22.0, spin: 8000 },
  { id: 'PW',  name: 'Pitching Wedge',short: 'PW',  loft: 46,   speed: 67, smash: 1.27, launch: 25.0, spin: 8800 },
  { id: 'SW',  name: 'Sand Wedge',    short: 'SW',  loft: 56,   speed: 62, smash: 1.18, launch: 30.0, spin: 9600 },
  { id: 'PT',  name: 'Putter',        short: 'PT',  loft: 3,    speed: 0,  smash: 1,    launch: 0,    spin: 0, putter: true },
];

// Surfaces: how the ground behaves. e = bounce restitution, tf = tangential speed kept on a bounce,
// k = how hard backspin bites (m/s removed per 1000 rpm), mu = rolling resistance.
// c = speed-dependent drag while rolling (1/s): a ball loses speed faster the faster it rolls through grass.
export const SURF = {
  tee:     { name: 'Tee box',  e: 0.38, tf: 0.62, k: 0.55, mu: 0.12, c: 0.32 },
  fairway: { name: 'Fairway',  e: 0.38, tf: 0.62, k: 0.60, mu: 0.12, c: 0.32 },
  fringe:  { name: 'Fringe',   e: 0.35, tf: 0.62, k: 0.80, mu: 0.085, c: 0.30 },
  rough:   { name: 'Rough',    e: 0.18, tf: 0.34, k: 0.20, mu: 0.34, c: 1.5 },
  green:   { name: 'Green',    e: 0.32, tf: 0.60, k: 1.05, mu: 0.056, c: 0.05 },
  sand:    { name: 'Bunker',   e: 0.00, tf: 0.00, k: 0.00, mu: 0.95, c: 5 },
  water:   { name: 'Water',    e: 0.00, tf: 0.00, k: 0.00, mu: 1, c: 5 },
};

// Lie penalty for hitting from here (multiplies ball speed and adds spin noise).
export const LIE = { tee: 1.0, fairway: 1.0, fringe: 0.97, green: 1.0, rough: 0.82, sand: 0.72, water: 0 };

export function clubById(id) { return CLUBS.find(c => c.id === id); }

// Turn a swing into launch conditions.
// swing: { speedMph, path (deg, + is to the right of the aim line), face (deg, + is open/right), quality 0..1 }
export function launchFrom(club, swing, lie = 'fairway') {
  const q = Math.max(0, Math.min(1, swing.quality ?? 1));
  const lieF = LIE[lie] ?? 1;
  const smash = club.smash * (0.80 + 0.20 * q) * (0.4 + 0.6 * lieF);       // poor contact wastes energy
  const ballSpeed = swing.speedMph * MPH * smash;
  const faceMinusPath = (swing.face ?? 0) - (swing.path ?? 0);
  const startDir = (swing.face ?? 0) * 0.82 + (swing.path ?? 0) * 0.18;    // deg right of aim
  const launch = club.launch * (1 + (1 - q) * 0.12);
  // Flying lie / rough / sand grabs the face and drops spin; short clubs lose more.
  const backspin = club.spin * (lie === 'rough' ? 0.78 : lie === 'sand' ? 0.7 : 1) * (0.88 + 0.12 * q);
  const sidespin = faceMinusPath * 150 * (0.6 + club.loft / 60);          // rpm, + curves right
  return { ballSpeed, launch, startDir, backspin, sidespin, smash };
}

export function makeBall(pos, club, swing, aimDeg, lie, extra = {}) {
  const L = launchFrom(club, swing, lie);
  const a = (aimDeg + L.startDir) * Math.PI / 180;            // heading, 0 = straight toward -z
  const la = L.launch * Math.PI / 180;
  const h = { x: Math.sin(a), z: -Math.cos(a) };
  const vh = L.ballSpeed * Math.cos(la);
  return {
    p: { x: pos.x, y: pos.y, z: pos.z },
    v: { x: h.x * vh, y: L.ballSpeed * Math.sin(la), z: h.z * vh },
    back: L.backspin, side: L.sidespin, heading: h,
    mode: 'air', t: 0, carry: null, maxH: 0, bounces: 0, launchInfo: L, ...extra,
  };
}

// World hooks the integrator needs: height(x,z), normal(x,z), surface(x,z) -> key of SURF, wind {x,z} in m/s.
export function stepBall(b, dt, world) {
  if (b.mode === 'stopped' || b.mode === 'holed' || b.mode === 'water' || b.mode === 'oob') return b;
  b.t += dt;
  if (b.mode === 'air') {
    const wx = world.wind.x, wz = world.wind.z;
    const rvx = b.v.x - wx, rvy = b.v.y, rvz = b.v.z - wz;
    const rv = Math.hypot(rvx, rvy, rvz) || 1e-6;
    const rpmToRad = Math.PI / 30;
    // spin vector: backspin about the "right" axis of travel, sidespin about vertical (+side curves right)
    const hh = Math.hypot(b.heading.x, b.heading.z) || 1;
    const hx = b.heading.x / hh, hz = b.heading.z / hh;
    const rx = -hz, rz = hx;                       // right axis = h × y
    const wb = b.back * rpmToRad, ws = b.side * rpmToRad;
    const ox = wb * rx, oy = -ws, oz = wb * rz;       // backspin along h × y, sidespin about vertical
    const wmag = Math.hypot(ox, oy, oz);
    const S = Math.min(0.35, wmag * R / rv);        // spin ratio
    const cd = 0.225 + 0.35 * S;
    const cl = Math.min(0.32, 0.60 * Math.pow(Math.max(S, 1e-4), 0.4));
    const q = 0.5 * RHO * AREA * rv;
    // drag: opposite relative velocity
    let ax = -q * cd * rvx / MASS, ay = -q * cd * rvy / MASS, az = -q * cd * rvz / MASS;
    // lift: direction ω × v
    let lx = oy * rvz - oz * rvy, ly = oz * rvx - ox * rvz, lz = ox * rvy - oy * rvx;
    const lm = Math.hypot(lx, ly, lz);
    if (lm > 1e-9) { const f = q * cl * rv / MASS / lm; ax += lx * f; ay += ly * f; az += lz * f; }
    ay -= G;
    b.v.x += ax * dt; b.v.y += ay * dt; b.v.z += az * dt;
    b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt;
    const decay = Math.exp(-0.045 * dt);
    b.back *= decay; b.side *= decay;
    if (b.p.y > b.maxH) b.maxH = b.p.y;
    // trees
    if (world.tree) world.tree(b);
    if (b.mode !== 'air') return b;
    // ground
    const gy = world.height(b.p.x, b.p.z) + R;
    if (b.p.y <= gy) landOrBounce(b, world, gy);
  } else if (b.mode === 'roll') {
    rollStep(b, dt, world);
  }
  return b;
}

function landOrBounce(b, world, gy) {
  const surfKey = world.surface(b.p.x, b.p.z);
  const S = SURF[surfKey];
  b.p.y = gy;
  if (b.carry == null) { b.carry = { x: b.p.x, z: b.p.z, t: b.t, surface: surfKey }; }
  if (surfKey === 'water') { b.mode = 'water'; b.v.x = b.v.y = b.v.z = 0; b.end = { surface: 'water' }; return; }
  const n = world.normal(b.p.x, b.p.z);
  const vn = b.v.x * n.x + b.v.y * n.y + b.v.z * n.z;
  if (vn > -0.0) return;
  const tx = b.v.x - vn * n.x, ty = b.v.y - vn * n.y, tz = b.v.z - vn * n.z;
  const incoming = -vn;
  b.bounces++;
  if (surfKey === 'sand') { b.v.x = b.v.y = b.v.z = 0; b.mode = 'stopped'; b.end = { surface: 'sand' }; return; }
  if (incoming < 1.8) {                 // too slow to bounce: start rolling
    b.v.x = tx; b.v.y = ty; b.v.z = tz; b.mode = 'roll';
    return;
  }
  const e = S.e * (b.bounces > 1 ? 0.85 : 1);
  let vtx = tx * S.tf, vty = ty * S.tf, vtz = tz * S.tf;
  // backspin bites: remove forward speed along the horizontal heading, can reverse it
  const spin = (b.back / 1000) * S.k * Math.min(1, incoming / 22);
  const th = Math.hypot(tx, tz) || 1;
  const fx = tx / th, fz = tz / th;
  vtx -= fx * spin; vtz -= fz * spin;
  b.back *= 0.45; b.side *= 0.5;
  b.v.x = vtx + n.x * incoming * e; b.v.y = vty + n.y * incoming * e; b.v.z = vtz + n.z * incoming * e;
  if (Math.hypot(b.v.x, b.v.y, b.v.z) < 0.4) b.mode = 'stopped';
}

function rollStep(b, dt, world) {
  const surfKey = world.surface(b.p.x, b.p.z);
  const S = SURF[surfKey];
  if (surfKey === 'water') { b.mode = 'water'; b.end = { surface: 'water' }; return; }
  if (surfKey === 'sand') { b.mode = 'stopped'; b.v.x = b.v.y = b.v.z = 0; b.end = { surface: 'sand' }; return; }
  // follow the ground: project velocity on the surface plane, add slope pull, apply rolling resistance
  const n = world.normal(b.p.x, b.p.z);
  let vx = b.v.x, vy = b.v.y, vz = b.v.z;
  const vn = vx * n.x + vy * n.y + vz * n.z;
  vx -= vn * n.x; vy -= vn * n.y; vz -= vn * n.z;
  // gravity along the slope
  // a rolling ball feels 5/7 of the slope pull; greens are softened further so breaks match real-world break tables
  const gs = surfKey === 'green' ? 0.27 : 5 / 7;
  const gx = G * n.x * n.y * gs, gy = -G * (1 - n.y * n.y), gz = G * n.z * n.y * gs;
  vx += gx * dt; vy += gy * dt; vz += gz * dt;
  const sp = Math.hypot(vx, vy, vz);
  const dec = (S.mu * G + S.c * sp) * dt;
  const ns = Math.max(0, sp - dec);
  if (sp > 1e-6) { const f = ns / sp; vx *= f; vy *= f; vz *= f; }
  b.v.x = vx; b.v.y = vy; b.v.z = vz;
  b.p.x += vx * dt; b.p.z += vz * dt;
  b.p.y = world.height(b.p.x, b.p.z) + R;
  // slope may keep it moving; stop only when slow and the slope pull is below resistance
  const slopePull = G * gs * Math.hypot(n.x, n.z) / Math.max(n.y, 0.2);
  b.rollT = (b.rollT || 0) + dt;
  const hold = S.mu * G * (surfKey === 'green' ? 1.05 : 2.4);       // static friction is stronger than rolling resistance
  if ((ns < 0.05 && slopePull < hold) || (ns < 0.3 && b.rollT > 10) || b.rollT > 22) { b.mode = 'stopped'; b.v.x = b.v.y = b.v.z = 0; }
  if (world.cup) world.cup(b);
}

// Run a whole shot to rest. Returns the ball (with stats).
export function simulate(b, world, maxT = 40, dt = 0.002) {
  const start = { x: b.p.x, z: b.p.z };
  let guard = 0;
  while (b.mode !== 'stopped' && b.mode !== 'holed' && b.mode !== 'water' && b.mode !== 'oob' && b.t < maxT && guard++ < 40000) {
    stepBall(b, b.mode === 'air' ? dt : 0.005, world);
  }
  if (b.mode !== 'stopped' && b.mode !== 'holed' && b.mode !== 'water' && b.mode !== 'oob') b.mode = 'stopped';
  b.start = start;
  return b;
}

export function distance(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

// Flat, calm world used for quoting a club's typical distance.
export const flatWorld = {
  wind: { x: 0, z: 0 },
  height: () => 0, normal: () => ({ x: 0, y: 1, z: 0 }), surface: () => 'fairway',
};

export function quoteCarry(club, power = 1) {
  if (club.putter) return 0;
  const b = makeBall({ x: 0, y: R, z: 0 }, club, { speedMph: club.speed * power, path: 0, face: 0, quality: 1 }, 0, 'fairway');
  simulate(b, flatWorld);
  const c = b.carry ? Math.hypot(b.carry.x, b.carry.z) : 0;
  return { carry: c, total: Math.hypot(b.p.x, b.p.z), apex: b.maxH };
}

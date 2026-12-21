// Articulated golfer (right-handed, seen from behind) driven by one swing-phase number.
//   phase -1 = top of backswing, ~-0.06 = address, 0 = impact, +1 = finish.
// Local frame (root): +x = toward the ball (the way the golfer faces), +y up, +z = away from the target
// (the target line runs along -z).  Arms use two-bone IK, legs use two-bone IK with planted feet,
// the club is attached to the left hand so it can never detach; the club head meets ballLocal at phase 0.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const PI = Math.PI;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const UPPER = 0.30, FORE = 0.32, REACH = UPPER + FORE;   // forearm length includes the hand (to grip centre)
const THIGH = 0.43, SHIN = 0.42;
const HAND_GAP = 0.105;                                    // right hand sits this far below the left on the grip

const CH = ['cy', 'py', 'px', 'hy', 'pz', 'dt', 'bend', 'roll', 'hyaw', 'hpit', 'lfy', 'rfy', 'lfl', 'rfl', 'th', 'droop', 'ax', 'ay', 'az', 'e'];
const N = CH.length;
const I = {}; CH.forEach((k, i) => { I[k] = i; });
// cy/py chest & pelvis yaw, px/hy/pz pelvis position, dt spine-tilt delta, bend side-bend, roll shoulder rock (putting),
// hyaw head yaw (world), hpit head pitch down (world), lfy/rfy foot yaw, lfl/rfl heel lift, th club-plane angle, droop,
// ax/ay/az/e left arm direction (shoulder->hand) and extension fraction.
//            p      cy     py     px     hy     pz     dt    bend  roll  hyaw   hpit  lfy   rfy   lfl  rfl   th     droop  ax    ay    az    e
const BACK = [
  [-1.00, -1.60, -0.80, -0.025, 0.852, 0.100, 0.030, 0.17, 0, -0.50, 0.90, 0.38, -0.12, 0.34, 0, -4.62, 0, -0.74, 0.50, 0.30, 0.985],
  [-0.80, -1.32, -0.64, -0.032, 0.855, 0.085, 0.022, 0.14, 0, -0.42, 0.90, 0.34, -0.12, 0.18, 0, -3.90, 0, -0.60, 0.22, 0.62, 0.98],
  [-0.55, -0.94, -0.44, -0.038, 0.858, 0.065, 0.015, 0.11, 0, -0.30, 0.88, 0.32, -0.12, 0.07, 0, -2.90, 0, -0.42, -0.25, 0.82, 0.975],
  [-0.30, -0.50, -0.22, -0.040, 0.860, 0.035, 0.008, 0.09, 0, -0.16, 0.86, 0.30, -0.12, 0.00, 0, -1.55, 0, -0.10, -0.55, 0.82, 0.97],
  [0.00, 0, 0, -0.040, 0.860, 0, 0, 0.07, 0, 0, 0.85, 0.30, -0.12, 0, 0, 0, 0, 0, -1, 0, 0.9],      // address (arm filled per club)
];
const FWD = [
  [0.00, 0.32, 0.78, -0.010, 0.872, -0.09, -0.03, 0.13, 0, 0.00, 0.88, 0.45, 0.25, 0, 0.45, 0, 0, 0, -1, 0, 0.9],   // impact (arm per club)
  [0.12, 0.95, 1.15, 0.010, 0.888, -0.13, -0.08, 0.11, 0, 0.00, 0.86, 0.50, 0.55, 0, 0.80, 0.90, 0, 0.30, -0.62, -0.72, 0.97],
  [0.30, 1.35, 1.35, 0.030, 0.900, -0.16, -0.20, 0.04, 0, 0.35, 0.70, 0.55, 0.80, 0, 1.00, 1.75, 0, 0.40, -0.10, -0.90, 0.95],
  [0.55, 1.62, 1.45, 0.050, 0.910, -0.18, -0.40, -0.05, 0, 1.10, 0.30, 0.60, 0.90, 0, 1.10, 3.00, 0.10, 0.30, 0.55, -0.70, 0.85],
  [0.80, 1.74, 1.50, 0.060, 0.915, -0.19, -0.55, -0.10, 0, 1.40, 0.10, 0.65, 0.95, 0, 1.15, 3.80, 0.40, 0.15, 0.85, -0.45, 0.62],
  [1.00, 1.78, 1.50, 0.060, 0.915, -0.19, -0.62, -0.12, 0, 1.45, 0.05, 0.65, 0.95, 0, 1.15, 4.20, 0.65, 0.00, 0.90, -0.10, 0.50],
];

const LIE = { D: 56, '3W': 57, '5H': 58, '5I': 60, '6I': 61, '7I': 62, '8I': 63, '9I': 64, PW: 64, SW: 64, PT: 70 };
const LEN = { D: 1.17, '3W': 1.12, '5H': 1.04, '5I': 0.98, '6I': 0.965, '7I': 0.945, '8I': 0.93, '9I': 0.915, PW: 0.9, SW: 0.89, PT: 0.86 };

function evalTable(tab, p, out, hold0, hold1) {
  const n = tab.length;
  let i = 0; while (i < n - 2 && p > tab[i + 1][0]) i++;
  const r0 = tab[i], r1 = tab[i + 1], rm = tab[i - 1], rp = tab[i + 2];
  const h = r1[0] - r0[0];
  const t = clamp((p - r0[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  for (let c = 0; c < N; c++) {
    const y0 = r0[c + 1], y1 = r1[c + 1];
    const m0 = rm ? (y1 - rm[c + 1]) / (r1[0] - rm[0]) : (hold0 ? 0 : (y1 - y0) / h);
    const m1 = rp ? (rp[c + 1] - y0) / (rp[0] - r0[0]) : (hold1 ? 0 : (y1 - y0) / h);
    out[c] = h00 * y0 + h10 * h * m0 + h01 * y1 + h11 * h * m1;
  }
}

export function createGolfer() {
  const root = new THREE.Group();
  const mats = {
    skin: new THREE.MeshStandardMaterial({ color: 0xd49a70, roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 0.9, side: THREE.DoubleSide }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x2fcf95, roughness: 0.75 }),
    pants: new THREE.MeshStandardMaterial({ color: 0x35425f, roughness: 0.8 }),
    cuff: new THREE.MeshStandardMaterial({ color: 0x2b3650, roughness: 0.85 }),
    belt: new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: 0xe5455b, roughness: 0.7 }),
    shoe: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 }),
    sole: new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.8 }),
    glove: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.3 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 0.85, roughness: 0.28 }),
    headDark: new THREE.MeshStandardMaterial({ color: 0x24282e, metalness: 0.6, roughness: 0.35 }),
    face: new THREE.MeshStandardMaterial({ color: 0xaeb4bd, metalness: 0.8, roughness: 0.4 }),
    groove: new THREE.MeshStandardMaterial({ color: 0x40454c, roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.5 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x0e1218, roughness: 0.1, metalness: 0.7 }),
    lace: new THREE.MeshStandardMaterial({ color: 0xdcdcd6, roughness: 0.8 }),
    watch: new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.4, metalness: 0.5 }),
  };
  const mk = (geo, mat, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = shadow; parent.add(m); return m;
  };
  const sphere = new THREE.SphereGeometry(1, 16, 12);
  const sphereLo = new THREE.SphereGeometry(1, 10, 8);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 16);
  const box = new THREE.BoxGeometry(1, 1, 1);

  // ---- skeleton nodes ------------------------------------------------------------------------------------
  const hips = new THREE.Group(); root.add(hips);            // pelvis position, spine tilt (z) and side bend (x)
  const pelvis = new THREE.Group(); hips.add(pelvis);        // pelvis yaw
  const waist = new THREE.Group(); pelvis.add(waist);        // half-way twist for the abdomen
  const chest = new THREE.Group(); pelvis.add(chest); chest.position.y = 0.28;
  const rock = new THREE.Group(); chest.add(rock); rock.position.y = 0.27;   // pivot at the shoulder line
  const head = new THREE.Group(); rock.add(head); head.position.y = 0.205;
  const shoulderL = new THREE.Object3D(), shoulderR = new THREE.Object3D();
  shoulderL.position.set(0, -0.015, -0.185); shoulderR.position.set(0, -0.015, 0.185); rock.add(shoulderL, shoulderR);
  const hipL = new THREE.Object3D(), hipR = new THREE.Object3D();
  hipL.position.set(0, 0, -0.095); hipR.position.set(0, 0, 0.095); pelvis.add(hipL, hipR);

  mk(sphere, mats.pants, pelvis, 0, -0.03, 0, 0.145, 0.13, 0.19);                       // seat / hips
  mk(cyl, mats.belt, pelvis, 0, 0.115, 0, 0.145, 0.032, 0.186);                         // belt
  mk(box, mats.white, pelvis, 0.142, 0.115, 0, 0.012, 0.03, 0.03);                       // buckle
  mk(cyl, mats.shirt, waist, 0, 0.215, 0, 0.138, 0.2, 0.178);                            // tucked shirt, abdomen
  mk(sphere, mats.shirt, rock, 0, -0.145, 0, 0.15, 0.2, 0.19);                           // ribcage
  const yoke = mk(new THREE.CapsuleGeometry(0.058, 0.2, 5, 10), mats.shirt, rock, 0, -0.025, 0); yoke.rotation.x = PI / 2;   // shoulder line
  mk(cyl, mats.skin, rock, 0, 0.065, 0, 0.05, 0.1, 0.05);                                // neck
  const collar = mk(new THREE.TorusGeometry(0.06, 0.016, 8, 16), mats.shirt, rock, 0, 0.022, 0); collar.rotation.x = PI / 2;
  collar.scale.set(1, 1.05, 0.7);
  // head
  mk(sphere, mats.skin, head, 0, 0, 0, 0.1, 0.115, 0.088);
  mk(sphere, mats.skin, head, 0.098, -0.022, 0, 0.022, 0.03, 0.02);                      // nose
  mk(sphere, mats.skin, head, -0.005, -0.012, 0.088, 0.02, 0.034, 0.012);                // ears
  mk(sphere, mats.skin, head, -0.005, -0.012, -0.088, 0.02, 0.034, 0.012);
  mk(sphere, mats.skin, head, 0.0, -0.075, 0, 0.075, 0.07, 0.07);                         // jaw / chin
  mk(new THREE.SphereGeometry(1, 16, 10, -1.25, 2.5, PI * 0.38, PI * 0.5), mats.hair, head, 0, -0.005, 0, 0.106, 0.121, 0.094);   // hair below the cap
  mk(new THREE.SphereGeometry(1, 20, 12, 0, PI * 2, 0, PI * 0.56), mats.cap, head, 0, 0.012, 0, 0.108, 0.118, 0.097);             // cap crown
  const brim = mk(new THREE.CylinderGeometry(1, 1, 0.01, 18, 1, false, PI / 2 - 0.42 * PI, 0.84 * PI), mats.cap, head, 0.03, 0.036, 0, 0.17, 1, 0.1);
  brim.rotation.z = -0.1;
  mk(sphere, mats.cap, head, 0, 0.13, 0, 0.013, 0.01, 0.013, false);                      // cap button
  // realism details: sunglasses, hair at the nape and sides, cap strap and vents
  for (const s of [-1, 1]) {
    mk(box, mats.lens, head, 0.079, 0.012, s * 0.034, 0.012, 0.03, 0.046, false);                 // lenses
    const tm = mk(box, mats.headDark, head, 0.03, 0.022, s * 0.088, 0.1, 0.006, 0.006, false); tm.rotation.y = s * -0.09;   // temple arms
    mk(sphere, mats.hair, head, 0.0, -0.025, s * 0.082, 0.03, 0.05, 0.02, false);                  // sideburns
    mk(sphere, mats.headDark, head, 0.03, 0.12, s * 0.032, 0.006, 0.004, 0.006, false);            // cap vents
  }
  mk(box, mats.headDark, head, 0.083, 0.026, 0, 0.012, 0.007, 0.11, false);                         // glasses brow bar
  mk(box, mats.headDark, head, 0.084, 0.012, 0, 0.012, 0.01, 0.016, false);                         // bridge
  mk(sphere, mats.hair, head, -0.045, -0.045, 0, 0.07, 0.065, 0.078, false);                        // hair at the nape
  mk(box, mats.white, head, -0.1, 0.0, 0, 0.01, 0.022, 0.05, false);                                // cap strap
  for (const s of [-1, 1]) { const f = mk(box, mats.shirt, rock, 0.04, 0.034, s * 0.05, 0.034, 0.012, 0.05, false); f.rotation.y = s * -0.55; }   // collar flaps
  for (const s of [-1, 1]) mk(box, mats.cuff, pelvis, -0.139, 0.0, s * 0.075, 0.007, 0.07, 0.078, false);   // back pockets

  // ---- limbs (tapered cylinders stretched between two points) ----------------------------------------------
  const limbGeo = new THREE.CylinderGeometry(0.82, 1, 1, 12); limbGeo.translate(0, 0.5, 0);
  const limb = (mat) => { const m = new THREE.Mesh(limbGeo, mat); m.castShadow = true; root.add(m); return m; };
  const ball = (mat, r) => { const m = new THREE.Mesh(sphereLo, mat); m.scale.setScalar(r); m.castShadow = true; root.add(m); return m; };
  const A = {
    watchR: limb(mats.watch), sleeveL: limb(mats.shirt), sleeveR: limb(mats.shirt), uaL: limb(mats.skin), uaR: limb(mats.skin), faL: limb(mats.skin), faR: limb(mats.skin),
    thL: limb(mats.pants), thR: limb(mats.pants), shL: limb(mats.pants), shR: limb(mats.pants), cuL: limb(mats.cuff), cuR: limb(mats.cuff),
  };
  const J = {
    sL: ball(mats.shirt, 0.066), sR: ball(mats.shirt, 0.066), eL: ball(mats.skin, 0.043), eR: ball(mats.skin, 0.043),
    kL: ball(mats.pants, 0.068), kR: ball(mats.pants, 0.068),
  };
  const handGeo = new THREE.CapsuleGeometry(0.034, 0.055, 4, 8);
  const handL = new THREE.Mesh(handGeo, mats.glove); handL.castShadow = true; root.add(handL);
  const handR = new THREE.Mesh(handGeo, mats.skin); handR.castShadow = true; root.add(handR);
  handL.scale.set(1.15, 1, 1); handR.scale.set(1.1, 1, 1);

  // shoes: origin at the ankle; the ball of the foot (toe pivot) is at (0.15, -0.08)
  const TOE = V(0.15, -0.08, 0);
  function makeShoe() {
    const g = new THREE.Group(); root.add(g);
    mk(box, mats.sole, g, 0.045, -0.067, 0, 0.31, 0.03, 0.108);
    mk(sphere, mats.shoe, g, 0.05, -0.036, 0, 0.15, 0.052, 0.056);
    mk(sphere, mats.shoe, g, -0.07, -0.02, 0, 0.06, 0.06, 0.05);
    mk(cyl, mats.shoe, g, -0.025, 0.0, 0, 0.044, 0.05, 0.044);
    for (let k = 0; k < 4; k++) mk(box, mats.lace, g, -0.005 + k * 0.026, 0.01 - k * 0.0006, 0, 0.009, 0.004, 0.05, false);   // laces
    mk(box, mats.shoe, g, -0.03, 0.026, 0, 0.026, 0.03, 0.04, false);                                                        // tongue
    mk(box, mats.sole, g, -0.1, -0.03, 0, 0.012, 0.04, 0.05, false);                                                         // heel tab
    for (const [cx, cz] of [[-0.07, -0.032], [-0.07, 0.032], [0.04, -0.04], [0.04, 0.04], [0.14, -0.025], [0.14, 0.025]]) mk(cyl, mats.sole, g, cx, -0.092, cz, 0.009, 0.012, 0.009, false);   // cleats
    return g;
  }
  const shoeL = makeShoe(), shoeR = makeShoe();

  // ---- club ------------------------------------------------------------------------------------------------
  const club = new THREE.Group(); root.add(club);            // origin at the left hand, +y toward the head
  const shaftGeo = new THREE.CylinderGeometry(0.0058, 0.0072, 1, 8); shaftGeo.translate(0, 0.5, 0);
  const shaft = new THREE.Mesh(shaftGeo, mats.steel); shaft.castShadow = true; club.add(shaft);
  const gripGeo = new THREE.CylinderGeometry(0.0125, 0.0105, 1, 10); gripGeo.translate(0, 0.5, 0);
  const grip = new THREE.Mesh(gripGeo, mats.grip); grip.castShadow = true; club.add(grip);
  grip.position.y = -0.10; grip.scale.y = 0.28;
  const headHolder = new THREE.Group(); club.add(headHolder);
  let isPutter = false, handLen = 0.82, tiltA = 0.6, stanceHalfNow = 0.17;
  const ballLocal = V(0.72, 0.03, 0);
  const base = { A: null, I: null };

  let backTab = BACK.map(r => r.slice()), fwdTab = FWD.map(r => r.slice());
  const addrArm = V(), impArm = V(), addrHands = V();

  const mkPose = () => ({ ch: new Float64Array(N), d: V(0, -1, 0), n: V(0, 0, -1) });
  const poseCur = mkPose(), poseTmp = mkPose();
  const tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4();
  const v1 = V(), v2 = V(), v3 = V(), v4 = V();

  function makeBase(d, n) {
    const dn = d.clone().normalize();
    return { d: dn, n: n.clone(), axis: V(-dn.y, dn.x, 0).normalize() };
  }
  function derive(P, bs) {
    tmpQ.setFromAxisAngle(bs.axis, P.ch[I.th]);
    P.d.copy(bs.d).applyQuaternion(tmpQ);
    P.n.copy(bs.n).applyQuaternion(tmpQ);
    P.d.y -= P.ch[I.droop]; P.d.normalize();
  }
  function samplePose(phase, out) {
    if (phase < 0) {
      const q = phase >= -0.06 ? 0 : (phase + 0.06) / 0.94;
      evalTable(backTab, q, out.ch, true, true); derive(out, base.A);
    } else {
      evalTable(fwdTab, Math.min(1, phase), out.ch, false, true); derive(out, base.I);
    }
    return out;
  }
  function clubBasis(d, n, q) {
    const Y = v1.copy(d).normalize();
    const Z = v2.copy(n).negate().addScaledVector(Y, n.dot(Y)); if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1); Z.normalize();
    const X = v3.crossVectors(Y, Z).normalize();
    tmpM.makeBasis(X, Y, Z); return q.setFromRotationMatrix(tmpM);
  }

  // ---- forward kinematics ----------------------------------------------------------------------------------
  function localPos(node, out) {
    out.set(0, 0, 0); let n = node;
    while (n && n !== root) { n.updateMatrix(); out.applyMatrix4(n.matrix); n = n.parent; }
    return out;
  }
  function localQuat(node, out) {
    out.identity(); let n = node;
    while (n && n !== root) { out.premultiply(n.quaternion); n = n.parent; }
    return out;
  }
  const shLp = V(), shRp = V(), hipLp = V(), hipRp = V();
  function body(P, off) {
    const c = P.ch, tilt = tiltA + c[I.dt] + (off ? off.tilt : 0);
    hips.position.set(c[I.px] + (off ? off.px : 0), c[I.hy], c[I.pz] + (off ? off.pz : 0));
    hips.rotation.set(c[I.bend] + (off ? off.bend : 0), 0, -tilt);
    pelvis.rotation.y = c[I.py];
    waist.rotation.y = (c[I.cy] - c[I.py]) * 0.5;
    chest.rotation.y = c[I.cy] - c[I.py];
    rock.rotation.x = c[I.roll];
    head.rotation.set(0, c[I.hyaw] - c[I.cy], -(c[I.hpit] - tilt), 'YZX');
    localPos(shoulderL, shLp); localPos(shoulderR, shRp); localPos(hipL, hipLp); localPos(hipR, hipRp);
  }

  // ---- IK --------------------------------------------------------------------------------------------------
  const dtmp = V(), dn = V(), pl = V();
  function twoBone(r0, target, pole, l1, l2, elbowOut, endOut) {
    const d = dtmp.copy(target).sub(r0); let len = d.length();
    const max = (l1 + l2) * 0.998; if (len > max) { d.multiplyScalar(max / len); len = max; }
    if (len < 1e-4) { d.set(0, -1e-3, 0); len = 1e-3; }
    dn.copy(d).multiplyScalar(1 / len);
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    pl.copy(pole).addScaledVector(dn, -pole.dot(dn)); if (pl.lengthSq() < 1e-6) pl.set(0, 0, 1); pl.normalize();
    elbowOut.copy(r0).addScaledVector(dn, a).addScaledVector(pl, h);
    endOut.copy(r0).add(d);
  }
  function place(mesh, a, b, r) {
    const d = v4.copy(b).sub(a), len = d.length() || 1e-4;
    mesh.position.copy(a); mesh.scale.set(r, len, r);
    mesh.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  }

  const elbL = V(), elbR = V(), knL = V(), knR = V(), endL = V(), endR = V(), poleL = V(), poleR = V(), dummy = V();
  const qChest = new THREE.Quaternion(), qClub = new THREE.Quaternion(), qImpact = new THREE.Quaternion();
  const handsL = V(), handsR = V(), mid = V(), ankL = V(), ankR = V(), tq = new THREE.Quaternion(), eul = new THREE.Euler();
  function ankle(ankOut, side, yaw, lift) {
    eul.set(0, yaw, -lift, 'YXZ'); tq.setFromEuler(eul);
    v3.copy(TOE).applyQuaternion(tq);
    ankOut.set(0.13 - v3.x, 0.012 - v3.y, side * stanceHalfNow - v3.z);
    return tq;
  }
  function applyPose(P, off, handsAbs) {
    body(P, off);
    const c = P.ch;
    if (handsAbs) handsL.copy(handsAbs);
    else { v1.set(c[I.ax], c[I.ay], c[I.az]).normalize().multiplyScalar(clamp(c[I.e], 0.2, 0.995) * REACH); handsL.copy(shLp).add(v1); }
    localQuat(rock, qChest);
    poleL.set(0.15, -1, -0.45).applyQuaternion(qChest);
    poleR.set(-0.1, -1, 0.35).applyQuaternion(qChest);
    twoBone(shLp, handsL, poleL, UPPER, FORE, elbL, endL);
    handsR.copy(endL).addScaledVector(P.d, HAND_GAP);
    twoBone(shRp, handsR, poleR, UPPER, FORE, elbR, endR);
    clubBasis(P.d, P.n, qClub);
    club.position.copy(endL); club.quaternion.copy(qClub);
    mid.copy(elbL).sub(shLp).multiplyScalar(0.56).add(shLp); place(A.sleeveL, shLp, mid, 0.064);
    place(A.uaL, mid, elbL, 0.047); place(A.faL, elbL, endL, 0.042);
    mid.copy(elbR).sub(shRp).multiplyScalar(0.56).add(shRp); place(A.sleeveR, shRp, mid, 0.064);
    place(A.uaR, mid, elbR, 0.047); place(A.faR, elbR, endR, 0.042);
    v3.copy(endR).sub(elbR).normalize(); place(A.watchR, v1.copy(endR).addScaledVector(v3, -0.095), v2.copy(endR).addScaledVector(v3, -0.065), 0.049);
    J.sL.position.copy(shLp); J.sR.position.copy(shRp); J.eL.position.copy(elbL); J.eR.position.copy(elbR);
    handL.position.copy(endL); handR.position.copy(endR);
    handL.quaternion.setFromUnitVectors(UP, P.d); handR.quaternion.setFromUnitVectors(UP, P.d);
    // legs & feet
    ankle(ankL, -1, c[I.lfy], c[I.lfl]); shoeL.position.copy(ankL); shoeL.quaternion.copy(tq);
    ankle(ankR, 1, c[I.rfy], c[I.rfl]); shoeR.position.copy(ankR); shoeR.quaternion.copy(tq);
    v1.set(1, 0, -0.18); v2.set(1, 0, 0.18);
    twoBone(hipLp, ankL, v1, THIGH, SHIN, knL, dummy);
    place(A.thL, hipLp, knL, 0.086); place(A.shL, knL, ankL, 0.064);
    v3.copy(ankL).sub(knL).normalize(); place(A.cuL, v1.copy(ankL).addScaledVector(v3, -0.08), v2.copy(ankL).addScaledVector(v3, 0.02), 0.056);
    v2.set(1, 0, 0.18);
    twoBone(hipRp, ankR, v2, THIGH, SHIN, knR, dummy);
    place(A.thR, hipRp, knR, 0.086); place(A.shR, knR, ankR, 0.064);
    v3.copy(ankR).sub(knR).normalize(); place(A.cuR, v1.copy(ankR).addScaledVector(v3, -0.08), v2.copy(ankR).addScaledVector(v3, 0.02), 0.056);
    J.kL.position.copy(knL); J.kR.position.copy(knR);
  }

  // ---- club heads ------------------------------------------------------------------------------------------
  function buildHead(c) {
    headHolder.traverse(o => { if (o.geometry && o.userData.own) o.geometry.dispose(); });
    headHolder.clear();
    const g = new THREE.Group(); headHolder.add(g);
    const id = c.id, loft = (c.loft || 30) * PI / 180;
    const own = (m) => { m.userData.own = true; return m; };
    const FACE_Z = -0.013;
    if (id === 'D' || id === '3W' || id === '5H') {
      const big = id === 'D' ? 1 : id === '3W' ? 0.88 : 0.72;
      const rx = 0.058 * big + 0.004, ry = 0.031 * (0.7 + 0.3 * big), rz = 0.052 * big + 0.006;
      own(mk(sphere, id === 'D' ? mats.headDark : mats.headMat, g, 0.05, ry * 0.12, FACE_Z + rz * 0.9, rx, ry, rz));
      const plate = mk(box, mats.face, g, 0.05, 0.003, FACE_Z - 0.0005, rx * 1.35, ry * 1.5, 0.004);
      plate.rotation.x = loft * 0.55;
      for (let k = -1; k <= 1; k++) mk(box, mats.groove, g, 0.05, 0.003 + k * 0.0075, FACE_Z - 0.003, rx * 1.2, 0.0012, 0.0008, false).rotation.x = loft * 0.55;
      if (id === 'D') mk(box, mats.shirt, g, 0.05, ry * 1.05, FACE_Z + rz * 1.1, 0.012, 0.002, rz * 1.2, false);
    } else if (c.putter) {
      mk(box, mats.headDark, g, 0.05, -0.012, FACE_Z + 0.03, 0.125, 0.032, 0.062);
      mk(box, mats.face, g, 0.05, -0.012, FACE_Z - 0.0008, 0.12, 0.028, 0.004);
      mk(box, mats.white, g, 0.05, 0.0045, FACE_Z + 0.03, 0.004, 0.001, 0.055, false);
      mk(box, mats.white, g, 0.012, 0.0045, FACE_Z + 0.056, 0.012, 0.001, 0.003, false);
      mk(box, mats.white, g, 0.088, 0.0045, FACE_Z + 0.056, 0.012, 0.001, 0.003, false);
      mk(box, mats.steel, g, 0.0, 0.0, FACE_Z + 0.012, 0.014, 0.05, 0.014);
    } else {
      const wedge = id === 'SW' || id === 'PW';
      const w = wedge ? 0.108 : 0.1, h = wedge ? 0.058 : 0.05 - (c.loft - 25) * 0.0002;
      const blade = new THREE.Group(); blade.position.set(0.05, -0.03, FACE_Z); blade.rotation.x = loft; g.add(blade);
      mk(box, mats.headMat, blade, 0, h / 2, 0.008, w, h, 0.016);
      mk(box, mats.headMat, blade, 0, 0.011, 0.028, w * 0.9, 0.022, 0.032);
      mk(box, mats.face, blade, 0, h * 0.5, -0.0006, w * 0.82, h * 0.78, 0.002, false);
      const n = wedge ? 6 : 5;
      for (let k = 0; k < n; k++) mk(box, mats.groove, blade, 0, h * 0.14 + k * (h * 0.62 / n), -0.0018, w * 0.74, 0.0013, 0.0009, false);
      mk(cyl, mats.steel, g, -0.002, 0.004, FACE_Z + 0.012, 0.0095, 0.05, 0.0095);
    }
  }

  // ---- setClub / solve the setup ---------------------------------------------------------------------------
  function setArm(row, arm) {
    const len = arm.length();
    row[1 + I.ax] = arm.x / len; row[1 + I.ay] = arm.y / len; row[1 + I.az] = arm.z / len; row[1 + I.e] = len / REACH;
  }
  function putterRow(p, roll, th, dz) {
    const r = BACK[4].slice(); r[0] = p;
    r[1 + I.px] = 0.0; r[1 + I.hy] = 0.9; r[1 + I.bend] = 0.02; r[1 + I.hpit] = 1.05; r[1 + I.lfy] = 0.1; r[1 + I.rfy] = -0.04;
    r[1 + I.roll] = roll; r[1 + I.th] = th; r[1 + I.hpit] = 1.05;
    r.dz = dz; return r;
  }
  function setClub(c) {
    isPutter = !!c.putter;
    const L = LEN[c.id] || 0.94, lie = (LIE[c.id] || 62) * PI / 180;
    handLen = L - 0.12;
    stanceHalfNow = isPutter ? 0.115 : ({ D: 0.215, '3W': 0.205, '5H': 0.19 })[c.id] || (c.loft >= 42 ? 0.15 : 0.17);
    const bz = isPutter ? -0.02 : ({ D: -0.15, '3W': -0.12, '5H': -0.07 })[c.id] ?? (c.loft >= 42 ? 0.03 : -0.02);
    const leanA = isPutter ? 0.04 : c.loft >= 42 ? 0.1 : 0.04, leanI = isPutter ? 0.06 : c.id === 'D' ? 0.06 : c.id === '3W' ? 0.1 : c.loft >= 42 ? 0.22 : 0.17;
    const uA = V(-Math.cos(lie), Math.sin(lie), -leanA).normalize(), uI = V(-Math.cos(lie), Math.sin(lie), -leanI).normalize();
    const Sy = 0.04, Sz = bz + 0.035;
    backTab = BACK.map(r => r.slice()); fwdTab = FWD.map(r => r.slice());
    if (isPutter) {
      backTab = [putterRow(-1, -0.10, -0.17, 0.095), putterRow(-0.5, -0.07, -0.12, 0.067), putterRow(0, 0, 0, 0)];
      fwdTab = [putterRow(0, 0, 0, 0), putterRow(0.5, 0.07, 0.12, -0.067), putterRow(1, 0.10, 0.17, -0.095)];
    }
    const pAddr = mkPose(), pImp = mkPose();
    evalTable(backTab, 0, pAddr.ch, true, true); evalTable(fwdTab, 0, pImp.ch, true, true);
    tiltA = isPutter ? 0.80 : clamp(0.64 - (L - 0.945) * 0.7, 0.5, 0.7);
    let bx = 0.7;
    for (let it = 0; it < 3; it++) {
      body(pImp);
      const hy = Sy + uI.y * handLen, hz = Sz + uI.z * handLen;
      const dy = hy - shLp.y, dz = hz - shLp.z;
      const dx = Math.sqrt(Math.max(0.0025, 0.47 * 0.47 - dy * dy - dz * dz));
      bx = shLp.x + dx - uI.x * handLen + 0.05;
      let best = tiltA, bestErr = 1e9;
      for (let t = 0.3; t <= 1.0001; t += 0.01) {
        tiltA = t; body(pAddr);
        const ha = v1.set(bx - 0.05 + uA.x * handLen, Sy + uA.y * handLen, Sz + 0.012 + uA.z * handLen);
        const err = Math.abs(ha.distanceTo(shLp) - (isPutter ? 0.38 : 0.45));
        if (err < bestErr) { bestErr = err; best = t; }
      }
      tiltA = best;
    }
    ballLocal.set(bx, 0.03, bz);
    body(pAddr);
    addrHands.set(bx - 0.05 + uA.x * handLen, Sy + uA.y * handLen, Sz + 0.012 + uA.z * handLen);
    addrArm.copy(addrHands).sub(shLp);
    body(pImp);
    impArm.set(bx - 0.05 + uI.x * handLen, Sy + uI.y * handLen, Sz + uI.z * handLen).sub(shLp);
    if (isPutter) {
      for (const tab of [backTab, fwdTab]) for (const r of tab) {
        const arm = (tab === backTab ? addrArm : impArm).clone(); arm.z += r.dz; setArm(r, arm);
      }
    } else { setArm(backTab[4], addrArm); setArm(fwdTab[0], impArm); }
    base.A = makeBase(uA.clone().negate(), V(0, 0, -1));
    base.I = makeBase(uI.clone().negate(), V(0, 0, -1));
    shaft.position.y = -0.1; shaft.scale.y = handLen + 0.1;
    headHolder.position.set(0, handLen, 0);
    buildHead(c);
    clubBasis(base.I.d, base.I.n, qImpact); headHolder.quaternion.copy(qImpact).invert();
    trans = null;
    applyPhase(curPhase, true);
  }

  // ---- phase handling --------------------------------------------------------------------------------------
  let curPhase = -0.06, prevPhase = -0.06, trans = null;
  const lastBlend = mkPose();
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function blendPoses(a, b, f, out) {
    for (let i = 0; i < N; i++) out.ch[i] = a.ch[i] + (b.ch[i] - a.ch[i]) * f;
    out.d.copy(a.d).lerp(b.d, f).normalize(); out.n.copy(a.n).lerp(b.n, f).normalize();
    return out;
  }
  function applyPhase(phase, instant) {
    samplePose(phase, poseCur);
    let P = poseCur;
    if (trans && !instant) {
      const f = (now() - trans.t0) / trans.dur;
      if (f >= 1) trans = null;
      else { blendPoses(trans.from, poseCur, f * f, poseTmp); P = poseTmp; }
    }
    applyPose(P, null, null);
    lastBlend.ch.set(P.ch); lastBlend.d.copy(P.d); lastBlend.n.copy(P.n);
  }
  // setPhase(p, {instant:true}) skips the internal downswing animation (the game jumps from the top of the
  // backswing straight to phase 0; the golfer plays the downswing itself over ~0.12 s).
  function setPhase(phase, opts) {
    const instant = !!(opts && opts.instant);
    if (instant) trans = null;
    else if (!trans && prevPhase < -0.25 && phase >= -0.001 && phase < 0.45) {
      trans = { from: mkPose(), t0: now(), dur: isPutter ? 0.14 : 0.12 };
      trans.from.ch.set(lastBlend.ch); trans.from.d.copy(lastBlend.d); trans.from.n.copy(lastBlend.n);
    }
    curPhase = phase; prevPhase = phase;
    applyPhase(phase, instant);
  }

  // ---- idle life -------------------------------------------------------------------------------------------
  const offs = { px: 0, pz: 0, tilt: 0, bend: 0 };
  function idle(t) {
    if (trans || curPhase > -0.04 || curPhase < -0.09) return;
    offs.pz = Math.sin(t * 0.55) * 0.008; offs.px = Math.sin(t * 0.37 + 1) * 0.004;
    offs.tilt = Math.sin(t * 1.25) * 0.006; offs.bend = Math.sin(t * 0.55 + 0.6) * 0.006;
    samplePose(curPhase, poseCur);
    applyPose(poseCur, offs, addrHands);        // hands stay on the ball line while the body breathes and sways
  }

  // place beside the ball so the ball sits at ballLocal; heading = aim direction {x,z}
  function placeAt(ballPos, heading, groundY) {
    const rx = -heading.z, rz = heading.x;
    root.rotation.set(0, Math.atan2(-rz, rx), 0);
    root.position.set(ballPos.x - (ballLocal.x * rx - ballLocal.z * heading.x), groundY, ballPos.z - (ballLocal.x * rz - ballLocal.z * heading.z));
    root.updateMatrixWorld(true);
  }

  function setColors(shirtHex, capHex) {
    if (shirtHex != null) mats.shirt.color.set(shirtHex);
    if (capHex != null) mats.cap.color.set(capHex);
  }

  // diagnostics: arm reach fraction and club-head position (root space) vs the ball for a phase
  function probe(phase) {
    setPhase(phase, { instant: true });
    root.updateMatrixWorld(true);
    const hd = root.worldToLocal(headHolder.getWorldPosition(new THREE.Vector3()));
    return { reachL: shLp.distanceTo(handsL) / REACH, reachR: shRp.distanceTo(handsR) / REACH, head: hd.toArray(), ball: ballLocal.toArray(), tilt: tiltA, rGrip: handR.position.distanceTo(handsR) };
  }

  setClub({ id: '7I', loft: 34 });
  setPhase(-0.06, { instant: true });
  return { root, setClub, setPhase, placeAt, setColors, idle, probe, get ballLocal() { return ballLocal; } };
}

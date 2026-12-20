// A simple articulated golfer (right-handed, seen from behind) driven by one number:
// phase -1 = top of backswing, 0 = impact, +1 = finish.  Arms are solved with two-bone IK.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UPPER = 0.34, FORE = 0.31;

const KEYS = [   // phase, hands (golfer-local: x toward ball, y up, z away from target), club direction hands->head
  [-1.00, V(0.00, 1.62, 0.34), V(-0.05, -0.12, -0.99)],
  [-0.80, V(0.05, 1.50, 0.38), V(-0.10, 1.00, -0.05)],
  [-0.55, V(0.20, 1.16, 0.28), V(0.10, 0.05, 1.00)],
  [-0.30, V(0.36, 0.97, 0.12), V(0.45, -0.65, 0.60)],
  [-0.06, null, null],                       // address (solved from the ball position)
  [0.00, null, null],                        // impact
  [0.25, V(0.20, 1.02, -0.26), V(0.30, -0.40, -0.85)],
  [0.55, V(-0.02, 1.36, -0.40), V(-0.10, 0.60, -0.80)],
  [0.80, V(-0.12, 1.55, -0.36), V(-0.30, 0.90, 0.20)],
  [1.00, V(-0.10, 1.50, -0.32), V(-0.50, -0.50, 0.70)],
];
const UP = V(0, 1, 0);

export function createGolfer() {
  const root = new THREE.Group();
  const mats = {
    skin: new THREE.MeshStandardMaterial({ color: 0xc98a5b, roughness: 0.7 }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x2fcf95, roughness: 0.75 }),
    pants: new THREE.MeshStandardMaterial({ color: 0x2b3a5c, roughness: 0.8 }),
    cap: new THREE.MeshStandardMaterial({ color: 0xe5455b, roughness: 0.7 }),
    shoe: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5 }),
    glove: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.3 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 0.85, roughness: 0.28 }),
  };
  const add = (m, parent = root) => { m.castShadow = true; parent.add(m); return m; };

  const pelvis = new THREE.Group(); root.add(pelvis);
  const spine = new THREE.Group(); pelvis.add(spine);
  const chest = new THREE.Group(); spine.add(chest);
  chest.position.y = 0.34;
  const hipMesh = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.1, 6, 12), mats.pants), pelvis); hipMesh.rotation.x = Math.PI / 2; hipMesh.scale.set(1, 0.85, 1.15); hipMesh.position.y = 0.0;
  const torso = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 8, 16), mats.shirt), chest); torso.position.y = 0.2; torso.scale.set(0.85, 1, 1.28);
  const neck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), mats.skin), chest); neck.position.y = 0.5;
  const head = new THREE.Group(); chest.add(head); head.position.y = 0.6;
  add(new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 16), mats.skin), head).scale.set(0.95, 1.08, 0.95);
  const capDome = add(new THREE.Mesh(new THREE.SphereGeometry(0.112, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.cap), head); capDome.position.y = 0.03;
  const brim = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 20, 1, false, -Math.PI * 0.3, Math.PI * 0.6), mats.cap), head); brim.position.set(0.09, 0.03, 0); brim.rotation.z = -0.12; brim.scale.set(1.2, 1, 1);
  const button = add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), mats.shirt), head); button.position.y = 0.145;

  const shoulderL = new THREE.Object3D(), shoulderR = new THREE.Object3D();   // anchors (chest-local)
  shoulderL.position.set(0, 0.42, -0.22); shoulderR.position.set(0, 0.42, 0.22); chest.add(shoulderL, shoulderR);
  const hipL = new THREE.Object3D(), hipR = new THREE.Object3D(); hipL.position.set(0, -0.02, -0.11); hipR.position.set(0, -0.02, 0.11); pelvis.add(hipL, hipR);

  // limbs are unit cylinders stretched between two points
  const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 12); limbGeo.translate(0, 0.5, 0);
  const jointGeo = new THREE.SphereGeometry(1, 12, 10);
  function limb(mat, r0) { const m = new THREE.Mesh(limbGeo, mat); m.castShadow = true; m.userData.r = r0; root.add(m); return m; }
  function joint(mat, r) { const m = new THREE.Mesh(jointGeo, mat); m.scale.setScalar(r); m.castShadow = true; root.add(m); return m; }
  const L = {
    uaL: limb(mats.shirt, 0.055), faL: limb(mats.skin, 0.043), uaR: limb(mats.shirt, 0.055), faR: limb(mats.skin, 0.043),
    thL: limb(mats.pants, 0.085), shL: limb(mats.pants, 0.065), thR: limb(mats.pants, 0.085), shR: limb(mats.pants, 0.065),
  };
  const J = { eL: joint(mats.skin, 0.045), eR: joint(mats.skin, 0.045), hL: joint(mats.glove, 0.05), hR: joint(mats.skin, 0.048), kL: joint(mats.pants, 0.075), kR: joint(mats.pants, 0.075),
    sL: joint(mats.shirt, 0.06), sR: joint(mats.shirt, 0.06) };
  const shoeL = add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), mats.shoe)), shoeR = add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), mats.shoe));

  // club
  const club = new THREE.Group(); root.add(club);
  const shaft = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0075, 1, 8), mats.steel), club); shaft.geometry.translate(0, 0.5, 0);
  const grip = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.011, 0.26, 10), mats.grip), club); grip.position.y = 0.13;
  const headHolder = new THREE.Group(); club.add(headHolder);
  let headMesh = null, clubLen = 0.94, ballX = 0.88, ballLocal = V(0.88, 0.03, -0.02);

  const kq = KEYS.map(() => new THREE.Quaternion());
  let keyHands = [], keyDir = [];
  const tmpQ = new THREE.Quaternion();

  function setClub(c) {
    const putter = c.putter;
    clubLen = ({ D: 1.17, '3W': 1.12, '5H': 1.04, '5I': 0.98, '6I': 0.965, '7I': 0.945, '8I': 0.93, '9I': 0.915, PW: 0.9, SW: 0.89, PT: 0.86 })[c.id] || 0.94;
    const handsI = V(0.44, putter ? 0.88 : 0.82, putter ? -0.02 : -0.06);
    ballX = handsI.x + Math.sqrt(Math.max(0.01, clubLen * clubLen - Math.pow(handsI.y - 0.03, 2)));
    ballLocal.set(ballX, 0.03, -0.0);
    const handsA = V(0.40, putter ? 0.9 : 0.86, putter ? -0.02 : -0.04);
    const dI = ballLocal.clone().sub(handsI).normalize(), dA = ballLocal.clone().sub(handsA).normalize();
    keyHands = KEYS.map((k, i) => i === 4 ? handsA : i === 5 ? handsI : k[1]);
    keyDir = KEYS.map((k, i) => i === 4 ? dA : i === 5 ? dI : k[2].clone().normalize());
    keyDir.forEach((d, i) => kq[i].setFromUnitVectors(V(0, 1, 0), d));
    shaft.scale.y = clubLen; grip.position.y = clubLen - 0.13; grip.scale.set(1, 1, 1); grip.position.y = 0.13;
    headHolder.clear();
    headHolder.position.set(0, clubLen, 0);
    let g;
    if (c.id === 'D' || c.id === '3W') { g = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mats.headMat); g.scale.set(1.35, 0.8, 1.1); g.position.set(0.02, 0.015, 0); }
    else if (putter) { g = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.11), mats.headMat); g.position.set(0.02, 0.005, 0); }
    else { g = new THREE.Mesh(new THREE.BoxGeometry(0.03 + c.loft * 0.0004, 0.034, 0.1), mats.headMat); g.position.set(0.012, 0.012, 0); g.rotation.z = -0.1 - c.loft * 0.004; }
    g.castShadow = true; headHolder.add(g); headMesh = g;
    // head sits at the club end; the shaft's direction is local +y, flipped when oriented from hands toward head
    club.userData.len = clubLen;
  }

  const hands = V(), dir = V(), shL = V(), shR = V(), poleL = V(), poleR = V();
  const q1 = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const ease = (t) => t * t * (3 - 2 * t);

  function samplePose(phase) {
    phase = Math.max(-1, Math.min(1, phase));
    let i = 0; while (i < KEYS.length - 2 && phase > KEYS[i + 1][0]) i++;
    const a = KEYS[i][0], b = KEYS[i + 1][0], t = ease((phase - a) / (b - a));
    hands.copy(keyHands[i]).lerp(keyHands[i + 1], t);
    qa.copy(kq[i]).slerp(kq[i + 1], t); dir.set(0, 1, 0).applyQuaternion(qa);
    return qa;
  }

  function twoBone(root0, target, pole, l1, l2, out) {
    const d = target.clone().sub(root0); let len = d.length();
    const max = (l1 + l2) * 0.995; if (len > max) { d.multiplyScalar(max / len); len = max; }
    const dn = d.clone().normalize();
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const pl = pole.clone().sub(dn.clone().multiplyScalar(pole.dot(dn))).normalize();
    out.copy(root0).addScaledVector(dn, a).addScaledVector(pl, h);
    return root0.clone().add(d);
  }
  function place(mesh, a, b, r) {
    const d = b.clone().sub(a), len = d.length() || 1e-4;
    mesh.position.copy(a); mesh.scale.set(r, len, r);
    mesh.quaternion.setFromUnitVectors(UP, d.clone().normalize());
  }

  const elbL = V(), elbR = V(), knL = V(), knR = V();
  function setPhase(phase, opts = {}) {
    samplePose(phase);
    const p = phase;
    // body turn
    const yawChest = p < 0 ? -1.52 * Math.pow(-p, 0.9) : 1.75 * Math.min(1, p / 0.7);
    const yawPelvis = p < 0 ? -0.72 * Math.pow(-p, 0.9) : 1.45 * Math.min(1, p / 0.65);
    pelvis.rotation.set(0, yawPelvis, 0); pelvis.position.set(p < 0 ? 0.0 : 0.0, 0.96, p < 0 ? 0.07 * -p : -0.1 * Math.min(1, p / 0.5));
    spine.rotation.set(0, 0, -0.55 + (p > 0.55 ? (p - 0.55) * 0.9 : 0)); spine.rotation.x = 0.0;
    chest.rotation.set(0, yawChest - yawPelvis, 0);
    head.rotation.set(0, -(yawChest) * (p < 0.25 ? 0.62 : 0.0) + (p > 0.25 ? -yawChest * 0.62 * Math.max(0, 1 - (p - 0.25) / 0.2) : 0) + (p > 0.45 ? 0.9 * Math.min(1, (p - 0.45) / 0.4) : 0) - yawChest * 0 , 0.0);
    head.rotation.z = p > 0.45 ? 0.5 * Math.min(1, (p - 0.45) / 0.5) : 0.35;
    root.updateMatrixWorld(true);
    // shoulders in root-local
    chest.getWorldPosition(shL); root.worldToLocal(shL);
    shoulderL.getWorldPosition(shL); root.worldToLocal(shL); shoulderR.getWorldPosition(shR); root.worldToLocal(shR);
    const cq = new THREE.Quaternion(); chest.getWorldQuaternion(cq);
    const rq = new THREE.Quaternion(); root.getWorldQuaternion(rq); cq.premultiply(rq.invert());
    poleL.set(-0.15, -1, -0.65).applyQuaternion(cq); poleR.set(-0.15, -1, 0.65).applyQuaternion(cq);
    // hands: grip hands sit together slightly apart along the club
    const hL = hands.clone(), hR = hands.clone().addScaledVector(dir, 0.1);   // left hand on top, right hand below
    const eL = twoBone(shL, hL, poleL, UPPER, FORE, elbL), eR = twoBone(shR, hR, poleR, UPPER, FORE, elbR);
    place(L.uaL, shL, elbL, 0.052); place(L.faL, elbL, eL, 0.04); place(L.uaR, shR, elbR, 0.052); place(L.faR, elbR, eR, 0.04);
    J.sL.position.copy(shL); J.sR.position.copy(shR); J.eL.position.copy(elbL); J.eR.position.copy(elbR); J.hL.position.copy(eL); J.hR.position.copy(eR);
    // club: shaft starts at the top hand
    club.position.copy(hands.clone().addScaledVector(dir, -0.17));
    club.quaternion.copy(qa);
    club.scale.set(1, 1, 1);
    shaft.scale.y = clubLen + 0.17;
    headHolder.position.set(0, clubLen + 0.17, 0);
    // legs
    const hipLw = V(), hipRw = V(); hipL.getWorldPosition(hipLw); root.worldToLocal(hipLw); hipR.getWorldPosition(hipRw); root.worldToLocal(hipRw);
    const footL = V(0.02 + (p > 0.3 ? 0.04 : 0), 0.04, -0.2 - (p > 0.3 ? 0.02 : 0)), footR = V(-0.02, 0.04 + (p > 0.45 ? 0.07 * Math.min(1, (p - 0.45) / 0.3) : 0), 0.2);
    const kL = twoBone(hipLw, footL.clone().setY(footL.y + 0.07), V(1, 0, -0.2), 0.43, 0.42, knL), kR = twoBone(hipRw, footR.clone().setY(footR.y + 0.07), V(1, 0, 0.2), 0.43, 0.42, knR);
    place(L.thL, hipLw, knL, 0.08); place(L.shL, knL, kL, 0.062); place(L.thR, hipRw, knR, 0.08); place(L.shR, knR, kR, 0.062);
    J.kL.position.copy(knL); J.kR.position.copy(knR);
    shoeL.position.set(footL.x + 0.05, 0.04, footL.z); shoeR.position.set(footR.x + 0.05, footR.y, footR.z);
    shoeL.rotation.y = p > 0.3 ? 0.3 : 0; shoeR.rotation.z = p > 0.45 ? 0.6 * Math.min(1, (p - 0.45) / 0.3) : 0;
  }

  // place beside the ball so the ball sits at ballLocal; heading = aim direction {x,z}
  function placeAt(ballPos, heading, groundY) {
    const rx = -heading.z, rz = heading.x;                     // right of the aim direction = where the golfer faces
    root.position.set(ballPos.x - rx * ballLocal.x, groundY, ballPos.z - rz * ballLocal.x);
    root.rotation.set(0, Math.atan2(-rz, rx), 0);   // rotation.y maps local +x to (cos, 0, -sin); we want (rx, 0, rz)
    root.updateMatrixWorld(true);
  }

  setClub({ id: '7I', loft: 34 });
  setPhase(-0.06);
  return { root, setClub, setPhase, placeAt, get ballLocal() { return ballLocal; } };
}

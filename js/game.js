// Game flow: players, turns, swing input, shot simulation, camera, scoring.
import * as THREE from 'three';
import * as P from './physics.js';
import { HOLES, buildCourse } from './course.js';
import { createWorld, buildHole, scatterGrass, animateScene, SUN_DIR } from './scene.js';
import { createGolfer } from './golfer.js';
import { createCameraInput } from './camera.js';
import { createGamepad } from './gamepad.js';
import { sfx } from './sound.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEG = Math.PI / 180;
const yd = (m) => m / P.YD, ft = (m) => m * 3.28084;
const PLAYER_COLORS = ['#ff5a6b', '#4aa8ff', '#ffd23f', '#5be08a'];

export function createGame() {
  const canvas = $('cv');
  const W = createWorld(canvas);
  const { scene, camera, renderer, sun } = W;
  const golfer = createGolfer(); scene.add(golfer.root);

  const G = {
    W, golfer, players: [], cur: 0, holeIdx: 0, course: null, state: 'menu', clubIdx: 0, aim: 0, baseHeading: 0,
    ball: null, wind: { x: 0, z: 0, speed: 0 }, shotStart: null, lastResult: null, order: [], tShot: 0, cam: { pos: new THREE.Vector3(0, 3, 10), look: new THREE.Vector3(0, 1, 0) },
    camMode: 'address', phase: -0.06, followT: 0, putAssist: true, shotsLog: [], paused: false, settleT: 0,
  };

  // ---------- ball + helpers ----------
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x333333 }));
  ballMesh.castShadow = true; scene.add(ballMesh);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; scene.add(blob);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false, map: null, color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); glow.visible = false; scene.add(glow);
  const trailN = 1400, trailPos = new Float32Array(trailN * 3);
  const trailCol = new Float32Array(trailN * 3);
  const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3)); trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3)); trailGeo.setDrawRange(0, 0);
  let trailCount = 0;
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, '#fff'); gr.addColorStop(0.55, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false, size: 0.9, map: dotTex, transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true, fog: false, alphaTest: 0.02 })); trail.frustumCulled = false; scene.add(trail);
  glow.material.map = dotTex; glow.material.needsUpdate = true;
  // roll trail (cyan dots behind a rolling ball, so you can follow it on the green) + a pulsing ring under the ball
  const rollN = 1400, rollPos = new Float32Array(rollN * 3), rollGeo = new THREE.BufferGeometry(); rollGeo.setAttribute('position', new THREE.BufferAttribute(rollPos, 3)); rollGeo.setDrawRange(0, 0);
  let rollCount = 0; const lastRoll = { x: 0, z: 0, ok: false };
  const rollMat = new THREE.PointsMaterial({ toneMapped: false, color: 0x2ff0ff, size: 0.08, map: dotTex, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: true, fog: false, alphaTest: 0.02 });
  const rollPts = new THREE.Points(rollGeo, rollMat); rollPts.frustumCulled = false; scene.add(rollPts);
  const ringGeo = new THREE.RingGeometry(0.72, 1, 36); ringGeo.rotateX(-Math.PI / 2);
  const rollRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x2ff0ff, toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: false })); rollRing.visible = false; rollRing.renderOrder = 5; scene.add(rollRing);
  function pushRoll(p) {
    const gy = G.course ? G.course.height(p.x, p.z) + 0.025 : p.y;
    let n = 1; if (lastRoll.ok) { const dd = Math.hypot(p.x - lastRoll.x, p.z - lastRoll.z); if (dd < 0.05) return; n = Math.min(8, Math.ceil(dd / 0.09)); }
    for (let k = 1; k <= n && rollCount < rollN; k++) { const f = lastRoll.ok ? k / n : 1, x = lastRoll.ok ? lastRoll.x + (p.x - lastRoll.x) * f : p.x, z = lastRoll.ok ? lastRoll.z + (p.z - lastRoll.z) * f : p.z; rollPos[rollCount * 3] = x; rollPos[rollCount * 3 + 1] = G.course.height(x, z) + 0.025; rollPos[rollCount * 3 + 2] = z; rollCount++; }
    lastRoll.x = p.x; lastRoll.z = p.z; lastRoll.ok = true; rollGeo.setDrawRange(0, rollCount); rollGeo.attributes.position.needsUpdate = true;
  }
  const AIMN = 34;
  const aimGeo = new THREE.BufferGeometry(); aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIMN * 3), 3));
  const aimPts = new THREE.Points(aimGeo, new THREE.PointsMaterial({ color: 0xfff6c0, size: 0.34, map: dotTex, transparent: true, depthWrite: false, opacity: 0.9, sizeAttenuation: true, fog: false, alphaTest: 0.02 }));
  aimPts.frustumCulled = false; scene.add(aimPts);
  const putGeo = new THREE.BufferGeometry(); putGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90 * 3), 3));
  const putPts = new THREE.Points(putGeo, new THREE.PointsMaterial({ color: 0x7dffb0, size: 0.1, map: dotTex, transparent: true, depthWrite: false, sizeAttenuation: true, fog: false }));
  putPts.frustumCulled = false; putPts.visible = false; scene.add(putPts);
  const otherBalls = [];
  const targetFlag = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.8, 4), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85, fog: false }));
  targetFlag.rotation.x = Math.PI; scene.add(targetFlag);

  const course = () => G.course;
  const curPlayer = () => G.players[G.cur];
  const club = () => P.CLUBS[G.clubIdx];
  const heading = () => { const a = (G.baseHeading + G.aim) * DEG; return { x: Math.sin(a), z: -Math.cos(a) }; };

  function world() {
    const c = G.course;
    return {
      wind: G.wind, height: c.height, normal: c.normal, surface: c.surface,
      tree(b) {
        const id = c.treeHit(b.p.x, b.p.y, b.p.z);
        if (id >= 0 && id !== b.lastTree) {
          b.lastTree = id; b.treeHits = (b.treeHits || 0) + 1;
          const k = 0.28 + Math.random() * 0.12;
          b.v.x = b.v.x * k + (Math.random() - 0.5) * 3; b.v.z = b.v.z * k + (Math.random() - 0.5) * 3; b.v.y = Math.min(b.v.y * 0.2, -1.5);
          b.back *= 0.3; b.side *= 0.3; b.hitTree = true; b.event = 'tree';
        }
      },
    };
  }

  // ---------- course / hole lifecycle ----------
  async function loadHole(i) {
    $('loading').classList.add('on'); $('loadMsg').textContent = `Building ${HOLES[i].name}…`;
    await new Promise(r => setTimeout(r, 40));
    G.holeIdx = i; G.course = buildCourse(i);
    buildHole(W, G.course);
    const w = G.course.winds(); G.wind = w;
    await new Promise(r => setTimeout(r, 10));
    for (const p of G.players) { p.ball = { x: G.course.H.tee.x, z: G.course.H.tee.z }; p.lie = 'tee'; p.strokes = 0; p.holed = false; p.last = null; p.pen = 0; }
    // honours: best score on the previous hole goes first
    G.order = G.players.map((p, k) => k);
    if (i > 0) G.order.sort((a, b) => (G.players[a].scores[i - 1] - G.players[b].scores[i - 1]) || (a - b));
    G.teeQueue = [...G.order];
    $('loading').classList.remove('on');
    refreshHud();
    sfx.ambient(true);
    nextTurn(true);
  }

  function pinPos() { return G.course.H.pin; }
  function distToPin(p) { return Math.hypot(p.x - pinPos().x, p.z - pinPos().z); }

  function nextTurn(first) {
    // who plays: tee queue first, then farthest from the hole
    let who = -1;
    if (G.teeQueue.length) who = G.teeQueue.shift();
    else {
      const live = G.players.map((p, k) => k).filter(k => !G.players[k].holed);
      if (!live.length) return endHole();
      who = live.sort((a, b) => distToPin(G.players[b].ball) - distToPin(G.players[a].ball))[0];
    }
    G.cur = who;
    const p = curPlayer();
    p.lie = p.lie || 'tee';
    G.shotStart = { x: p.ball.x, z: p.ball.z };
    // default aim
    G.baseHeading = defaultHeading(p.ball); G.aim = 0;
    autoClub(p);
    G.state = 'address'; G.camMode = 'address'; G.phase = -0.06; G.drag = null; G.charge = null;
    G.ball = null; trailCount = 0; rollCount = 0; lastRoll.ok = false; rollGeo.setDrawRange(0, 0); trailGeo.setDrawRange(0, 0); $('result').classList.remove('on');
    snapCamera();
    placeGolfer();
    scatterGrass(W, p.ball.x, p.ball.z, heading());
    refreshHud(); updateAim(); updateDropBtn();
    if (G.players.length > 1) toast(`${p.name}'s turn`, p.color, 1400);
  }

  function defaultHeading(b) {
    const c = G.course, H = c.H;
    const toPin = Math.atan2(H.pin.x - b.x, -(H.pin.z - b.z)) / DEG;
    const d = distToPin(b);
    if (c.surface(b.x, b.z) === 'green' || d < 215) return toPin;
    // aim along the fairway centre line ~ 200 m ahead
    let best = null;
    for (let s = 0; s <= 1; s += 0.004) {
      const pt = pathPoint(H.path, s);
      const dd = Math.hypot(pt.x - b.x, pt.z - b.z);
      if (pt.z < b.z - 20 && dd >= 228) { best = pt; break; }
      best = pt;
    }
    return Math.atan2(best.x - b.x, -(best.z - b.z)) / DEG;
  }
  function pathPoint(pts, s) {
    let total = 0; const L = [];
    for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); L.push(l); total += l; }
    let t = s * total;
    for (let i = 0; i < L.length; i++) { if (t <= L[i]) { const f = t / L[i]; return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f }; } t -= L[i]; }
    const e = pts[pts.length - 1]; return { x: e[0], z: e[1] };
  }

  function autoClub(p) {
    const lie = G.course.surface(p.ball.x, p.ball.z); p.lie = lie;
    const d = distToPin(p.ball);
    let id;
    if (lie === 'green') id = 'PT';
    else if (lie === 'sand') id = d > 60 ? '9I' : 'SW';
    else if (lie === 'tee' && G.course.H.par > 3) id = 'D';
    else {
      const c = G.course.surface(p.ball.x, p.ball.z) === 'rough' ? 0.88 : 1;
      id = 'SW';
      for (const cl of P.CLUBS) { if (cl.putter) continue; if (cl.id === 'D' && lie !== 'tee') continue; const car = P.quoteCarry(cl).carry * c; if (car >= d * 0.96) id = cl.id; }
      // pick the shortest club that still reaches
      let pick = null;
      for (const cl of [...P.CLUBS].reverse()) { if (cl.putter || (cl.id === 'D' && lie !== 'tee')) continue; if (P.quoteCarry(cl).carry * c >= d * 0.96) { pick = cl.id; break; } }
      id = pick || (lie === 'tee' ? 'D' : '3W');
      if (d < 22 && lie !== 'tee') id = 'SW';
    }
    G.clubIdx = P.CLUBS.findIndex(c => c.id === id);
    golfer.setClub(club());
  }

  function placeGolfer() {
    const p = curPlayer();
    const y = G.course.height(p.ball.x, p.ball.z);
    if (golfer.setColors) golfer.setColors(p.color, '#f4f4f0');
    golfer.placeAt({ x: p.ball.x, z: p.ball.z }, heading(), y);
    golfer.setPhase(G.phase);
    setBallMesh(p.ball.x, y + P.R, p.ball.z);
  }
  function setBallMesh(x, y, z) {
    ballMesh.position.set(x, y, z);
    const d = camera.position.distanceTo(ballMesh.position);
    const rolling = !!(G.ball && G.ball.mode === 'roll' && (G.state === 'flight' || G.state === 'result'));
    const s = Math.max(rolling ? P.R * 1.7 : P.R, d * (G.state === 'flight' || G.state === 'result' ? (rolling ? 0.0055 : 0.0036) : 0.0024));
    ballMesh.scale.setScalar(s);
    const gy = G.course ? G.course.height(x, z) : 0;
    blob.position.set(x, gy + 0.02, z); blob.scale.setScalar(Math.max(0.05, s * 1.3) * Math.max(0.4, 1 - (y - gy) / 40));
    blob.material.opacity = 0.38 * Math.max(0.15, 1 - (y - gy) / 60);
    const air = G.state === 'flight' && G.ball && G.ball.mode === 'air' && !G.ball.putt;
    glow.visible = air || rolling; glow.position.set(x, y, z); glow.material.color.set(rolling ? 0xffee99 : 0xffffff);
    glow.scale.setScalar(rolling ? Math.max(0.12, d * 0.024) : Math.max(0.5, d * 0.012));
    const ringOn = rolling || !!(G.ball && G.ball.putt && G.state === 'result' && G.ball.mode !== 'holed');
    rollRing.visible = ringOn; if (ringOn) { const r = Math.max(0.13, d * 0.04); rollRing.position.set(x, gy + 0.03, z); rollRing.scale.setScalar(r * (1 + 0.12 * Math.sin(performance.now() / 160))); }
    rollMat.size = clamp(d * 0.0045, 0.045, 0.24);
  }

  // ---------- aim / club ----------
  function updateAim() {
    const p = curPlayer(); if (!p || !G.course) return;
    const h = heading(), c = G.course;
    const pos = aimGeo.attributes.position.array;
    for (let i = 0; i < AIMN; i++) {
      const d = 4 + i * 3.1;
      const x = p.ball.x + h.x * d, z = p.ball.z + h.z * d;
      pos[i * 3] = x; pos[i * 3 + 1] = c.height(x, z) + 0.12; pos[i * 3 + 2] = z;
    }
    aimGeo.attributes.position.needsUpdate = true;
    aimPts.visible = G.state === 'address' || G.state === 'swing';
    const cl = club(), q = P.quoteCarry(cl);
    G.quote = q;
    if (!cl.putter) {
      const lieF = P.LIE[p.lie] ?? 1; const cr = q.carry * (0.4 + 0.6 * lieF) * 1.0;
      const tx = p.ball.x + h.x * cr, tz = p.ball.z + h.z * cr;
      targetFlag.visible = G.state === 'address';
      targetFlag.position.set(tx, c.height(tx, tz) + 1.2, tz);
      G.carryEst = cr;
    } else { targetFlag.visible = false; greenRead(); }
    refreshHud();
  }

  // Read the green: find the pace that just reaches the cup on a dead-aim line, report slope and break.
  function greenRead() {
    const p = curPlayer(), c = G.course; if (!p || !c || G.state !== 'address') return;
    const pin = pinPos(), dist = Math.hypot(pin.x - p.ball.x, pin.z - p.ball.z);
    if (dist > 30 || c.surface(p.ball.x, p.ball.z) !== 'green') { $('putInfo').classList.remove('on'); return; }
    const h = heading(), wd = world();
    const roll = (v) => {
      const b = { p: { x: p.ball.x, y: c.height(p.ball.x, p.ball.z) + P.R, z: p.ball.z }, v: { x: h.x * v, y: 0, z: h.z * v }, heading: h, back: 0, side: 0, mode: 'roll', t: 0 };
      for (let i = 0; i < 900 && b.mode === 'roll'; i++) P.stepBall(b, 0.01, wd);
      return b;
    };
    const along = (b) => (b.p.x - p.ball.x) * h.x + (b.p.z - p.ball.z) * h.z;
    let lo = 0.3, hi = 9; const want = Math.min(dist, 29) + 0.25;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; (along(roll(m)) < want ? lo = m : hi = m); }
    const b = roll((lo + hi) / 2);
    const lat = (b.p.x - pin.x) * (-h.z) + (b.p.z - pin.z) * h.x; // + = ball ends right of the cup
    const dh = c.height(pin.x, pin.z) - c.height(p.ball.x, p.ball.z);
    const inch = Math.abs(lat) / 0.0254, brk = inch < 2 ? 'straight' : Math.round(inch) + ' in ' + (lat > 0 ? 'left' : 'right');
    // ball ends right of the cup => the putt breaks left to right on that line => aim left; word it as the break direction
    const slope = Math.abs(dh) < 0.05 ? 'flat' : dh > 0 ? 'uphill' : 'downhill';
    G.putRead = { dist, lat, dh, pace: (lo + hi) / 2 };
    const el = $('putInfo'); el.textContent = ft(dist).toFixed(0) + ' ft · ' + slope + ' · ' + (inch < 2 ? 'straight' : (lat > 0 ? 'breaks left→right ' : 'breaks right→left ') + Math.round(inch) + ' in');
    el.classList.add('on');
  }
  function setAim(a) { G.aim = clamp(a, -120, 120); const p = curPlayer(); placeGolfer(); updateAim(); showAimChip(); }
  function setClub(i) {
    if (G.state !== 'address') return;
    G.clubIdx = clamp(i, 0, P.CLUBS.length - 1); golfer.setClub(club()); placeGolfer(); updateAim(); sfx.tick();
  }

  // ---------- HUD ----------
  function refreshHud() {
    if (!G.course) return;
    const H = G.course.H, p = curPlayer();
    $('holeName').textContent = H.name; $('holePar').textContent = 'Par ' + H.par;
    $('holeYds').textContent = Math.round(yd(G.course.pinDist)) + ' yd';
    if (p) {
      $('strokes').textContent = p.strokes + (p.pen ? ` (+${p.pen})` : '');
      const d = distToPin(p.ball);
      $('distPin').textContent = p.lie === 'green' || d < 40 ? `${ft(d).toFixed(0)} ft` : `${yd(d).toFixed(0)} yd`;
      $('lie').textContent = P.SURF[p.lie]?.name || '';
      $('whoName').textContent = p.name; $('whoName').style.color = p.color;
    }
    const w = G.wind, mph = w.speed / P.MPH;
    $('windSpd').textContent = mph.toFixed(0) + ' mph';
    // arrow shows the wind direction relative to the current aim
    const hd = heading(); const ang = Math.atan2(w.x, -w.z) - Math.atan2(hd.x, -hd.z);
    $('windArrow').style.transform = `rotate(${ang}rad)`;
    const cl = club();
    $('clubName').textContent = cl.name;
    $('clubCarry').textContent = cl.putter ? 'Putt' : `${Math.round(yd(G.carryEst || 0))} yd carry`;
    $('clubLoft').textContent = cl.putter ? '' : cl.loft + '°';
    const list = $('clubList');
    if (!list.children.length) {
      P.CLUBS.forEach((c, i) => { const b = document.createElement('button'); b.textContent = c.short; b.onclick = () => setClub(i); b.dataset.i = i; list.appendChild(b); });
    }
    [...list.children].forEach((b, i) => b.classList.toggle('on', i === G.clubIdx));
    document.body.classList.toggle('solo', G.players.length < 2);
    const pl = $('players'); pl.innerHTML = '';
    G.players.forEach((q, k) => {
      const r = document.createElement('div'); r.className = 'prow' + (k === G.cur ? ' on' : '');
      r.innerHTML = `<i style="background:${q.color}"></i><span>${q.name}</span><b>${q.holed ? '✓ ' : ''}${q.strokes + q.pen}</b>`;
      pl.appendChild(r);
    });
  }
  let toastT = 0;
  function toast(msg, color, ms = 1800) { const t = $('toast'); t.textContent = msg; t.style.setProperty('--tc', color || '#5be08a'); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

  // ---------- swing ----------
  const fx = $('fx'), fg = fx.getContext('2d');
  function resize() {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, 2);
    renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    fx.width = w * pr; fx.height = h * pr; fx.style.width = w + 'px'; fx.style.height = h + 'px'; fg.setTransform(pr, 0, 0, pr, 0, 0);
    camera.aspect = w / h; camera.fov = w / h < 1.2 ? 62 : 48; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  const maxBack = () => Math.min(innerHeight * 0.36, 300);
  function onDown(e) {
    sfx.unlock();
    if (G.state !== 'address') return;
    if (G.bird || G.inputMode === 'camera' || G.inputMode === 'pad') return;
    if (e.target.closest('.panel,button,input')) return;
    G.drag = { x0: e.clientX, y0: e.clientY, t0: performance.now(), peakY: e.clientY, peakX: e.clientX, tPeak: performance.now(), stage: 'back', pts: [{ x: e.clientX, y: e.clientY, t: performance.now() }], back: 0 };
    canvas.setPointerCapture?.(e.pointerId);
  }
  function onMove(e) {
    const d = G.drag; if (!d || G.state !== 'address') return;
    const now = performance.now(), x = e.clientX, y = e.clientY;
    d.pts.push({ x, y, t: now }); if (d.pts.length > 200) d.pts.shift();
    if (d.stage === 'back') {
      if (y > d.peakY) { d.peakY = y; d.peakX = x; d.tPeak = now; }
      d.back = clamp((d.peakY - d.y0) / maxBack(), 0, 1.15);
      if (d.back > 0.1 && y < d.peakY - 14) { d.stage = 'down'; }
    }
    if (d.stage === 'down') {
      if (y > d.peakY) { d.stage = 'back'; d.peakY = y; d.tPeak = now; }
      else if (y <= d.y0 + 3 && d.back > 0.08) { impactFromDrag(x, y, now); return; }
    }
    // backswing phase follows the pointer
    const cur = clamp((y - d.y0) / maxBack(), 0, 1.1);
    G.phase = -clamp(cur, 0, 1) * 1.0 - 0.06 * (1 - clamp(cur * 6, 0, 1));
    golfer.setPhase(G.phase);
    if (club().putter) putPreview(d.back);
  }
  function onUp() {
    const d = G.drag; if (!d) return; G.drag = null;
    if (G.state === 'address') { G.phase = -0.06; golfer.setPhase(G.phase); putPts.visible = false; }
  }
  function impactFromDrag(x, y, now) {
    const d = G.drag; G.drag = null;
    const tBack = Math.max(60, d.tPeak - d.t0), tDown = Math.max(40, now - d.tPeak);
    const ratio = tBack / tDown;
    // tempo: backswing roughly 2-3x longer than the downswing feels right; too slow or too hurried loses quality
    let quality = clamp(1 - Math.abs(Math.log(ratio / 2.2)) * 0.34, 0.55, 1);
    if (tDown > 1100) quality = Math.min(quality, 0.6);
    const H = innerHeight;
    const path = clamp((x - d.peakX) / (0.1 * H) * 4.2, -7, 7);
    const face = path + clamp((x - d.x0) / (0.05 * H), -1.2, 1.2) * 4.0;
    const power = clamp(d.back, 0.05, 1.1);
    fireShot({ power, path, face, quality });
  }
  function putPreview(back) {
    const p = curPlayer(), h = heading(), c = G.course;
    const v = putSpeed(back);
    const b = { p: { x: p.ball.x, y: c.height(p.ball.x, p.ball.z) + P.R, z: p.ball.z }, v: { x: h.x * v, y: 0, z: h.z * v }, heading: h, back: 0, side: 0, mode: 'roll', t: 0 };
    const wd = world(); const arr = putGeo.attributes.position.array; let n = 0, acc = 0, sx = b.p.x, sz = b.p.z;
    for (let i = 0; i < 700 && b.mode === 'roll' && n < 90; i++) {
      P.stepBall(b, 0.01, wd); acc += 0.01;
      if (acc >= 0.06) { acc = 0; arr[n * 3] = b.p.x; arr[n * 3 + 1] = b.p.y + 0.02; arr[n * 3 + 2] = b.p.z; n++; }
    }
    putGeo.setDrawRange(0, n); putGeo.attributes.position.needsUpdate = true; putPts.visible = G.putAssist;
    const dist = Math.hypot(b.p.x - sx, b.p.z - sz);
    $('putInfo').textContent = `${ft(dist).toFixed(0)} ft`; $('putInfo').classList.add('on');
  }
  const putSpeed = (power) => 7.2 * Math.pow(clamp(power, 0, 1.1), 1.35);

  // keyboard fallback: hold space to charge, release to swing
  addEventListener('keydown', (e) => {
    if (G.state === 'menu') return;
    const k = e.key;
    if (k === 'Tab') { e.preventDefault(); if (G.state === 'holeEnd') return; $('score').classList.toggle('on'); renderScorecard(); return; }
    if (G.state !== 'address') return;
    if (k === 'ArrowUp' || k === 'w') setClub(G.clubIdx - 1);
    else if (k === 'ArrowDown' || k === 's') setClub(G.clubIdx + 1);
    else if (k === 'ArrowLeft' || k === 'a') setAim(G.aim - (e.shiftKey ? 0.2 : 1));
    else if (k === 'ArrowRight' || k === 'd') setAim(G.aim + (e.shiftKey ? 0.2 : 1));
    else if (k === 'm' || k === 'M') setBird(!G.bird);
    else if (k === ' ' && G.bird) { e.preventDefault(); setBird(false); }
    else if (k === ' ' && !G.charge) { e.preventDefault(); G.charge = { t0: performance.now() }; }
    else if (k === 'p') { G.putAssist = !G.putAssist; toast('Putt line ' + (G.putAssist ? 'on' : 'off'), '#fff', 900); }
  });
  addEventListener('keyup', (e) => {
    if (e.key === ' ') releaseCharge();
  });
  function releaseCharge() {
    if (!(G.charge && G.state === 'address')) return;
    const t = (performance.now() - G.charge.t0) / 1000; G.charge = null;
    const power = clamp(t / 1.3, 0.1, 1);
    fireShot({ power, path: (Math.random() - 0.5) * 3, face: (Math.random() - 0.5) * 3, quality: 0.86 + Math.random() * 0.1 });
  }
  addEventListener('wheel', (e) => { if (G.state === 'address' && !e.target.closest('.panel')) { setClub(G.clubIdx + (e.deltaY > 0 ? 1 : -1)); } }, { passive: true });
  canvas.addEventListener('pointerdown', onDown); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);

  // ---------- shots ----------
  // swing: { power 0..1.1 | speedMph, path, face, quality }.  Tracker input supplies speedMph directly.
  function fireShot(sw) {
    if (G.state !== 'address') return;
    try { gp.rumble(sw.power != null ? sw.power : 0.6); } catch (e) {}
    const p = curPlayer(), c = G.course, cl = club(), h = heading();
    const gy = c.height(p.ball.x, p.ball.z);
    const lie = c.surface(p.ball.x, p.ball.z);
    const aim = G.baseHeading + G.aim;
    let b;
    if (cl.putter) {
      const v = sw.speedMph ? sw.speedMph * P.MPH * 0.35 : putSpeed(sw.power);
      const dir = aim + (sw.face || 0) * 0.5;
      const a = dir * DEG;
      b = { p: { x: p.ball.x, y: gy + P.R, z: p.ball.z }, v: { x: Math.sin(a) * v, y: 0, z: -Math.cos(a) * v }, heading: { x: Math.sin(a), z: -Math.cos(a) }, back: 0, side: 0, mode: 'roll', t: 0, carry: null, maxH: 0, bounces: 0,
        launchInfo: { ballSpeed: v, launch: 0, backspin: 0, sidespin: 0 }, putt: true };
    } else {
      const speed = sw.speedMph ?? sw.power * cl.speed;
      b = P.makeBall({ x: p.ball.x, y: gy + P.R, z: p.ball.z }, cl, { speedMph: speed, path: sw.path, face: sw.face, quality: sw.quality }, aim, lie);
    }
    b.sw = { ...sw, speedMph: sw.speedMph ?? (sw.power * cl.speed) }; b.lie = lie; b.club = cl; b.aimDeg = aim; b.startPos = { x: p.ball.x, z: p.ball.z };
    b.lastTree = -1; b.treeHits = 0;
    p.strokes++; p.last = { x: p.ball.x, z: p.ball.z, lie };
    G.ball = b; G.state = 'swing'; G.followT = 0; G.swingT = 0; G.contactDone = false; G.swingPhase0 = G.phase;
    putPts.visible = false; $('putInfo').classList.remove('on'); aimPts.visible = false; targetFlag.visible = false; $('hint').classList.remove('on');
    sfx.swing(sw.power ?? 0.8);
    refreshHud();
  }

  function stepSwing(dt) {
    // quick follow-through animation, then release the ball at contact
    G.swingT += dt;
    const dur = 0.55;
    const f = clamp(G.swingT / dur, 0, 1);
    G.phase = f * 1.0;
    golfer.setPhase(G.phase);
    if (!G.contactDone && G.swingT > 0.03) {
      G.contactDone = true;
      const b = G.ball;
      sfx.hit(b.putt ? 0.15 : clamp(b.launchInfo.ballSpeed / 70, 0.2, 1));
      G.state = 'flight'; G.camMode = 'flight'; G.flightT = 0; trailCount = 0; rollCount = 0; lastRoll.ok = false; rollGeo.setDrawRange(0, 0); pushTrail(b.p);
      if (!b.putt) G.camMode = 'flight'; else G.camMode = 'putt';
      G.settleT = 0; b.event = null;
    }
  }
  function pushTrail(p, sp = 60) {
    if (trailCount < trailN) { const t = clamp(sp / 65, 0, 1); trailCol[trailCount * 3] = 1; trailCol[trailCount * 3 + 1] = 0.2 + 0.5 * t; trailCol[trailCount * 3 + 2] = 0.8 - 0.7 * t; trailGeo.attributes.color.needsUpdate = true; trailPos[trailCount * 3] = p.x; trailPos[trailCount * 3 + 1] = p.y; trailPos[trailCount * 3 + 2] = p.z; trailCount++; trailGeo.setDrawRange(0, trailCount); trailGeo.attributes.position.needsUpdate = true; }
  }

  let trailAcc = 0;
  function stepFlight(dt) {
    const b = G.ball, wd = world(), c = G.course;
    G.flightT += dt;
    // follow-through plays on
    if (G.phase < 1) { G.swingT += dt; G.phase = clamp(G.swingT / 0.55, 0, 1); golfer.setPhase(G.phase); }
    let t = dt * (G.slowmo || 1);
    const stepDt = b.mode === 'air' ? 1 / 480 : 1 / 200;
    let guard = 0;
    while (t > 0 && guard++ < 400) {
      const s = Math.min(t, stepDt); t -= s;
      const prevMode = b.mode;
      P.stepBall(b, s, wd);
      if (b.mode === 'air' && !c.inBounds(b.p.x, b.p.z) && b.p.y < c.height(b.p.x, b.p.z) + 40) { /* keep flying until it lands */ }
      // cup
      if (b.mode !== 'air' || b.p.y < c.height(b.p.x, b.p.z) + 0.12) {
        const pin = pinPos(), dd = Math.hypot(b.p.x - pin.x, b.p.z - pin.z), sp = Math.hypot(b.v.x, b.v.z);
        if (b.mode !== 'holed') {
          if (b.mode === 'roll') {
            // real cup: the ball drops if it arrives slowly enough for how far off-centre it crosses; otherwise it lips out
            const R_CUP = 0.054;
            if (dd < R_CUP) {
              const vcap = 1.75 * (1 - dd / R_CUP) + 0.30;
              if (sp < vcap) { holeOut(b); break; }
              if (!b.lipped && sp < 3.4 && dd > 0.012) {
                b.lipped = true;
                // deflect off the far rim: turn the velocity away from the cup centre, lose some pace
                const ox = (b.p.x - pin.x) / dd, oz = (b.p.z - pin.z) / dd, k = 0.55 + 0.35 * (dd / R_CUP);
                const vx = b.v.x, vz = b.v.z;
                b.v.x = (vx + ox * sp * k) * 0.8; b.v.z = (vz + oz * sp * k) * 0.8;
                toast('Lip out!', '#ffd23f', 1200);
              }
            }
          } else if (dd < 0.075 && sp < 2.4) { holeOut(b); break; }
        }
      }
      if (prevMode === 'air' && b.mode !== 'air') {
        // first touchdown
        if (!b.landed) { b.landed = true; b.landT = b.t; sfx.thud(b.mode, c.surface(b.p.x, b.p.z)); G.camMode = 'land'; }
      }
      if (!c.inBounds(b.p.x, b.p.z) && b.mode !== 'air') { b.mode = 'oob'; break; }
      if (b.mode === 'stopped' || b.mode === 'water' || b.mode === 'oob' || b.mode === 'holed') break;
      trailAcc += s; if (trailAcc > 0.014) { trailAcc = 0; if (b.mode === 'air') pushTrail(b.p, Math.hypot(b.v.x, b.v.y, b.v.z)); else if (b.mode === 'roll') pushRoll(b.p); }
    }
    setBallMesh(b.p.x, b.p.y, b.p.z);
    if (b.mode === 'stopped' || b.mode === 'water' || b.mode === 'oob' || b.mode === 'holed') {
      G.settleT += dt; if (b.mode !== 'holed' && G.settleT > 0.2 || b.mode === 'holed') finishShot();
    }
    if (G.flightT > 45) { b.mode = 'stopped'; finishShot(); }
  }

  function holeOut(b) {
    b.mode = 'holed'; b.v.x = b.v.y = b.v.z = 0; const pin = pinPos();
    b.p.x = pin.x; b.p.z = pin.z; b.p.y = G.course.height(pin.x, pin.z) - 0.05; sfx.cup();
  }

  function finishShot() {
    if (G.state !== 'flight') return;
    const b = G.ball, p = curPlayer(), c = G.course, H = c.H;
    G.state = 'result';
    const res = { mode: b.mode };
    let msg = '', pen = 0;
    if (b.mode === 'holed') {
      p.holed = true; p.ball = { x: pinPos().x, z: pinPos().z };
      const sc = p.strokes + p.pen, diff = sc - H.par;
      msg = sc === 1 ? 'HOLE IN ONE!' : diff <= -3 ? 'ALBATROSS!' : diff === -2 ? 'EAGLE!' : diff === -1 ? 'BIRDIE!' : diff === 0 ? 'PAR' : diff === 1 ? 'BOGEY' : diff === 2 ? 'DOUBLE BOGEY' : '+' + diff;
      res.holed = msg; setBallMesh(pinPos().x, -5, pinPos().z); sfx.cheer(diff);
    } else if (b.mode === 'water') {
      pen = 1; p.pen++; msg = 'Water! +1 stroke';
      // drop at the point of entry (walk back toward the start)
      const s0 = b.startPos; let x = b.p.x, z = b.p.z; const dx = s0.x - x, dz = s0.z - z, L = Math.hypot(dx, dz) || 1;
      for (let i = 0; i < 400; i++) { const sf = c.surface(x, z); if (sf !== 'water' && sf !== 'sand') { break; } x += dx / L * 0.5; z += dz / L * 0.5; }
      x += dx / L * 3; z += dz / L * 3;
      p.ball = { x, z }; sfx.splash();
    } else if (b.mode === 'oob') {
      pen = 1; p.pen++; msg = 'Out of bounds! +1 stroke'; p.ball = { x: b.startPos.x, z: b.startPos.z }; p.strokes += 0;
    } else {
      p.ball = { x: b.p.x, z: b.p.z };
      const sf = c.surface(b.p.x, b.p.z);
      // tap-in: ball inside 1 ft of the cup on the green is conceded
      if (sf === 'green' && Math.hypot(b.p.x - pinPos().x, b.p.z - pinPos().z) < 0.3) { p.strokes++; p.holed = true; msg = 'Tap-in'; res.holed = 'Tap-in'; }
    }
    p.lie = c.surface(p.ball.x, p.ball.z);
    // stats
    const s0 = b.startPos, hd = { x: Math.sin(b.aimDeg * DEG), z: -Math.cos(b.aimDeg * DEG) };
    const dx = b.p.x - s0.x, dz = b.p.z - s0.z, along = dx * hd.x + dz * hd.z, off = dx * (-hd.z) + dz * hd.x;
    const carry = b.carry ? Math.hypot(b.carry.x - s0.x, b.carry.z - s0.z) : 0;
    G.lastResult = { player: p.name, club: b.club.short, total: Math.hypot(dx, dz), carry, offline: off, along, apex: b.maxH, ballSpeed: b.launchInfo.ballSpeed, launch: b.launchInfo.launch, spin: b.launchInfo.backspin, sw: b.sw, mode: b.mode, msg, pen, trees: b.treeHits, putt: b.putt, toPin: distToPin(p.ball) };
    G.shotsLog.push(G.lastResult);
    showResult(G.lastResult);
    if (!p.holed && p.strokes + p.pen >= H.par + 5) { p.holed = true; p.strokes = H.par + 5 - p.pen; toast('Pick up — max score', '#ffd23f', 2200); }
    G.nextAt = performance.now() + (b.mode === 'holed' ? 3400 : 3600);
    refreshHud();
  }

  function showResult(r) {
    const el = $('result');
    const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    let html = `<h3>${r.player} · ${r.club}</h3>`;
    if (r.msg) html += `<div class="big">${r.msg}</div>`;
    if (!r.putt) {
      html += row('Carry', yd(r.carry).toFixed(0) + ' yd') + row('Total', yd(r.total).toFixed(0) + ' yd') + row('Offline', (r.offline >= 0 ? '→ ' : '← ') + Math.abs(yd(r.offline)).toFixed(0) + ' yd')
        + row('Apex', ft(r.apex).toFixed(0) + ' ft') + row('Ball speed', (r.ballSpeed / P.MPH).toFixed(0) + ' mph') + row('Club speed', r.sw.speedMph.toFixed(0) + ' mph')
        + row('Launch', r.launch.toFixed(1) + '°') + row('Spin', (Math.round(r.spin / 10) * 10) + ' rpm');
      if (r.sw.quality != null) html += row('Contact', Math.round(r.sw.quality * 100) + '%');
      if (r.trees) html += `<div class="note">Clipped ${r.trees} tree${r.trees > 1 ? 's' : ''}</div>`;
    } else html += row('Putt', ft(r.total).toFixed(0) + ' ft');
    if (r.mode !== 'holed') html += row('To pin', (r.toPin < 40 ? ft(r.toPin).toFixed(0) + ' ft' : yd(r.toPin).toFixed(0) + ' yd'));
    el.innerHTML = html; el.classList.add('on');
  }

  function endHole() {
    G.state = 'holeEnd';
    // record scores
    for (const p of G.players) p.scores[G.holeIdx] = p.strokes + p.pen;
    renderScorecard(true); $('score').classList.add('on');
    const last = G.holeIdx >= G.nHoles - 1;
    $('scoreBtn').textContent = last ? 'Finish round' : 'Next hole ▶';
    $('scoreBtn').onclick = () => { $('score').classList.remove('on'); if (last) finishRound(); else loadHole(G.holeIdx + 1); };
  }
  function finishRound() { G.state = 'menu'; document.body.classList.add('inmenu'); $('menu').classList.add('on'); $('menuSub').textContent = 'Round complete. Play again?'; sfx.ambient(false); }

  function renderScorecard(final) {
    const t = $('scoreTable'); if (!G.course) return;
    // opened mid-hole (Tab / Start): the button must only close it, never skip to the next hole
    if (!final && G.state !== 'holeEnd') { $('scoreBtn').textContent = 'Close'; $('scoreBtn').onclick = () => $('score').classList.remove('on'); }
    const HL = HOLES.slice(0, G.nHoles || HOLES.length);
    let h = '<tr><th></th>' + HL.map((H, i) => `<th>${i + 1}<small>Par ${H.par}</small></th>`).join('') + '<th>Total</th></tr>';
    for (const p of G.players) {
      const total = p.scores.reduce((a, b) => a + (b || 0), 0) + (p.scores[G.holeIdx] == null && G.state !== 'menu' ? 0 : 0);
      const cells = HL.map((H, i) => { const s = p.scores[i]; if (s == null) return '<td>–</td>'; const d = s - H.par; return `<td class="${d < 0 ? 'u' : d > 0 ? 'o' : ''}">${s}</td>`; }).join('');
      const par = HL.reduce((a, H, i) => a + (p.scores[i] != null ? H.par : 0), 0);
      const d = total - par; h += `<tr><th style="color:${p.color}">${p.name}</th>${cells}<td class="tot">${total}${par ? ` <small>${d === 0 ? 'E' : d > 0 ? '+' + d : d}</small>` : ''}</td></tr>`;
    }
    t.innerHTML = h;
  }

  // ---------- cameras ----------
  const tmpV = new THREE.Vector3(), tmpL = new THREE.Vector3();
  function addressCam() {
    const p = curPlayer(), h = heading(), c = G.course; const cl = club();
    const by = c.height(p.ball.x, p.ball.z);
    const back = cl.putter ? 5.2 : 7.2 + (cl.id === 'D' ? 0.8 : 0);
    const up = cl.putter ? 1.5 : 2.1;
    const px = p.ball.x - h.x * back + (-h.z) * (cl.putter ? 0.15 : 0.35), pz = p.ball.z - h.z * back + h.x * (cl.putter ? 0.15 : 0.35);
    const py = Math.max(c.height(px, pz) + 0.8, by + up);
    const dist = cl.putter ? Math.min(14, Math.max(5, distToPin(p.ball))) : 46;
    const lx = p.ball.x + h.x * dist, lz = p.ball.z + h.z * dist;
    return { pos: tmpV.set(px, py, pz), look: tmpL.set(lx, Math.max(c.height(lx, lz), by) + (cl.putter ? 0.1 : 3.5), lz) };
  }

  // ---- aim readout, long-press aim buttons, bird's-eye aim line
  let aimChipT = 0;
  function showAimChip() {
    if (!G.course || G.state !== 'address') return;
    const a = Math.round(G.aim), el = $('aimChip');
    el.textContent = a === 0 ? 'Aim: straight at target' : `Aim: ${Math.abs(a)}° ${a > 0 ? 'right' : 'left'}`;
    el.classList.add('on'); clearTimeout(aimChipT); if (!G.bird) aimChipT = setTimeout(() => el.classList.remove('on'), 1400);
  }
  function holdRepeat(el, dir) {
    let t0 = 0, to = 0, iv = 0;
    const stop = () => { clearTimeout(to); clearInterval(iv); };
    const step = () => { const held = (performance.now() - t0) / 1000; setAim(G.aim + dir * (held < 1 ? 1 : held < 2 ? 2 : held < 3.5 ? 3 : 5)); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); stop(); t0 = performance.now(); setAim(G.aim + dir); to = setTimeout(() => { iv = setInterval(step, 70); }, 380); });
    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach(ev => el.addEventListener(ev, stop));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  holdRepeat($('aimL'), -1); holdRepeat($('aimR'), 1);
  const aimGeoM = new THREE.PlaneGeometry(1, 1); aimGeoM.translate(0, 0.5, 0); aimGeoM.rotateX(-Math.PI / 2);
  const birdAim = new THREE.Mesh(aimGeoM, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false, fog: false, side: THREE.DoubleSide })); birdAim.visible = false; birdAim.renderOrder = 18; scene.add(birdAim);
  const birdAimEnd = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xffd23f, transparent: true, depthTest: false, fog: false })); birdAimEnd.visible = false; birdAimEnd.renderOrder = 18; scene.add(birdAimEnd);

  // ---- unplayable lie: +1 stroke and drop to the nearest clear spot (so nobody is ever stuck in the trees)
  const treeBlock = (t) => t.r * (t.kind === 0 ? 0.5 : 0.95);
  function nearTree(x, z, extra) { const c = G.course; let best = false; for (const t of c.trees) { const dx = t.x - x, dz = t.z - z; if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue; if (Math.hypot(dx, dz) < Math.max(extra.min, treeBlock(t) * extra.k)) { best = true; break; } } return best; }
  function updateDropBtn() {
    const p = curPlayer(), ok = !!(G.course && p && G.state === 'address' && !p.holed && p.lie !== 'green' && nearTree(p.ball.x, p.ball.z, { min: 3.2, k: 0.9 }));
    document.body.classList.toggle('candrop', ok); G.dropArm = 0; $('dropBtn').textContent = 'Unplayable lie (+1)';
  }
  function dropBall() {
    const c = G.course, p = curPlayer(); if (!c || !p || G.state !== 'address') return;
    const pin = c.H.pin, d0 = Math.hypot(p.ball.x - pin.x, p.ball.z - pin.z); let spot = null;
    outer: for (let r = 3; r <= 70; r += 2.5) {
      let best = null, bd = 1e9;
      for (let k = 0; k < 36; k++) {
        const a = k / 36 * Math.PI * 2, x = p.ball.x + Math.sin(a) * r, z = p.ball.z - Math.cos(a) * r, sf = c.surface(x, z);
        if (sf !== 'fairway' && sf !== 'rough' && sf !== 'fringe') continue;
        const dp = Math.hypot(x - pin.x, z - pin.z); if (dp > d0 + 6) continue;
        if (nearTree(x, z, { min: 3.8, k: 1.05 })) continue;
        if (dp < bd) { bd = dp; best = { x, z }; }
      }
      if (best) { spot = best; break outer; }
    }
    const back = !spot; if (back) spot = { ...(G.shotStart || { x: c.H.tee.x, z: c.H.tee.z }) };
    p.pen++; p.ball = spot; p.lie = c.surface(spot.x, spot.z);
    toast(back ? 'Unplayable: +1 stroke, replay from last spot' : 'Unplayable: +1 stroke, dropped clear', '#ffd23f', 2200);
    G.baseHeading = defaultHeading(p.ball); G.aim = 0; autoClub(p);
    if (!p.holed && p.strokes + p.pen >= c.H.par + 5) { p.holed = true; p.strokes = c.H.par + 5 - p.pen; toast('Pick up — max score', '#ffd23f', 2200); refreshHud(); if (G.players.every(q => q.holed)) return endHole(); G.state = 'idle'; return nextTurn(); }
    snapCamera(); placeGolfer(); scatterGrass(W, p.ball.x, p.ball.z, heading()); refreshHud(); updateAim(); updateDropBtn();
  }
  $('dropBtn').addEventListener('click', () => {
    if (!G.dropArm || performance.now() - G.dropArm > 3500) { G.dropArm = performance.now(); $('dropBtn').textContent = 'Tap again: +1 stroke'; setTimeout(() => { if (G.dropArm && performance.now() - G.dropArm > 3400) updateDropBtn(); }, 3600); return; }
    dropBall();
  });

  // ---- bird's-eye view of the hole (from the ball to the pin), toggled with MAP / M / RT
  G.bird = false; G.birdK = 0; G.birdUp = new THREE.Vector3(0, 0, -1);
  const birdDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xffffff, transparent: true, depthTest: false, fog: false })); birdDot.visible = false; birdDot.renderOrder = 20; scene.add(birdDot);
  const pinDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xff3d1f, transparent: true, depthTest: false, fog: false })); pinDot.visible = false; pinDot.renderOrder = 19; scene.add(pinDot);
  function setBird(on) {
    if (on && (G.state !== 'address' || $('menu').classList.contains('on'))) return;
    G.bird = !!on; $('vbMap').classList.toggle('on', G.bird);
    if (G.bird) { toast("Bird's-eye view", '#fff', 900); showAimChip(); } else $('aimChip').classList.remove('on');
  }
  function birdCam() {
    const c = G.course, H = c.H, b = curPlayer().ball, pin = H.pin;
    let dx = pin.x - b.x, dz = pin.z - b.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const pts = [[b.x, b.z], [pin.x, pin.z]];
    (H.path || []).forEach(q => { if (Math.hypot(q[0] - pin.x, q[1] - pin.z) < L) pts.push(q); });
    let s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
    pts.forEach(q => { const rx = q[0] - b.x, rz = q[1] - b.z, s = rx * dx + rz * dz, t = -rx * dz + rz * dx; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); });
    const Ls = s1 - s0 + 40, Lw = t1 - t0 + 70;
    const cs = (s0 + s1) / 2, ct = (t0 + t1) / 2;
    const cx = b.x + dx * cs + (-dz) * ct, cz = b.z + dz * cs + dx * ct;
    const asp = innerWidth / Math.max(1, innerHeight), land = asp > 1, tV = Math.tan(24 * DEG) * 2 * 0.6, tH = tV * asp * 1.45;   // the HUD covers the top and bottom, so use only the middle of the screen vertically
    const hgt = clamp(land ? Math.max(Ls / tH, Lw / tV) : Math.max(Ls / tV, Lw / tH), 55, 700);
    const up = land ? new THREE.Vector3(dz, 0, -dx) : new THREE.Vector3(dx, 0, dz);   // screen-up: hole runs left-to-right (landscape) or bottom-to-top (portrait)
    const gy = c.height(cx, cz);
    return { pos: new THREE.Vector3(cx - up.x * hgt * 0.14, gy + hgt, cz - up.z * hgt * 0.14), look: new THREE.Vector3(cx, gy, cz), up };
  }
  function snapCamera() { const a = addressCam(); G.cam.pos.copy(a.pos); G.cam.look.copy(a.look); }
  function updateCamera(dt) {
    const c = G.course; if (!c) return;
    if (G.bird && G.state !== 'address') { G.bird = false; $('vbMap').classList.remove('on'); }
    if (G.state !== 'address' && document.body.classList.contains('candrop')) document.body.classList.remove('candrop');
    if (G.state !== 'address') $('aimChip').classList.remove('on');
    let tp, tl, k = 4;
    if (G.state === 'menu') { const t = W.time * 0.06; tp = new THREE.Vector3(Math.sin(t) * 30 + 12, 9 + Math.sin(t * 0.7) * 2, 12 - Math.cos(t) * 6); tl = new THREE.Vector3(12 + Math.sin(t) * 10, 4, -170); k = 1.5; }
    else if (G.bird && G.state === 'address') { const a = birdCam(); tp = a.pos; tl = a.look; G.birdUp.copy(a.up); k = 2.6; }
    else if (G.state === 'address' || G.state === 'swing') { const a = addressCam(); tp = a.pos.clone(); tl = a.look.clone(); k = G.state === 'swing' ? 6 : 3.2; }
    else if (G.state === 'flight' || G.state === 'result') {
      const b = G.ball;
      const sp = Math.hypot(b.v.x, b.v.z);
      const dir = sp > 0.5 ? { x: b.v.x / sp, z: b.v.z / sp } : { x: heading().x, z: heading().z };
      G.lastDir = G.lastDir && sp < 0.5 ? G.lastDir : dir;
      const d = G.lastDir;
      if (G.camMode === 'putt') {
        tp = new THREE.Vector3(b.p.x - d.x * 3.2 + 0.2, c.height(b.p.x, b.p.z) + 1.1, b.p.z - d.z * 3.2); tl = new THREE.Vector3(b.p.x + d.x * 4, c.height(b.p.x, b.p.z), b.p.z + d.z * 4); k = 3;
      } else if (G.camMode === 'flight') {
        const trav = Math.hypot(b.p.x - b.startPos.x, b.p.z - b.startPos.z);
        const back = 24 + Math.min(34, trav * 0.35 + b.p.y * 0.4);
        tp = new THREE.Vector3(b.p.x - d.x * back, Math.max(b.p.y * 0.3 + 5.5, c.height(b.p.x - d.x * back, b.p.z - d.z * back) + 2.5), b.p.z - d.z * back);
        tl = new THREE.Vector3(b.p.x + d.x * 14, Math.max(b.p.y * 0.8, c.height(b.p.x, b.p.z) + 1), b.p.z + d.z * 14); k = 2.1;
      } else {
        const back = 19;
        tp = new THREE.Vector3(b.p.x - d.x * back, c.height(b.p.x - d.x * back, b.p.z - d.z * back) + 4.2, b.p.z - d.z * back);
        tl = new THREE.Vector3(b.p.x + d.x * 3, c.height(b.p.x, b.p.z) + 0.4, b.p.z + d.z * 3); k = 2.2;
      }
    } else { return; }
    const f = 1 - Math.exp(-k * dt);
    G.cam.pos.lerp(tp, f); G.cam.look.lerp(tl, f);
    const gy = c.height(G.cam.pos.x, G.cam.pos.z); if (G.cam.pos.y < gy + 0.7) G.cam.pos.y = gy + 0.7;
  }

  // ---------- main loop ----------
  let last = performance.now(), running = false;
  function update(dt) {
    dt = Math.min(dt, 0.05);
    const wind = G.wind;
    animateScene(W, dt, wind);
    if (G.charge && G.state === 'address') {
      const t = (performance.now() - G.charge.t0) / 1000; const pw = clamp(t / 1.3, 0, 1);
      G.phase = -pw; golfer.setPhase(G.phase); $('charge').style.width = (pw * 100) + '%'; $('chargeWrap').classList.add('on');
      if (club().putter) putPreview(pw);
    } else if (G.padPull > 0 && G.state === 'address') {
      const pw = clamp(G.padPull, 0, 1);
      G.phase = -pw; golfer.setPhase(G.phase); $('charge').style.width = (pw * 100) + '%'; $('chargeWrap').classList.add('on');
      if (club().putter) putPreview(pw);
    } else $('chargeWrap').classList.remove('on');
    if (G.state === 'swing') stepSwing(dt);
    else if (G.state === 'flight') stepFlight(dt);
    else if (G.state === 'result') {
      if (G.phase < 1) { G.swingT += dt; G.phase = clamp(G.swingT / 0.55, 0, 1); golfer.setPhase(G.phase); }
      if (performance.now() > G.nextAt && !G.paused) { if (G.ball && G.ball.mode === 'holed') { const p = curPlayer(); p.holed = true; } afterResult(); }
    }
    updateCamera(dt);
    { const hf = W.hole; if (hf && hf.treeClip) { if ((G.state === 'address' || G.state === 'swing') && !G.bird && curPlayer()) { const a = addressCam(), bp = curPlayer().ball; hf.treeClip(a.pos.x, a.pos.z, bp.x, bp.z); } else hf.treeClip(); } }
    G.birdK += ((G.bird && G.state === 'address' ? 1 : 0) - G.birdK) * (1 - Math.exp(-3 * dt));
    camera.up.set(0, 1, 0); if (G.birdK > 0.003) camera.up.lerp(G.birdUp, G.birdK).normalize();
    camera.position.copy(G.cam.pos); camera.lookAt(G.cam.look);
    { const hf = W.hole; if (hf && hf.flagG) { const d = camera.position.distanceTo(hf.pin.position); hf.flagG.scale.setScalar(clamp(d / 70, 1, 6)); hf.beam.visible = d > 45 && G.birdK < 0.1; hf.beam.scale.set(clamp(d / 70, 1, 7), 1, clamp(d / 70, 1, 7)); }
      const cp = curPlayer(); const showDot = G.birdK > 0.25 && G.state === 'address' && cp && G.course;
      pinDot.visible = !!showDot; if (showDot) { const pn = G.course.H.pin; pinDot.position.set(pn.x, G.course.height(pn.x, pn.z) + 0.5, pn.z); pinDot.scale.setScalar(camera.position.distanceTo(pinDot.position) * 0.026); }
      birdAim.visible = birdAimEnd.visible = !!showDot;
      if (showDot) { const bp = cp.ball, dd = camera.position.distanceTo(new THREE.Vector3(bp.x, 0, bp.z)), len = G.carryEst > 5 ? G.carryEst : 60, a = (G.baseHeading + G.aim) * DEG, gy = G.course.height(bp.x, bp.z) + 0.8;
        birdAim.position.set(bp.x, gy, bp.z); birdAim.rotation.y = -a; birdAim.scale.set(Math.max(0.6, dd * 0.007), 1, len);
        birdAimEnd.position.set(bp.x + Math.sin(a) * len, gy, bp.z - Math.cos(a) * len); birdAimEnd.scale.setScalar(dd * 0.028); }
      birdDot.visible = !!showDot; if (showDot) { const bp = cp.ball; birdDot.position.set(bp.x, G.course.height(bp.x, bp.z) + 0.5, bp.z); birdDot.scale.setScalar(camera.position.distanceTo(birdDot.position) * 0.03); } }
    if (G.ball && (G.state === 'flight' || G.state === 'result')) setBallMesh(G.ball.p.x, G.ball.p.y, G.ball.p.z);
    else if (G.course && (G.state === 'address' || G.state === 'swing') && curPlayer()) { const bp = curPlayer().ball; if (G.state === 'address') setBallMesh(bp.x, G.course.height(bp.x, bp.z) + P.R, bp.z); }
    // keep the sun's shadow box around the action
    const f = G.state === 'flight' && G.ball ? G.ball.p : G.cam.look;
    sun.target.position.set(f.x * 0.6 + camera.position.x * 0.4, 0, f.z * 0.6 + camera.position.z * 0.4); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 130);
    sun.target.updateMatrixWorld();
    // other players' balls as small coloured markers
    updateOthers();
    drawFx();
  }
  function afterResult() {
    G.state = 'idle';
    if (G.players.every(p => p.holed)) return endHole();
    // dropped ball needs grass scattered around it
    nextTurn();
  }
  function updateOthers() {
    if (!G.course) return;
    while (otherBalls.length < G.players.length) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffffff })); m.visible = false; scene.add(m); otherBalls.push(m); }
    G.players.forEach((p, i) => {
      const m = otherBalls[i]; const cp = G.players[G.cur]; const hide = i === G.cur || p.holed || !p.ball || (G.state === 'menu') || (cp && Math.hypot(cp.ball.x - p.ball.x, cp.ball.z - p.ball.z) < 0.4);
      m.visible = !hide; if (hide) return;
      const y = G.course.height(p.ball.x, p.ball.z) + 0.03; m.position.set(p.ball.x, y, p.ball.z);
      const d = camera.position.distanceTo(m.position); m.scale.setScalar(Math.max(P.R, d * 0.0034)); m.material.color.set(p.color);
    });
  }

  function drawFx() {
    const w = innerWidth, h = innerHeight; fg.clearRect(0, 0, w, h);
    const d = G.drag;
    if (d && G.state === 'address') {
      const mb = maxBack();
      // start line + max back marker
      fg.lineWidth = 2; fg.strokeStyle = 'rgba(255,255,255,.55)'; fg.setLineDash([6, 6]);
      fg.beginPath(); fg.moveTo(d.x0 - 90, d.y0); fg.lineTo(d.x0 + 90, d.y0); fg.stroke();
      fg.strokeStyle = 'rgba(255,255,255,.25)'; fg.beginPath(); fg.moveTo(d.x0 - 60, d.y0 + mb); fg.lineTo(d.x0 + 60, d.y0 + mb); fg.stroke(); fg.setLineDash([]);
      // trail
      fg.lineWidth = 7; fg.lineCap = 'round'; fg.lineJoin = 'round';
      const pts = d.pts; for (let i = 1; i < pts.length; i++) { const a = i / pts.length; fg.strokeStyle = `rgba(255,214,90,${0.15 + a * 0.75})`; fg.beginPath(); fg.moveTo(pts[i - 1].x, pts[i - 1].y); fg.lineTo(pts[i].x, pts[i].y); fg.stroke(); }
      const pw = clamp(d.back, 0, 1.1);
      fg.fillStyle = '#fff'; fg.font = '800 22px system-ui'; fg.textAlign = 'left';
      fg.fillText(club().putter ? '' : Math.round(pw * 100) + '%', d.x0 + 100, d.y0 + Math.min(mb, pw * mb));
    }
  }

  function frame(now) {
    const dt = (now - last) / 1000; last = now;
    padUpdate(dt);
    if (!G.paused) update(dt);
    if (G.state === 'address' && golfer.idle) golfer.idle(now / 1000);
    renderer.render(scene, camera);
    if (running) requestAnimationFrame(frame);
  }
  function run() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

  async function startRound(names, nHoles = HOLES.length) {
    G.nHoles = Math.min(nHoles, HOLES.length);
    G.players = names.map((n, i) => ({ name: n || 'Player ' + (i + 1), color: PLAYER_COLORS[i], scores: [], strokes: 0, pen: 0, holed: false, ball: { x: 0, z: 0 }, lie: 'tee' }));
    $('menu').classList.remove('on'); document.body.classList.remove('inmenu'); G.shotsLog = [];
    await loadHole(0);
  }


  // ---- camera swing input (phone or PC webcam); toggle with the Camera button or the C key
  G.inputMode = 'mouse';
  const camPanel = $('cam'), camVideo = $('camVideo'), camDraw = $('camDraw'), camCtx = camDraw.getContext('2d');
  const camIn = createCameraInput({
    canReceive: () => G.state === 'address' && !G.bird && !$('menu').classList.contains('on'),
    onSwing: (s) => { if (G.state === 'address') fireShot(s); },
    ui: {
      video: camVideo,
      status: (m) => { $('camStatus').textContent = m; },
      show: (on) => { camPanel.classList.toggle('on', on); },
      mirror: (m) => { $('camView').classList.toggle('mirror', m); },
      armed: (a) => { camPanel.classList.toggle('armed', a); },
      calibrated: () => {},
      marker: (m) => { $('camClear').style.opacity = m ? 1 : 0.5; $('camClear').textContent = m ? 'Clear marker' : 'No marker'; },
      light: (name, extra) => {
        const L = $('camLight'), T = { nomark: ['Set marker (Back button)', 'bad'], mark: ['Marker in ' + extra, 'mark'], lost: ['Marker not visible', 'bad'], busy: ['Too much of that colour', 'bad'], still: ['Hold still…', 'warn'], wait: ['Wait for your turn…', 'warn'], armed: ['ARMED – swing!', 'ok'], calib: ['Hold still, then swing hard', 'ok'], swing: ['Swinging…', 'ok'] }[name];
        if (!T) return; L.textContent = T[0]; L.className = 'on ' + T[1];
      },
      draw: (pt, tr) => {
        camCtx.clearRect(0, 0, 160, 120);
        if (camIn.state.markT > 0 || camIn.state.markTry > 0) { const B = camIn.BOX; camCtx.lineWidth = 2; camCtx.strokeStyle = '#ffd23f'; camCtx.setLineDash([6, 4]); camCtx.strokeRect(B.x0 * 160, B.y0 * 120, (B.x1 - B.x0) * 160, (B.y1 - B.y0) * 120); camCtx.setLineDash([]); }
        camCtx.lineWidth = 2; camCtx.strokeStyle = 'rgba(255,210,63,.85)'; camCtx.beginPath();
        tr.slice(-40).forEach((p, i) => { const x = p.x * 160, y = p.y * 120; i ? camCtx.lineTo(x, y) : camCtx.moveTo(x, y); }); camCtx.stroke();
        if (pt) { camCtx.fillStyle = '#4ade80'; camCtx.beginPath(); camCtx.arc(pt.x * 160, pt.y * 120, 4, 0, 7); camCtx.fill(); }
      },
    },
  });
  async function setInputMode(m) {
    if (m === 'camera') { if (!(await camIn.start())) return; G.inputMode = 'camera'; }
    else { camIn.stop(); G.inputMode = m === 'pad' ? 'pad' : 'mouse'; G.lastMode = G.inputMode; }
    if (G.inputMode !== 'camera') $('camLight').className = '';
    $('camBtn').classList.toggle('on', G.inputMode === 'camera'); document.body.classList.toggle('cam', G.inputMode === 'camera');
    updateModeBtn();
    toast(G.inputMode === 'camera' ? 'Camera swing on' : G.inputMode === 'pad' ? 'Controller swing' : 'Mouse / touch swing', '#9be7b0', 1400);
  }
  const MODE_LBL = { mouse: 'Touch', camera: 'Camera', pad: 'Controller' };
  function updateModeBtn() { const b = $('camBtn'); if (b) { b.innerHTML = '<span class="w">Swing: </span>' + MODE_LBL[G.inputMode || 'mouse']; b.title = 'Tap to change how you swing (C)'; } }
  // tap cycles Touch -> Camera -> Controller (only when a pad is connected) -> Touch
  $('camBtn').addEventListener('click', () => {
    const order = ['mouse', 'camera'].concat(padWas ? ['pad'] : []);
    const i = order.indexOf(G.inputMode || 'mouse');
    setInputMode(order[(i + 1) % order.length]);
  });
  updateModeBtn();
  // compact camera view: shrink the camera card and hide the club/player panels so the swing is easy to judge
  const HUDK = 'lazlinks.hud.v1'; let hudSt = { min: matchMedia('(max-width:760px),(max-height:460px)').matches, hud: false }; try { hudSt = { ...hudSt, ...JSON.parse(localStorage.getItem(HUDK) || '{}') }; } catch {}
  const applyHud = () => { $('vbHud').classList.toggle('on', hudSt.hud); $('cam').classList.toggle('min', hudSt.min); $('camMin').textContent = hudSt.min ? '▴' : '▾'; document.body.classList.toggle('hudmin', hudSt.hud); try { localStorage.setItem(HUDK, JSON.stringify(hudSt)); } catch {} };
  const stop_ = (f) => (e) => { e.stopPropagation(); f(); };
  $('camMin').addEventListener('click', stop_(() => { hudSt.min = !hudSt.min; applyHud(); }));
  $('camHud').addEventListener('click', stop_(() => { hudSt.hud = !hudSt.hud; applyHud(); }));
  $('vbMap').addEventListener('click', () => setBird(!G.bird));
  $('vbHud').addEventListener('click', () => { hudSt.hud = !hudSt.hud; applyHud(); });
  // fullscreen / rotate: a browser tab follows the phone's rotation; locking the orientation needs fullscreen (or the installed app)
  const goFs = async () => { try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch {} };
  const curLandscape = () => (screen.orientation && screen.orientation.type ? screen.orientation.type.startsWith('landscape') : innerWidth > innerHeight);
  $('vbFs').addEventListener('click', async () => {
    if (document.fullscreenElement) { try { screen.orientation.unlock(); } catch {} try { await document.exitFullscreen(); } catch {} return; }
    await goFs(); try { await screen.orientation.lock(curLandscape() ? 'landscape' : 'portrait'); } catch {}
  });
  $('vbRot').addEventListener('click', async () => {
    await goFs();
    try { await screen.orientation.lock(curLandscape() ? 'portrait' : 'landscape'); }
    catch { toast('Just turn your phone', '#fff', 1500); }
  });
  applyHud();
  $('camCal').addEventListener('click', () => camIn.calibrate());
  $('camMark').addEventListener('click', () => camIn.startMarking(5));
  $('camClear').addEventListener('click', () => camIn.clearMarker());
  $('camFlip').addEventListener('click', () => camIn.flip());
  $('camView').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); let nx = (e.clientX - r.left) / r.width; if ($('camView').classList.contains('mirror')) nx = 1 - nx; camIn.pickAt(nx, (e.clientY - r.top) / r.height); });
  addEventListener('keydown', (e) => { if (e.key === 'c' || e.key === 'C') $('camBtn').click(); });

  // ---- controller (Xbox-style): club, aim, swing, menus
  const gp = createGamepad();
  let padWas = false, padSw = null, padAimAcc = 0;
  const padFocus = { r: 0, c: 0 };
  const menuRows = () => [[...$('pc').children], [...$('ic').children], [...$('hc').children], [$('startBtn')]];
  function paintFocus(on) {
    document.querySelectorAll('.padfocus').forEach(e => e.classList.remove('padfocus'));
    if (!on) return; const rows = menuRows(); padFocus.r = clamp(padFocus.r, 0, rows.length - 1); padFocus.c = clamp(padFocus.c, 0, rows[padFocus.r].length - 1);
    rows[padFocus.r][padFocus.c].classList.add('padfocus');
  }
  function padUpdate(dt) {
    const s = gp.poll();
    if (s.connected !== padWas) {
      padWas = s.connected; $('padLine').textContent = s.connected ? 'Controller connected' : 'Controller: press any button to connect';
      $('padLine').classList.toggle('on', s.connected);
      if (s.connected) toast('Controller connected', '#9be7b0', 1500);
    }
    if (!s.connected) return;
    const P_ = s.pressed;
    // menu
    if ($('menu').classList.contains('on')) {
      const rows = menuRows();
      if (!document.querySelector('.padfocus')) { padFocus.r = 3; padFocus.c = 0; }
      if (s.nav.has('DOWN')) padFocus.r = Math.min(rows.length - 1, padFocus.r + 1);
      if (s.nav.has('UP')) padFocus.r = Math.max(0, padFocus.r - 1);
      if (s.nav.has('RIGHT')) padFocus.c++; if (s.nav.has('LEFT')) padFocus.c--;
      paintFocus(true);
      if (P_.has('A')) { const el = rows[padFocus.r][clamp(padFocus.c, 0, rows[padFocus.r].length - 1)]; el.click(); }
      return;
    }
    paintFocus(false);
    // scorecard / hole-end overlay
    if ($('score').classList.contains('on')) {
      if (P_.has('A') || P_.has('B') || P_.has('START')) $('scoreBtn').click();
      return;
    }
    if (P_.has('START') && G.state !== 'holeEnd') { $('score').classList.add('on'); renderScorecard(); return; }
    if (G.state !== 'address') { padSw = null; return; }
    if (P_.has('X')) { if (G.inputMode === 'camera') setInputMode(G.lastMode || 'mouse'); else setInputMode('camera'); }
    if (P_.has('Y')) { G.putAssist = !G.putAssist; toast('Putt line ' + (G.putAssist ? 'on' : 'off'), '#fff', 900); }
    if (P_.has('BACK') && G.inputMode !== 'camera' && document.body.classList.contains('candrop')) $('dropBtn').click();
    if (G.inputMode === 'camera') { if (P_.has('BACK')) camIn.startMarking(5); if (P_.has('LS')) camIn.calibrate(); if (P_.has('RS')) $('camHud').click(); }
    if (P_.has('B')) setAim(0);
    if (P_.has('UP') || P_.has('LB')) setClub(G.clubIdx - 1);
    if (P_.has('DOWN') || P_.has('RB')) setClub(G.clubIdx + 1);
    // aim: left stick (analog) or d-pad steps; hold LT for fine control
    const fine = s.held.has('LT') ? 0.2 : 1;
    if (P_.has('LEFT')) setAim(G.aim - fine); if (P_.has('RIGHT')) setAim(G.aim + fine);
    if (s.lx) setAim(G.aim + Math.sign(s.lx) * s.lx * s.lx * 18 * dt * (s.held.has('LT') ? 0.2 : 1));
    if (P_.has('RT')) setBird(!G.bird);
    if (G.bird) { if (P_.has('A')) setBird(false); return; }
    if (G.inputMode === 'camera') return;
    // swing with A: hold to charge, release to hit (same as Space)
    if (P_.has('A') && !G.charge) G.charge = { t0: performance.now() };
    if (s.released.has('A')) releaseCharge();
    // swing with the right stick: pull back for power, push forward through the ball
    const now = performance.now();
    if (!padSw) { if (s.ry > 0.4 && !G.charge) padSw = { t0: now, peak: s.ry, tPeak: now, xPeak: s.rx, x0: s.rx }; }
    else {
      if (s.ry >= padSw.peak - 0.01) { padSw.peak = Math.max(padSw.peak, s.ry); padSw.tPeak = now; padSw.xPeak = s.rx; }
      G.padPull = padSw.peak;
      if (s.ry < padSw.peak - 0.4 && s.ry < 0.15 || now - padSw.t0 > 3500) {
        const sw = padSw; padSw = null; G.padPull = 0;
        if (sw.peak >= 0.3 && now - sw.t0 < 3500) {
          const tBack = Math.max(0.12, (sw.tPeak - sw.t0) / 1000);
          const quality = clamp(1 - Math.abs(Math.log(tBack / 0.9)) * 0.25, 0.6, 1);
          const path = clamp((s.rx - sw.xPeak) * 8, -7, 7);
          const face = path + clamp(sw.xPeak * 3, -3, 3);
          fireShot({ power: clamp(sw.peak, 0.05, 1), path, face, quality });
        }
      }
    }
  }

  // test / tracker hooks
  const api = {
    G, camera, startRound, loadHole, fireShot, setAim, setClub, run, update, render() { renderer.render(scene, camera); }, club, nextTurn,
    ff(sec, step = 1 / 60) { for (let t = 0; t < sec; t += step) update(step); renderer.render(scene, camera); },
    swing: fireShot, camIn, setInputMode, padUpdate, gp, setBird, dropBall, updateDropBtn, setAim,
  };
  // background fly-over behind the menu
  (async () => { G.course = buildCourse(0); buildHole(W, G.course); G.wind = G.course.winds(); scatterGrass(W, 0, -20, { x: 0, z: -1 }); G.cam.pos.set(25, 16, -30); G.cam.look.set(10, 3, -190); })();

  // Optional swing tracker: ?tracker=ws://localhost:8765 sends {"type":"swing","speedMph":95,"path":1.2,"face":-0.5,"quality":0.9}
  const trk = new URLSearchParams(location.search).get('tracker');
  if (trk) {
    const connect = () => { const ws = new WebSocket(trk); ws.onmessage = (m) => { try { const d = JSON.parse(m.data); if (d.type === 'swing') fireShot(d); else if (d.type === 'club') setClub(d.index); } catch {} }; ws.onclose = () => setTimeout(connect, 2000); ws.onerror = () => ws.close(); };
    connect();
  }
  window.__golf = api;
  return api;
}

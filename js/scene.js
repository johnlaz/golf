// Everything you see: renderer, sky, terrain, trees, water, flag, ball, grass.
import * as THREE from 'three';
import { Sky } from '../vendor/Sky.js';
import { vnoise, fbm, smooth, mix } from './course.js';

export const SUN_DIR = new THREE.Vector3(-0.45, 0.55, 0.70).normalize();

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.5;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.15, 4000);
  scene.fog = new THREE.Fog(0xb4cce0, 220, 1500);

  // sky + image-based light
  const sky = new Sky(); sky.scale.setScalar(450000);
  const u = sky.material.uniforms;
  u.turbidity.value = 3.2; u.rayleigh.value = 1.3; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(SUN_DIR);
  scene.add(sky);
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); const envSky = sky.clone(); envScene.add(envSky);
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;

  const sun = new THREE.DirectionalLight(0xfff0d8, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x5b6f3a, 0.55));

  // soft clouds
  const cloudTex = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const clouds = new THREE.Group();
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.55 + Math.random() * 0.3, fog: false, depthWrite: false }));
    const a = Math.random() * Math.PI * 2, r = 700 + Math.random() * 1700;
    m.position.set(Math.cos(a) * r, 260 + Math.random() * 200, Math.sin(a) * r);
    m.scale.set(500 + Math.random() * 500, 110 + Math.random() * 70, 1);
    clouds.add(m);
  }
  scene.add(clouds);

  // shared noise texture for ground detail
  const detail = canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = 0.5 + 0.28 * vnoise(x / 3, y / 3, 5) + 0.22 * vnoise(x / 1.3, y / 1.3, 9) + 0.15 * vnoise(x / 9, y / 9, 3);
      const v = Math.max(0, Math.min(255, n * 255)); const i = (y * w + x) * 4;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  }, { repeat: true, linear: true });

  const waterNormal = canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    const hf = (x, y) => fbm(x / 22, y / 22, 4, 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = hf(x + 1, y) - hf(x - 1, y), dy = hf(x, y + 1) - hf(x, y - 1);
      const i = (y * w + x) * 4; id.data[i] = 128 + dx * 900; id.data[i + 1] = 128 + dy * 900; id.data[i + 2] = 255; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  }, { repeat: true, linear: true });

  const world = { renderer, scene, camera, sun, clouds, detail, waterNormal, hole: null, time: 0 };
  return world;
}

// ---------- geometry helpers ----------
function merge(geos) {
  let vn = 0, inn = 0;
  for (const g of geos) { vn += g.attributes.position.count; inn += g.index.count; }
  const pos = new Float32Array(vn * 3), nor = new Float32Array(vn * 3), idx = new Uint32Array(inn);
  let vo = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3);
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += g.attributes.position.count; io += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
function jitter(g, amt, seed) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amt * vnoise(x * 2.1 + seed, z * 2.1 + y * 1.7, seed + 3);
    p.setXYZ(i, x * k, y + amt * 0.3 * vnoise(x * 3, z * 3, seed + 8), z * k);
  }
  g.computeVertexNormals();
  return g;
}
function pineGeo() {
  const parts = [];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers, r = (1 - f) * 1.0 + 0.18, hgt = 0.34;
    const c = new THREE.ConeGeometry(r, hgt * 1.25, 9, 1, true); c.translate(0, 0.28 + f * 0.62 + hgt * 0.5, 0);
    jitter(c, 0.18, i * 7 + 1);
    parts.push(c.index ? c : c.toNonIndexed());
  }
  const idxd = parts.map(g => { if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); } return g; });
  return merge(idxd);
}
function roundGeo(big) {
  const parts = [];
  const blobs = big ? [[0, 0.62, 0, 0.5], [0.3, 0.55, 0.15, 0.36], [-0.28, 0.6, -0.1, 0.38], [0.05, 0.9, -0.2, 0.34], [0.0, 0.48, 0.32, 0.34], [-0.1, 0.78, 0.25, 0.32]]
                    : [[0, 0.58, 0, 0.5], [0.3, 0.5, 0.1, 0.34], [-0.28, 0.55, -0.12, 0.36], [0.05, 0.86, 0.05, 0.33]];
  blobs.forEach(([x, y, z, r], i) => { const g = new THREE.IcosahedronGeometry(r, 2); g.translate(x, y, z); jitter(g, 0.22, i * 11 + 4); parts.push(g); });
  return merge(parts.map(g => { if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); } return g; }));
}

// ---------- the hole ----------
export function buildHole(W, course, onProgress) {
  if (W.hole) disposeHole(W);
  const H = course.H;
  const group = new THREE.Group(); W.scene.add(group);
  const B = H.bounds;
  const xs = B.x1 - B.x0, zs = B.z1 - B.z0;

  // ---- splat texture
  const TW = 2048, TH = Math.round(TW * zs / xs);
  const tcan = document.createElement('canvas'); tcan.width = TW; tcan.height = TH;
  const tg = tcan.getContext('2d');
  const img = tg.createImageData(TW, TH);
  const d = img.data;
  const pathLen = course.pathLen;
  const col = {
    rough: [62, 103, 42], rough2: [74, 118, 48], fairA: [99, 164, 62], fairB: [88, 150, 55], cut: [84, 144, 54], cut2: [78, 135, 50],
    green: [120, 192, 84], green2: [111, 181, 76], sand: [232, 217, 168], tee: [108, 172, 70], bed: [34, 76, 74],
  };
  for (let py = 0; py < TH; py++) {
    const z = B.z0 + (py + 0.5) / TH * zs;
    for (let px = 0; px < TW; px++) {
      const x = B.x0 + (px + 0.5) / TW * xs;
      const s = course.surface(x, z);
      let c;
      const n1 = vnoise(x * 0.8, z * 0.8, 3) * 0.5 + vnoise(x * 3.1, z * 3.1, 8) * 0.5, n2 = vnoise(x * 0.07, z * 0.07, 21);
      if (s === 'rough') { const t = 0.5 + 0.5 * n2; c = col.rough.map((v, i) => mix(v, col.rough2[i], t)); }
      else if (s === 'fairway' || s === 'fringe' || s === 'tee') {
        const cr = course.corridor(x, z);
        const g = course.ell(H.green, x, z, H.seed, 0.05);
        let stripe;
        if (g < 1.5) stripe = Math.floor((x * 0.7 + z * 0.7) / 2.2) & 1;                 // diagonal cut around the green
        else stripe = Math.floor(cr.s * pathLen / 7.5) & 1;
        if (s === 'fairway') c = stripe ? col.fairA : col.fairB;
        else if (s === 'tee') c = stripe ? col.tee : col.fairB;
        else c = stripe ? col.cut : col.cut2;
      } else if (s === 'green') c = (Math.floor((x + z) / 1.6) & 1) ? col.green : col.green2;
      else if (s === 'sand') c = col.sand;
      else c = col.bed;
      const k = 1 + n1 * (s === 'sand' ? 0.07 : 0.06);
      const i = (py * TW + px) * 4;
      d[i] = c[0] * k; d[i + 1] = c[1] * k; d[i + 2] = c[2] * k; d[i + 3] = 255;
    }
  }
  tg.putImageData(img, 0, 0);
  const splat = new THREE.CanvasTexture(tcan); splat.colorSpace = THREE.SRGBColorSpace; splat.anisotropy = 8;
  splat.generateMipmaps = true; splat.minFilter = THREE.LinearMipmapLinearFilter;

  // ---- terrain mesh
  const step = 1.5;
  const nx = Math.round(xs / step), nz = Math.round(zs / step);
  const geo = new THREE.PlaneGeometry(xs, zs, nx, nz);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (B.x0 + B.x1) / 2, z = pos.getZ(i) + (B.z0 + B.z1) / 2;
    let h = course.height(x, z);
    const edge = Math.min(x - B.x0, B.x1 - x, z - B.z0, B.z1 - z);
    h = mix(-0.9, h, smooth(0, 22, edge));
    { const Gg = H.green; const dgv = course.ell(Gg, x, z, H.seed, 0.05); h -= 0.06 * smooth(0, 0.25, 1.22 - dgv); }
    pos.setXYZ(i, x, h, z);
    uv.setXY(i, (x - B.x0) / xs, (z - B.z0) / zs);
  }
  geo.computeVertexNormals();
  splat.flipY = false;
  const mat = new THREE.MeshStandardMaterial({ map: splat, roughness: 0.96, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: W.detail };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform sampler2D uDetail;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float d1 = texture2D(uDetail, vWP.xz * 0.9).r, d2 = texture2D(uDetail, vWP.xz * 0.17 + 0.37).r, d3 = texture2D(uDetail, vWP.xz * 4.3).r;
        diffuseColor.rgb *= (0.62 + 0.55 * d1) * (0.82 + 0.36 * d2) * (0.9 + 0.2 * d3);`);
  };
  const terrain = new THREE.Mesh(geo, mat); terrain.receiveShadow = true; group.add(terrain);

  // ---- green decal (sharper texture)
  const G = H.green, gr = Math.max(G.rx, G.rz) * 1.55;
  const GT = 1024;
  const gcan = document.createElement('canvas'); gcan.width = gcan.height = GT;
  const gg = gcan.getContext('2d'); const gi = gg.createImageData(GT, GT);
  for (let py = 0; py < GT; py++) for (let px = 0; px < GT; px++) {
    const x = G.x - gr + (px + 0.5) / GT * gr * 2, z = G.z - gr + (py + 0.5) / GT * gr * 2;
    const dg = course.ell(G, x, z, H.seed, 0.05);
    const s = course.surface(x, z);
    const i = (py * GT + px) * 4;
    if (s !== 'green' && s !== 'fringe') { gi.data[i + 3] = 0; continue; }
    const mowA = (Math.floor((x * 0.8 - z * 0.6) / 1.1) & 1);
    const n = 1 + (vnoise(x * 4, z * 4, 5) * 0.04 + vnoise(x * 14, z * 14, 9) * 0.03);
    let c = s === 'green' ? (mowA ? [124, 198, 88] : [112, 184, 78]) : (mowA ? [90, 150, 58] : [84, 142, 54]);
    if (s === 'green' && dg > 0.93) c = c.map(v => v * 0.94);
    gi.data[i] = c[0] * n; gi.data[i + 1] = c[1] * n; gi.data[i + 2] = c[2] * n;
    gi.data[i + 3] = Math.min(255, 255 * smooth(0, 0.08, 1.22 - dg) * 1.0);
    if (s === 'fringe') gi.data[i + 3] = Math.min(255, 255 * smooth(0, 0.07, 1.22 - dg));
  }
  gg.putImageData(gi, 0, 0);
  const gtex = new THREE.CanvasTexture(gcan); gtex.colorSpace = THREE.SRGBColorSpace; gtex.anisotropy = 8; gtex.flipY = false;
  const ggeo = new THREE.PlaneGeometry(gr * 2, gr * 2, 70, 70); ggeo.rotateX(-Math.PI / 2);
  const gp = ggeo.attributes.position;
  const gu = ggeo.attributes.uv;
for (let i = 0; i < gp.count; i++) { const x = gp.getX(i) + G.x, z = gp.getZ(i) + G.z; gp.setXYZ(i, x, course.height(x, z) + 0.012, z); gu.setXY(i, (x - (G.x - gr)) / (gr * 2), (z - (G.z - gr)) / (gr * 2)); }
  ggeo.computeVertexNormals();
  const gmat = new THREE.MeshStandardMaterial({ map: gtex, transparent: true, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  gmat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: W.detail };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform sampler2D uDetail;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= (0.9 + 0.2 * texture2D(uDetail, vWP.xz * 2.6).r);');
  };
  const greenMesh = new THREE.Mesh(ggeo, gmat); greenMesh.receiveShadow = true; greenMesh.renderOrder = 1; group.add(greenMesh);

  // ---- far ground + hills
  const cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
  const fg = new THREE.PlaneGeometry(6000, 6000, 120, 120); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position, fc = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i) + cx, z = fp.getZ(i) + cz;
    const dx = Math.max(Math.abs(x - cx) - xs / 2, 0), dz = Math.max(Math.abs(z - cz) - zs / 2, 0);
    const dist = Math.hypot(dx, dz);
    const rise = smooth(30, 700, dist) * (60 + 140 * (0.5 + 0.5 * fbm(x / 800, z / 800, 77, 3))) * (0.6 + 0.4 * fbm(x / 160, z / 160, 5, 3));
    const inside = (Math.abs(x - cx) < xs / 2 && Math.abs(z - cz) < zs / 2);
    fp.setXYZ(i, x, inside ? -9 : -1.0 + rise, z);
    const f = Math.min(1, dist / 1800);
    const g = [0.19 + f * 0.1, 0.34 + f * 0.04, 0.17 + f * 0.17];
    fc.set([g[0] * (0.85 + 0.3 * vnoise(x / 70, z / 70, 2)), g[1] * (0.9 + 0.2 * vnoise(x / 70, z / 70, 3)), g[2]], i * 3);
  }
  fg.setAttribute('color', new THREE.BufferAttribute(fc, 3)); fg.computeVertexNormals();
  const far = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ vertexColors: true })); far.receiveShadow = false; group.add(far);

  // ---- water
  const waters = [];
  if (H.water.length) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const w of H.water) { x0 = Math.min(x0, w.x - w.rx * 1.45); x1 = Math.max(x1, w.x + w.rx * 1.45); z0 = Math.min(z0, w.z - w.rz * 1.45); z1 = Math.max(z1, w.z + w.rz * 1.45); }
    const wg = new THREE.PlaneGeometry(x1 - x0, z1 - z0); wg.rotateX(-Math.PI / 2); wg.translate((x0 + x1) / 2, course.waterLevel, (z0 + z1) / 2);
    const wm = new THREE.MeshPhysicalMaterial({ color: 0x12485f, roughness: 0.14, metalness: 0.0, transparent: true, opacity: 0.9, envMapIntensity: 0.55, normalMap: W.waterNormal, normalScale: new THREE.Vector2(0.07, 0.07) });
    W.waterNormal.repeat.set((x1 - x0) / 22, (z1 - z0) / 22);
    const mesh = new THREE.Mesh(wg, wm); mesh.receiveShadow = false; group.add(mesh); waters.push(mesh);
  }

  // ---- trees
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.26, 1, 7); trunkGeo.translate(0, 0.5, 0);
  const kinds = [pineGeo(), roundGeo(false), roundGeo(true)];
  const canopyMats = [
    new THREE.MeshStandardMaterial({ color: 0x2f5d34, roughness: 0.95, flatShading: false }),
    new THREE.MeshStandardMaterial({ color: 0x4a8a3a, roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: 0x3d7a35, roughness: 0.95 }),
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3a2a, roughness: 1 });
  const counts = [0, 0, 0]; course.trees.forEach(t => counts[t.kind]++);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, course.trees.length); trunks.castShadow = true; trunks.receiveShadow = true;
  const cans = kinds.map((g, k) => { const m = new THREE.InstancedMesh(g, canopyMats[k], Math.max(1, counts[k])); m.castShadow = true; m.receiveShadow = true; return m; });
  const ci = [0, 0, 0], dummy = new THREE.Object3D(), color = new THREE.Color();
  course.trees.forEach((t, i) => {
    dummy.position.set(t.x, t.y - 0.1, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.r * 0.18, t.h * 0.42, t.r * 0.18); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    const sc = t.h, w = t.kind === 0 ? t.r : t.r * 1.9;
    dummy.position.set(t.x, t.y - 0.05, t.z); dummy.scale.set(w, sc, w); dummy.updateMatrix();
    cans[t.kind].setMatrixAt(ci[t.kind], dummy.matrix);
    const hue = [0.37, 0.27, 0.31][t.kind] + (t.tint - 0.5) * 0.05;
    color.setHSL(hue, 0.42 + t.tint * 0.15, 0.2 + t.tint * 0.14 + (t.kind ? 0.04 : 0));
    cans[t.kind].setColorAt(ci[t.kind], color); ci[t.kind]++;
  });
  group.add(trunks, ...cans);
  // x-ray for the camera: trees between the camera and the ball (and around the camera) are hidden so you are never "inside" a tree
  const treeCi = new Int32Array(course.trees.length); { const cc = [0, 0, 0]; course.trees.forEach((t, i) => { treeCi[i] = cc[t.kind]++; }); }
  const trunkO = trunks.instanceMatrix.array.slice(), canO = cans.map(m => m.instanceMatrix.array.slice());
  let clipped = new Set();
  const setTreeVisible = (i, vis) => {
    const t = course.trees[i], a = trunks.instanceMatrix.array, b = cans[t.kind].instanceMatrix.array, ci = treeCi[i];
    for (let k = 0; k < 12; k++) { a[i * 16 + k] = vis ? trunkO[i * 16 + k] : 0; b[ci * 16 + k] = vis ? canO[t.kind][ci * 16 + k] : 0; }
  };
  function treeClip(ax, az, bx, bz) {
    const next = new Set();
    if (ax !== undefined) {
      const sx = bx - ax, sz = bz - az, L2 = sx * sx + sz * sz || 1, L = Math.sqrt(L2);
      course.trees.forEach((t, i) => {
        const px = t.x - ax, pz = t.z - az, canR = t.r * (t.kind === 0 ? 0.5 : 0.95);
        if (Math.hypot(px, pz) < 5 + canR) { next.add(i); return; }
        const u = (px * sx + pz * sz) / L2;
        if (u > 0 && u * L < L - 3.5 && Math.hypot(t.x - (ax + sx * u), t.z - (az + sz * u)) < 2.2 + canR * 0.9) next.add(i);
      });
    }
    let changed = false;
    clipped.forEach(i => { if (!next.has(i)) { setTreeVisible(i, true); changed = true; } });
    next.forEach(i => { if (!clipped.has(i)) { setTreeVisible(i, false); changed = true; } });
    clipped = next;
    if (changed) { trunks.instanceMatrix.needsUpdate = true; cans.forEach(m => { m.instanceMatrix.needsUpdate = true; }); }
  }

  // ---- pin, cup, flag
  const pinY = course.height(H.pin.x, H.pin.z);
  const pin = new THREE.Group(); pin.position.set(H.pin.x, pinY, H.pin.z);
  const flagG = new THREE.Group();   // pole + flag + beacon: scaled up with distance in game.js so the pin is easy to spot
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.5, 8), new THREE.MeshStandardMaterial({ color: 0xf3f3ee, roughness: 0.4 })); pole.position.y = 1.25; pole.castShadow = true;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.4, 10, 4), new THREE.MeshStandardMaterial({ color: 0xff3d1f, emissive: 0x8a1800, emissiveIntensity: 0.7, roughness: 0.7, side: THREE.DoubleSide })); cloth.castShadow = true;
  cloth.geometry.translate(0.31, 0, 0); cloth.position.y = 2.2; cloth.scale.setScalar(1.4);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 70, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.4, fog: false, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 35 + 2.5; beam.visible = false;
  flagG.add(pole, cloth, beam);
  const cup = new THREE.Mesh(new THREE.CircleGeometry(0.0540, 24), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }));
  cup.rotation.x = -Math.PI / 2; cup.position.y = 0.02;
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.054, 0.075, 28), new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.6 })); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.019;
  pin.add(flagG, cup, rim); group.add(pin);
  const clothBase = cloth.geometry.attributes.position.array.slice();

  // ---- tee markers
  const teeH = course.height(0, 0);
  for (const sx of [-5.2, 5.2]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshStandardMaterial({ color: 0x2f7ae5, roughness: 0.35 }));
    m.position.set(sx, course.height(sx, 0.5) + 0.07, 0.5); m.castShadow = true; group.add(m);
  }

  // ---- yardage discs (to the pin) painted as small posts on the centre line
  const posts = [];
  for (const yd of [250, 200, 150, 100, 50]) {
    const m = yd * 0.9144;
    // walk back along the path from the green to find a spot m metres from the pin
    let best = null;
    for (let s = 0; s <= 1; s += 0.002) {
      const p = pointOnPath(H.path, s);
      if (Math.hypot(p.x - H.pin.x, p.z - H.pin.z) >= m) best = p; else if (best) break;
    }
    if (!best || best.z > -20) continue;
    const off = course.halfWidth(0.5) + 1.8;
    const px = best.x + off, pz = best.z;
    if (course.surface(px, pz) === 'water') continue;
    const pg = new THREE.Group(); pg.position.set(px, course.height(px, pz), pz);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), new THREE.MeshStandardMaterial({ color: yd % 100 ? 0xf2f2f2 : 0x3f7bd9, roughness: 0.5 })); post.position.y = 0.55; post.castShadow = true;
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const cg = cv.getContext('2d');
    cg.fillStyle = yd >= 200 ? '#2c6bd1' : yd >= 100 ? '#f3f3f3' : '#e5362f'; cg.fillRect(0, 0, 128, 128); cg.fillStyle = yd >= 200 || yd < 100 ? '#fff' : '#222'; cg.font = 'bold 64px system-ui'; cg.textAlign = 'center'; cg.textBaseline = 'middle'; cg.fillText(String(yd), 64, 70);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide })); plate.position.y = 1.35; plate.castShadow = true;
    pg.add(post, plate); group.add(pg); posts.push({ g: pg, plate });
  }

  // ---- grass tufts (moved around with the player)
  const tuftGeo = (() => {
    const parts = [];
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI, g = new THREE.BufferGeometry();
      const w = 0.045, h = 1;
      const v = new Float32Array([-w, 0, 0, w, 0, 0, 0.012, h * 0.55, 0.02, -0.012, h * 0.55, 0.02, 0.02, h, 0.06]);
      g.setAttribute('position', new THREE.BufferAttribute(v, 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]); g.rotateY(a); g.computeVertexNormals();
      parts.push(g);
    }
    return merge(parts);
  })();
  const tuftMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const U = { uTime: { value: 0 } };
  tuftMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float sw = sin(uTime * 2.3 + ip.x * 0.55 + ip.z * 0.4) * 0.5 + sin(uTime * 3.7 + ip.x * 1.3) * 0.2;
        transformed.x += sw * position.y * position.y * 0.35;`);
  };
  const NT = 24000;
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, NT); tufts.castShadow = false; tufts.receiveShadow = true; tufts.frustumCulled = false; tufts.count = 0;
  group.add(tufts);

  W.hole = { group, course, terrain, greenMesh, waters, pin, flagG, beam, treeClip, cloth, clothBase, tufts, U, posts, tuftCenter: null };
  return W.hole;
}

function pointOnPath(pts, s) {
  let total = 0; const L = [];
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); L.push(l); total += l; }
  let t = s * total;
  for (let i = 0; i < L.length; i++) { if (t <= L[i]) { const f = t / L[i]; return { x: mix(pts[i][0], pts[i + 1][0], f), z: mix(pts[i][1], pts[i + 1][1], f) }; } t -= L[i]; }
  const e = pts[pts.length - 1]; return { x: e[0], z: e[1] };
}

export function disposeHole(W) {
  if (!W.hole) return;
  W.scene.remove(W.hole.group);
  W.hole.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map && m.map !== W.detail) m.map.dispose(); m.dispose(); }); } });
  W.hole = null;
}

// scatter grass tufts around a focus point (only on rough and first cut)
export function scatterGrass(W, fx, fz, heading) {
  const h = W.hole; if (!h) return; const course = h.course;
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  let n = 0;
  const R = 36;
  let seed = Math.floor(fx * 13 + fz * 7) | 1;
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  const cx = fx + heading.x * 16, cz = fz + heading.z * 16;
  for (let i = 0; i < 90000 && n < 24000; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * R;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const s = course.surface(x, z);
    let hgt;
    if (s === 'rough') hgt = 0.26 + rnd() * 0.16;
    else if (s === 'fringe' && rnd() < 0.33) hgt = 0.09 + rnd() * 0.05;
    else continue;
    if (Math.hypot(x - fx, z - fz) < 0.12) continue;
    dummy.position.set(x, course.height(x, z) - 0.02, z); dummy.rotation.set((rnd() - 0.5) * 0.2, rnd() * 6.28, (rnd() - 0.5) * 0.2);
    dummy.scale.set(0.9 + rnd() * 0.8, hgt, 0.9 + rnd() * 0.8); dummy.updateMatrix();
    h.tufts.setMatrixAt(n, dummy.matrix);
    col.setHSL(0.26 + rnd() * 0.05, 0.5 + rnd() * 0.12, 0.045 + rnd() * 0.05); h.tufts.setColorAt(n, col);
    n++;
  }
  h.tufts.count = n; h.tufts.instanceMatrix.needsUpdate = true; if (h.tufts.instanceColor) h.tufts.instanceColor.needsUpdate = true;
}

export function animateScene(W, dt, wind) {
  W.time += dt;
  const h = W.hole; if (!h) return;
  h.U.uTime.value = W.time;
  W.waterNormal.offset.x += dt * 0.012; W.waterNormal.offset.y += dt * 0.007;
  W.clouds.position.x += dt * 2.2;
  // flag cloth ripples downwind
  h.cloth.rotation.y = Math.atan2(-wind.z, wind.x) * 1;     // cloth +x points where the wind blows
  const sp = Math.min(1, Math.hypot(wind.x, wind.z) / 8);
  const p = h.cloth.geometry.attributes.position, b = h.clothBase;
  for (let i = 0; i < p.count; i++) {
    const x = b[i * 3], y = b[i * 3 + 1];
    p.setZ(i, Math.sin(x * 9 - W.time * (4 + sp * 6)) * 0.05 * (x / 0.62) * (0.5 + sp) + (x / 0.62) * 0.04 * Math.sin(y * 6 + W.time * 3) * sp);
    p.setY(i, y - (x / 0.62) * 0.08 * (1 - sp));
  }
  p.needsUpdate = true;
  h.cloth.geometry.computeVertexNormals();
}

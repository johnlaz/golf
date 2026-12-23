// Camera swing input: runs entirely in the browser (works on a phone, no PC needed).
// Tracks either a coloured marker on the club (best) or the centre of motion (fallback) and turns the swing into
// { power, path, face, quality } for the game. Speeds are in "frame widths per second", calibrated by one full swing.

const W = 160, H = 120;                 // analysis resolution (small on purpose: fast on a phone)
const STORE = 'lazlinks.cam.v1';

export function createCameraInput({ onSwing, canReceive = () => true, ui }) {
  const S = {
    on: false, stream: null, facing: 'user', video: null,
    target: null,                       // {h,s,v} of the marker, or null = motion mode
    calibPeak: 3.5,                     // peak tracked speed that counts as 100% power
    calibrating: false,
    prev: null, tr: [],                 // previous gray frame, trajectory samples
    still: 0, armed: false, swinging: false, lastSwingEnd: 0,
    lastPoint: null, vel: null, prevReal: null, lastReal: 0, lastSp: 0, raf: 0, vfc: 0, lastT: 0,
    markT: 0, markTry: 0, light: '', big: false,   // hands-free marker countdown / retry window, big status light
  };
  try { const o = JSON.parse(localStorage.getItem(STORE) || '{}'); if (o.target) S.target = o.target; if (o.calibPeak) S.calibPeak = o.calibPeak; if (o.facing) S.facing = o.facing; } catch {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ target: S.target, calibPeak: S.calibPeak, facing: S.facing })); } catch {} };

  const work = document.createElement('canvas'); work.width = W; work.height = H;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  const say = (m) => ui.status && ui.status(m);

  function rgb2hsv(r, g, b) {
    r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0; if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return { h, s: mx ? d / mx : 0, v: mx };
  }

  async function start() {
    if (S.on) return true;
    if (!navigator.mediaDevices?.getUserMedia) { say('Camera not available here (needs https).'); return false; }
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 24 } } });
    } catch (e) { say('Camera blocked: allow camera access for this site.'); return false; }
    S.video = ui.video; S.video.srcObject = S.stream; S.video.muted = true; S.video.playsInline = true;
    await S.video.play().catch(() => {});
    tuneExposure();
    S.on = true; S.prev = null; S.tr = []; S.still = 0; S.armed = false; S.swinging = false;
    ui.show(true); ui.mirror(S.facing === 'user'); loop();
    S.light = ''; say(S.target ? 'Hold still to arm, then swing.' : 'Set a marker: press Back on the controller (or tap Set marker), then hold your glove in the box.');
    return true;
  }
  // ask for a short exposure (less motion blur) if the phone lets us; undo it if the picture gets too dark
  async function tuneExposure() {
    try {
      const tr = S.stream && S.stream.getVideoTracks()[0]; if (!tr || !tr.getCapabilities) return;
      const cap = tr.getCapabilities(); S.fps = (tr.getSettings && tr.getSettings().frameRate) || 0;
      if (!cap.exposureTime || !(cap.exposureMode || []).includes('manual')) return;
      const want = Math.max(cap.exposureTime.min, Math.min(cap.exposureTime.max, 60));   // about 6 ms (units are 100 us)
      await tr.applyConstraints({ advanced: [{ exposureMode: 'manual', exposureTime: want }] });
      setTimeout(() => {
        if (!S.on) return; wctx.drawImage(S.video, 0, 0, W, H); const d = wctx.getImageData(0, 0, W, H).data; let s = 0;
        for (let p = 0; p < d.length; p += 16) s += d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11;
        S.dark = s / (d.length / 16) / 255; if (S.dark < 0.14 && tr.applyConstraints) tr.applyConstraints({ advanced: [{ exposureMode: 'continuous' }] }).catch(() => {});
      }, 900);
    } catch {}
  }
  function stop() {
    S.on = false; cancelAnimationFrame(S.raf);
    if (S.video && S.vfc && S.video.cancelVideoFrameCallback) S.video.cancelVideoFrameCallback(S.vfc);
    S.stream && S.stream.getTracks().forEach(t => t.stop()); S.stream = null; ui.show(false);
  }
  async function flip() { S.facing = S.facing === 'user' ? 'environment' : 'user'; save(); if (S.on) { stop(); await start(); } }

  function loop() {
    if (!S.on) return;
    const v = S.video;
    const next = () => { if (v.requestVideoFrameCallback) S.vfc = v.requestVideoFrameCallback((now, md) => { frame(md && (md.captureTime || md.presentationTime) || now); next(); }); else S.raf = requestAnimationFrame((now) => { frame(now); next(); }); };
    next();
  }

  // --- one analysis frame: find the tracked point, return {x,y} in 0..1 (or null)
  function locate() {
    wctx.drawImage(S.video, 0, 0, W, H);
    const d = wctx.getImageData(0, 0, W, H).data; const n = W * H;
    let sx = 0, sy = 0, cnt = 0;
    if (S.target) {
      const t = S.target, fast = S.swinging || S.lastSp > S.calibPeak * 0.15;
      const tol = fast ? t.tol * 1.4 : t.tol, smin = Math.max(0.25, t.s * 0.55) * (fast ? 0.65 : 1), vmin = Math.max(0.22, t.v * 0.5) * (fast ? 0.7 : 1);
      for (let i = 0, p = 0; i < n; i++, p += 4) {
        const c = rgb2hsv(d[p], d[p + 1], d[p + 2]);
        let dh = Math.abs(c.h - t.h); if (dh > 180) dh = 360 - dh;
        if (dh < tol && c.s > smin && c.v > vmin) { sx += i % W; sy += (i / W) | 0; cnt++; }
      }
      S.prev = null;
      if (cnt < (fast ? 2 : 3)) return null;
    } else {
      const g = new Uint8Array(n); for (let i = 0, p = 0; i < n; i++, p += 4) g[i] = (d[p] * 77 + d[p + 1] * 151 + d[p + 2] * 28) >> 8;
      const pg = S.prev; S.prev = g; if (!pg) return null;
      for (let i = 0; i < n; i++) { const df = Math.abs(g[i] - pg[i]); if (df > 28) { sx += (i % W) * df; sy += ((i / W) | 0) * df; cnt += df; } }
      if (cnt < 28 * 12) return null;
    }
    return { x: sx / cnt / W, y: sy / cnt / H, n: cnt };
  }

  function frame(now) {
    if (!S.on || S.video.readyState < 2) return;
    const t = now / 1000, dtf = Math.min(0.5, Math.max(0, t - (S.lastT || t))); S.lastT = t;
    let pt = locate();
    if (window.__camDrop > 0 && S.swinging && S.tr.length > 6) { window.__camDrop--; pt = null; }   // test hook: simulate lost frames
    ui.draw(pt, S.tr);
    // hands-free marker setting: count down, then lock onto the brightest colour inside the box
    if (S.markT > 0) { S.markT -= dtf; setLight('mark', Math.max(1, Math.ceil(S.markT)) + ''); say('Hold your glove up inside the box…'); if (S.markT <= 0) { S.markT = 0; S.markTry = 3; } return; }
    if (S.markTry > 0) { S.markTry -= dtf; setLight('mark', '…'); if (autoMark()) { S.markTry = 0; } else if (S.markTry <= 0) { S.markTry = 0; setLight('nomark'); say("Didn't see a bright colour in the box. Press Back to try again."); } return; }
    // marker smeared or hidden for a moment mid-swing: keep going on its last velocity instead of dropping the swing
    if (!pt && S.swinging && S.lastPoint && S.vel && S.lastReal) {
      const ago = t - S.lastReal;
      if (ago < 0.3) pt = { x: Math.max(0, Math.min(1, S.lastPoint.x + S.vel.x * ago)), y: Math.max(0, Math.min(1, S.lastPoint.y + S.vel.y * ago)), n: 0, pred: true };
    }
    // a colour that fills a big part of the picture is the background, not the marker
    S.big = false; if (pt && S.target && pt.n > 1500 && !S.swinging) { pt = null; S.big = true; }
    // speed from the last few samples (frame widths per second)
    let sp = 0;
    if (pt) {
      pt.t = t;
      if (!pt.pred) {
        if (S.prevReal) { const dd = t - S.prevReal.t; if (dd > 0.001 && dd < 0.2) { const vx = (pt.x - S.prevReal.x) / dd, vy = (pt.y - S.prevReal.y) / dd; S.vel = S.vel ? { x: S.vel.x * 0.4 + vx * 0.6, y: S.vel.y * 0.4 + vy * 0.6 } : { x: vx, y: vy }; } }
        S.prevReal = pt; S.lastReal = t; S.lastPoint = pt;
      }
      S.tr.push(pt); if (S.tr.length > 240) S.tr.shift();
      const k = S.tr.length; if (k >= 3) { let j = k - 2; while (j > 0 && t - S.tr[j].t < 0.07) j--; const a = S.tr[j], b = S.tr[k - 1]; sp = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(b.t - a.t, 1e-3); }
      pt.sp = sp; S.lastSp = sp;
    } else if (S.tr.length) { const l = S.tr[S.tr.length - 1]; if (t - l.t > (S.swinging ? 0.55 : 0.3)) { if (S.swinging) endSwing(t); S.tr.length = 0; S.vel = null; S.prevReal = null; } }
    // no marker, or marker not visible: never arm, never swing
    if (!S.target) { S.still = 0; S.armed = false; ui.armed(false); setLight('nomark'); if (S.swinging) { S.swinging = false; } return; }
    if (!pt && !S.swinging) { S.still = 0; if (S.armed) { S.armed = false; ui.armed(false); } setLight(S.big ? 'busy' : 'lost'); return; }
    const enough = S.calibPeak * 0.08, quiet = S.calibPeak * 0.04;   // speed that starts a swing / counts as holding still
    if (!S.swinging) {
      if (sp < quiet) { S.still += dtf; } else if (sp < enough) { /* drifting */ } else if (S.still > 0.4 && (t - S.lastSwingEnd) > 0.6) {
        if (S.calibrating || canReceive()) { S.swinging = true; S.swStart = t; S.swIdx = Math.max(0, S.tr.length - 4); ui.armed(false); setLight('swing'); say('Swing…'); }
        S.still = 0;
      } else if (sp >= enough) S.still = 0;
      const ready = S.still > 0.4 && (S.calibrating || canReceive());
      setLight(ready ? (S.calibrating ? 'calib' : 'armed') : (!S.calibrating && !canReceive() ? 'wait' : 'still'));
      if (ready !== S.armed) { S.armed = ready; ui.armed(ready); if (ready) say(S.calibrating ? 'Calibrating: take your hardest swing.' : 'Armed. Swing!'); else if (!S.calibrating && !canReceive()) say('Wait for your turn…'); }
    } else {
      // the swing is over once the marker has been nearly still for 0.4 s (a short pause at the top does not count)
      if (sp < quiet * 2.5) { if (!S.lowSince) S.lowSince = t; } else S.lowSince = 0;
      if ((S.lowSince && t - S.lowSince > 0.4) || t - S.swStart > 3.5) endSwing(t);
    }
  }

  function endSwing(t) {
    S.swinging = false; S.lowSince = 0; S.lastSwingEnd = t; S.still = 0;
    const seg = S.tr.slice(S.swIdx); S.tr.length = 0; ui.armed(false);
    const r = analyse(seg);
    if (!r) { say('Not a full swing. Try again.' + (window.__camDebug ? ' [' + S.why + ']' : '')); return; }
    if (S.calibrating) { S.calibPeak = Math.max(1.2, r.peak * 0.92); S.calibrating = false; save(); ui.calibrated(); say('Calibrated. That swing is 100% power.'); return; }
    say(`Power ${Math.round(r.power * 100)}% · tempo ${r.ratio ? r.ratio.toFixed(1) + ':1' : '—'}`);
    onSwing({ power: r.power, path: r.path, face: r.face, quality: r.quality, camera: true });
  }

  function analyse(seg) {
    S.why = ''; if (seg.length < 6) { S.why = 'len ' + seg.length; return null; }
    const dur = seg[seg.length - 1].t - seg[0].t; if (dur < 0.35 || dur > 3.3) { S.why = 'dur ' + dur.toFixed(2); return null; }
    // smoothed speed track
    const sp = seg.map((p, i) => { let j = i, k = i; while (j > 0 && p.t - seg[j].t < 0.035) j--; while (k < seg.length - 1 && seg[k].t - p.t < 0.035) k++; const a = seg[j], b = seg[k]; return Math.hypot(b.x - a.x, b.y - a.y) / Math.max(b.t - a.t, 1e-3); });
    let pk = 0; for (let i = 1; i < sp.length; i++) if (sp[i] > sp[pk]) pk = i;
    const peak = sp[pk]; if (peak < S.calibPeak * 0.18) { S.why = 'peak ' + peak.toFixed(2); return null; }
    // top of the backswing: slowest point between the start and the peak (after the first move)
    let top = 0, mn = 1e9; for (let i = 1; i < pk - 1; i++) if (sp[i] < mn) { mn = sp[i]; top = i; }
    const back = seg[top].t - seg[0].t, down = Math.max(0.05, seg[pk].t - seg[top].t);
    const ratio = top > 1 && pk - top > 1 ? back / down : 0;
    const quality = ratio ? Math.max(0.55, Math.min(1, 1 - Math.abs(Math.log(ratio / 2.6)) * 0.34)) : 0.8;
    // steepness of the path at impact: shallow/inside moves draw slightly, steep/over-the-top moves fade or slice
    const a = seg[Math.max(0, pk - 2)], b = seg[Math.min(seg.length - 1, pk + 1)];
    const tilt = Math.abs(Math.atan2(b.y - a.y, Math.abs(b.x - a.x) + 1e-6)) * 180 / Math.PI;
    const path = Math.max(-3, Math.min(3, -(tilt - 50) * 0.08));
    const face = path * 0.5;
    const power = Math.max(0.12, Math.min(1.08, peak / S.calibPeak));
    return { power, path, face, quality, ratio, peak };
  }

  function setLight(name, extra) { const k = name + (extra || ''); if (k === S.light) return; S.light = k; ui.light && ui.light(name, extra || ''); }

  // find the brightest, most colourful cluster in the box (middle of the picture) and use it as the marker
  const BOX = { x0: 0.25, x1: 0.75, y0: 0.2, y1: 0.85 };
  function autoMark() {
    const x0 = Math.round(BOX.x0 * W), x1 = Math.round(BOX.x1 * W), y0 = Math.round(BOX.y0 * H), y1 = Math.round(BOX.y1 * H);
    const d = wctx.getImageData(x0, y0, x1 - x0, y1 - y0).data; const n = d.length / 4;
    const bins = new Float32Array(36), cnt = new Uint16Array(36); let strong = 0;
    for (let p = 0; p < d.length; p += 4) { const c = rgb2hsv(d[p], d[p + 1], d[p + 2]); if (c.s > 0.55 && c.v > 0.5) { const b = Math.min(35, (c.h / 10) | 0); bins[b] += c.s * c.v; cnt[b]++; strong++; } }
    let best = -1, bs = 0; for (let b = 0; b < 36; b++) { const s = bins[b] + bins[(b + 35) % 36] + bins[(b + 1) % 36]; if (s > bs) { bs = s; best = b; } }
    if (best < 0) return false;
    const total = cnt[best] + cnt[(best + 35) % 36] + cnt[(best + 1) % 36];
    if (total < 30 || total > n * 0.45) return false;                 // too little, or the whole box is that colour (a wall)
    const hc = best * 10 + 5; let sh = 0, ss = 0, sv = 0, k = 0, sx = 0, sy = 0;
    for (let p = 0, i = 0; p < d.length; p += 4, i++) { const c = rgb2hsv(d[p], d[p + 1], d[p + 2]); let dh = Math.abs(c.h - hc); if (dh > 180) dh = 360 - dh; if (dh <= 16 && c.s > 0.55 && c.v > 0.5) { let a = c.h - hc; if (a > 180) a -= 360; if (a < -180) a += 360; sh += a; ss += c.s; sv += c.v; k++; } }
    if (k < 20) return false;
    let h = hc + sh / k; if (h < 0) h += 360; if (h >= 360) h -= 360;
    S.target = { h, s: ss / k, v: sv / k, tol: 16 }; save(); S.tr.length = 0; S.still = 0; S.prev = null;
    ui.marker(true); say('Marker locked. Step back, hold still to arm, then swing.'); setLight('still');
    return true;
  }
  function startMarking(secs = 5) { if (!S.on) return; S.markT = secs; S.markTry = 0; S.swinging = false; S.tr.length = 0; S.armed = false; ui.armed(false); setLight('mark', secs + ''); }

  // tap on the preview: use the colour under the finger as the marker
  function pickAt(nx, ny) {
    if (!S.on) return;
    wctx.drawImage(S.video, 0, 0, W, H);
    const x = Math.round(nx * W), y = Math.round(ny * H); const d = wctx.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
    let r = 0, g = 0, b = 0, k = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; k++; }
    const c = rgb2hsv(r / k, g / k, b / k);
    if (c.s < 0.28 || c.v < 0.25) { say('That spot is too dull or grey. Use a bright sticker or tape.'); return; }
    S.target = { h: c.h, s: c.s, v: c.v, tol: 16 }; save(); S.tr.length = 0; S.markT = 0; S.markTry = 0; say('Marker set. Hold still to arm, then swing.'); ui.marker(true);
  }
  function clearMarker() { S.target = null; S.prev = null; S.tr.length = 0; save(); ui.marker(false); say('Marker cleared. Set a new one to swing.'); }
  function calibrate() { if (!S.on) return; if (!S.target) { say('Set a marker first.'); return; } S.calibrating = true; S.tr.length = 0; say('Calibrating: hold still, then take your hardest swing.'); }

  return { start, stop, flip, pickAt, clearMarker, calibrate, startMarking, BOX, state: S, analyse, get on() { return S.on; }, get hasMarker() { return !!S.target; } };
}

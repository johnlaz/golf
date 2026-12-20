// Tiny synthesised sound effects (no audio files).
let ctx = null, master = null, noiseBuf = null, ambTimer = 0, ambGain = null, ambSrc = null;
function init() {
  if (ctx) return true;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { return false; }
}
function noise(dur, type, f0, f1, vol, q = 1) {
  if (!ctx) return;
  const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(freq, dur, vol, type = 'sine', slide = 1) {
  if (!ctx) return; const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
export const sfx = {
  unlock() { if (init() && ctx.state === 'suspended') ctx.resume(); },
  swing(p = 0.8) { noise(0.35, 'bandpass', 500 + 900 * p, 2400 + 1200 * p, 0.25 * (0.4 + p), 1.5); },
  hit(v = 0.8) { noise(0.09, 'highpass', 2500, 1200, 0.9 * v); tone(190 + 200 * v, 0.1, 0.5 * v, 'triangle', 0.5); noise(0.18, 'lowpass', 900, 200, 0.4 * v); },
  thud(mode, surf) {
    if (surf === 'sand') noise(0.25, 'lowpass', 1200, 200, 0.5);
    else if (surf === 'water') noise(0.5, 'bandpass', 900, 300, 0.5, 0.7);
    else if (surf === 'rough') noise(0.2, 'lowpass', 700, 150, 0.45);
    else { noise(0.12, 'lowpass', 1400, 250, 0.5); tone(120, 0.12, 0.25, 'sine', 0.6); }
  },
  splash() { noise(0.7, 'lowpass', 2200, 200, 0.6, 0.6); },
  cup() { tone(420, 0.07, 0.35, 'triangle', 0.7); setTimeout(() => tone(300, 0.1, 0.3, 'triangle', 0.6), 70); noise(0.2, 'lowpass', 900, 200, 0.3); },
  cheer(diff) { if (diff > 0) return; noise(1.4, 'bandpass', 1500, 2200, 0.28, 0.6); [523, 659, 784, 1046].slice(0, diff < -1 ? 4 : 2).forEach((f, i) => setTimeout(() => tone(f, 0.3, 0.2, 'triangle'), i * 110)); },
  tick() { tone(900, 0.03, 0.12, 'square'); },
  ambient(on) {
    clearTimeout(ambTimer); if (!init()) return;
    if (ambSrc) { try { ambSrc.stop(); } catch {} ambSrc = null; }
    if (!on) return;
    ambSrc = ctx.createBufferSource(); ambSrc.buffer = noiseBuf; ambSrc.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; ambGain = ctx.createGain(); ambGain.gain.value = 0.05;
    ambSrc.connect(f); f.connect(ambGain); ambGain.connect(master); ambSrc.start();
    const bird = () => { if (ctx && on) { const b = 2600 + Math.random() * 1600; for (let i = 0; i < 2 + (Math.random() * 3 | 0); i++) setTimeout(() => tone(b, 0.08, 0.025, 'sine', 1.3), i * 110); } ambTimer = setTimeout(bird, 4000 + Math.random() * 7000); };
    ambTimer = setTimeout(bird, 3000);
  },
};

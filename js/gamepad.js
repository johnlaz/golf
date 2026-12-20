// Gamepad input (standard mapping: Xbox-style controllers over Bluetooth or USB).
// poll() once per frame returns edges (pressed/released), held buttons, deadzoned sticks, and digital "nav" edges for menus.

const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'LS', 'RS', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'HOME'];
const DZ = 0.16;
const dz = (v) => (Math.abs(v) < DZ ? 0 : (v - Math.sign(v) * DZ) / (1 - DZ));

export function createGamepad() {
  const prev = new Array(NAMES.length).fill(false);
  const stickPrev = { UP: false, DOWN: false, LEFT: false, RIGHT: false };
  let pad = null;

  function active() {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of list) if (p && p.connected) return p;
    return null;
  }

  function poll() {
    const p = pad = active();
    const out = { connected: !!p, id: p ? p.id : '', pressed: new Set(), released: new Set(), held: new Set(), nav: new Set(), lx: 0, ly: 0, rx: 0, ry: 0 };
    if (!p) { prev.fill(false); return out; }
    p.buttons.forEach((b, i) => {
      const n = NAMES[i]; if (!n) return;
      const down = (i === 6 || i === 7) ? b.value > 0.45 : b.pressed;
      if (down) { out.held.add(n); if (!prev[i]) out.pressed.add(n); } else if (prev[i]) out.released.add(n);
      prev[i] = down;
    });
    out.lx = dz(p.axes[0] || 0); out.ly = dz(p.axes[1] || 0); out.rx = dz(p.axes[2] || 0); out.ry = dz(p.axes[3] || 0);
    for (const d of ['UP', 'DOWN', 'LEFT', 'RIGHT']) if (out.pressed.has(d)) out.nav.add(d);
    const sdir = { UP: out.ly < -0.6, DOWN: out.ly > 0.6, LEFT: out.lx < -0.6, RIGHT: out.lx > 0.6 };
    for (const d in sdir) { if (sdir[d] && !stickPrev[d]) out.nav.add(d); stickPrev[d] = sdir[d]; }
    return out;
  }

  // short rumble scaled by shot power (ignored where the browser has no haptics)
  function rumble(power = 0.6) {
    const a = pad && pad.vibrationActuator;
    if (!a || !a.playEffect) return;
    try { a.playEffect('dual-rumble', { duration: 140 + 220 * power, strongMagnitude: 0.25 + 0.6 * power, weakMagnitude: 0.35 }); } catch {}
  }

  return { poll, rumble, get connected() { return !!pad; } };
}

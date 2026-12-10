// Harbor dawn sky: a grid of rings over a navy → peach gradient. Waves roll out from a point
// below the bottom edge; each ring swells with the wave and its crest catches the light.
// window.dawn.set({ light, energy }) moves the sky: light 0 = before dawn, 1 = full dawn.
// window.dawn.pulse() sends one bright ring out (install finished).
'use strict';

(() => {
  const STOPS = [
    [0.0, [0x0f, 0x1a, 0x30]],
    [0.25, [0x25, 0x39, 0x52]],
    [0.5, [0x61, 0x68, 0x7b]],
    [0.75, [0xb1, 0x88, 0x86]],
    [1.0, [0xd9, 0xab, 0x9e]],
  ];
  const INK = [11, 18, 34];
  const LIGHT = [255, 238, 226];
  const CELL = 15;
  const GLOW_STEPS = 6;
  const TAU = Math.PI * 2;

  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0;
  let H = 0;
  let dpr = 1;

  // Eased toward their targets each frame, so state changes glide.
  const target = { light: 0, energy: 0.35 };
  const now = { light: 0, energy: 0.35 };
  let phase = 0;
  let pulseAt = -1;
  let last = performance.now();

  function color(u) {
    u = Math.min(1, Math.max(0, u));
    for (let i = 1; i < STOPS.length; i++) {
      const [t1, c1] = STOPS[i];
      if (u <= t1) {
        const [t0, c0] = STOPS[i - 1];
        const f = (u - t0) / (t1 - t0);
        return c0.map((a, k) => a + (c1[k] - a) * f);
      }
    }
    return STOPS[STOPS.length - 1][1];
  }

  // Where on the gradient row y sits: dawn lifts the warm colors up the sky.
  const along = (y) => Math.min(1, (y / H) * (0.62 + 0.25 * now.light) + 0.38 * now.light);
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, f) => a.map((v, k) => v + (b[k] - v) * f);

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const ease = 1 - Math.exp(-dt * 2.2);
    now.light += (target.light - now.light) * ease;
    now.energy += (target.energy - now.energy) * ease;
    if (!still) phase += dt * (0.7 + 1.6 * now.energy);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    for (let i = 0; i <= 8; i++) sky.addColorStop(i / 8, rgb(color(along((i / 8) * H))));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // The waves' source: below the bottom edge, right of center.
    const sx = W * 0.62;
    const sy = H + 70;
    const pulseR = pulseAt < 0 ? -1 : (t - pulseAt) * 0.42;
    if (pulseR > Math.hypot(W, H) + 200) pulseAt = -1;

    // Faint grid
    ctx.fillStyle = rgb(INK, 0.16);
    for (let x = 0; x < W; x += CELL) ctx.fillRect(x, 0, 1, H);
    for (let y = 0; y < H; y += CELL) ctx.fillRect(0, y, W, 1);

    // Batched: one ink path per row (its colour follows the row), highlights in a few alpha steps.
    const glow = Array.from({ length: GLOW_STEPS }, () => new Path2D());
    const glowDots = Array.from({ length: GLOW_STEPS }, () => new Path2D());
    ctx.lineWidth = 1;
    for (let y = CELL / 2; y < H; y += CELL) {
      const base = color(along(y));
      const lum = (base[0] * 0.3 + base[1] * 0.59 + base[2] * 0.11) / 255;
      const rings = new Path2D();
      const dots = new Path2D();
      for (let x = CELL / 2; x < W; x += CELL) {
        const d = Math.hypot(x - sx, y - sy);
        // Travelling wave, 0..1 at the crest.
        const wave = 0.5 + 0.5 * Math.sin(d * 0.045 - phase * 2.4);
        let crest = wave ** 6 * (0.35 + 0.65 * now.energy);
        if (pulseR > 0) crest = Math.max(crest, Math.exp(-(((d - pulseR) / 34) ** 2)));
        const r = CELL * (0.2 + 0.1 * wave * (0.4 + now.energy) + 0.08 * crest);
        rings.moveTo(x + r, y);
        rings.arc(x, y, r, 0, TAU);
        const step = Math.min(GLOW_STEPS - 1, Math.floor(crest * GLOW_STEPS));
        if (crest > 0.05) {
          glow[step].moveTo(x + r, y);
          glow[step].arc(x, y, r, 0, TAU);
        }
        if (crest > 0.3) {
          glowDots[step].moveTo(x + 1.1, y);
          glowDots[step].arc(x, y, 1.1, 0, TAU);
        } else {
          dots.moveTo(x + 1.1, y);
          dots.arc(x, y, 1.1, 0, TAU);
        }
      }
      const ink = rgb(mix(INK, base, 0.25), 0.28 + 0.12 * lum);
      ctx.strokeStyle = ink;
      ctx.stroke(rings);
      ctx.fillStyle = ink;
      ctx.fill(dots);
    }
    const shine = 0.35 + 0.45 * now.light;
    for (let i = 0; i < GLOW_STEPS; i++) {
      const a = (i + 0.5) / GLOW_STEPS;
      ctx.strokeStyle = rgb(LIGHT, a * shine);
      ctx.stroke(glow[i]);
      ctx.fillStyle = rgb(LIGHT, a * 0.7);
      ctx.fill(glowDots[i]);
    }
    requestAnimationFrame(frame);
  }

  window.dawn = {
    set(next) {
      Object.assign(target, next);
    },
    jump(next) {
      Object.assign(target, next);
      Object.assign(now, next);
    },
    pulse() {
      pulseAt = performance.now();
    },
  };

  resize();
  addEventListener('resize', resize);
  requestAnimationFrame(frame);
})();

// Test scenario shared by test.html and verify.mjs: patchy snow on the badge melting into runoff. Not part of the deliverable solver.
export const BADGE = { cx: 60, cy: 60, half: 50, rad: 22 };
export function sdf(x, y) { const qx = Math.abs(x - 60) - 28, qy = Math.abs(y - 60) - 28, ax = Math.max(qx, 0), ay = Math.max(qy, 0); return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - 22; }
export function createScenario({ n = 128, seed = 3, cover = 0.55, runoff = 0.30 } = {}) {
  const cell = 120 / n, ice = new Float32Array(n * n), source = new Float32Array(n * n), pore = new Float32Array(n * n), rate = new Float32Array(n * n);
  let s = seed; const R = () => { s = (s * 16807 + 11) % 2147483647; return s / 2147483647; };
  const noise = (sc) => { const m = Math.ceil(120 / sc) + 2, a = Array.from({ length: m * m }, R); return (x, y) => { const u = x / sc, v = y / sc, i = u | 0, j = v | 0; let f = u - i, g = v - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return (a[j * m + i] * (1 - f) + a[j * m + i + 1] * f) * (1 - g) + (a[(j + 1) * m + i] * (1 - f) + a[(j + 1) * m + i + 1] * f) * g; }; };
  const a = noise(26), b = noise(9), c = noise(3.5), d = noise(14);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * cell, y = (j + 0.5) * cell, k = j * n + i; if (sdf(x, y) > -0.8) continue;
    const v = 0.55 * a(x, y) + 0.3 * b(x, y) + 0.15 * c(x, y) + 0.0022 * (60 - y); ice[k] = Math.max(0, (v - (1 - cover) * 0.98) * 16); rate[k] = 0.6 + 0.8 * d(x, y);
  }
  const env = { n, cell, ice, source, sdf, gravity: [0, 9810], heat: 0.5 };
  let released = 0;
  return { env, get released() { return released; }, step(dt, heat) {
    env.heat = heat; source.fill(0);
    const m0 = 0.55 * heat * dt, f = Math.min(1, dt * 24);
    for (let j = n - 1; j >= 0; j--) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (ice[k] > 0) {
        const edge = (ice[k - 1] <= 0.05) + (ice[k + 1] <= 0.05) + (ice[k - n] <= 0.05) + (ice[k + n] <= 0.05);
        const m = Math.min(ice[k], m0 * rate[k] * (1 + 1.1 * edge)); ice[k] -= m; pore[k] += m * runoff * cell * cell;
        if (ice[k] < 0.05) { ice[k] = 0; source[k] += (pore[k] * 0.6 + 0.03 * cell * cell) / dt * 1; released += pore[k] * 0.6 + 0.03 * cell * cell; pore[k] *= 0.4; }
      }
      if (pore[k] > 0) { const q = ice[k] > 0 ? pore[k] * f : pore[k]; pore[k] -= q; if (j < n - 1 && ice[k + n] > 0) pore[k + n] += q; else if (j < n - 1) { source[k + n] += q / dt; released += q; } }
    }
  } };
}

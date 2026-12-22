// Lagrangian water drops on a vertical glossy badge. Classic-script build of research/drops-lagrangian/drops.js.
// Units: mm, s, mm^3 (= uL). y points DOWN (gravity). No dependencies; browser + node.
//
// Physics in one paragraph (derivation and sources in research/02-drops-lagrangian.md):
//   static : a drop stays pinned while  g V < Cs * w * P(x,y)           (Furmidge, C = k (gamma/rho)(cos th_r - cos th_a))
//   sliding: V dU/dt = g V cos(phi) - Ck * w * P - beta * w * nu * U    (kinetic hysteresis + contact-line friction)
//   radius : the footprint is free between the receding and the advancing size -> pinned outlines, CCR evaporation
//   trail  : cross-section A = kt * w * 0.94 lc Ca^(2/3) (Landau-Levich), breaks into beads (Rayleigh-Plateau spacing)
//   rim    : water is held on the sharp lower edge, slides along it, hangs, pinches off (Tate * Harkins-Brown)

const createDrops = (() => {
const PHYS = {
  gamma: 7.5e4,        // surface tension / density, mm^3/s^2 (75 mN/m, cold water)
  nu: 1.4,             // kinematic viscosity mm^2/s (~8 C)
  thA: 80, thR: 50,    // advancing / receding contact angle, deg (acrylic / lightly waxed enamel, not lab-clean glass)
  k: 0.774,            // retention prefactor 24/pi^3 (circular base)
  kin: 0.70,           // kinetic / static hysteresis force
  beta: 85,            // contact-line friction coefficient (dimensionless)
  kTrail: 0.42,        // share of the contact width that sheds film
  rEdge: 2.0,          // effective hanging radius on the rim, mm
};

const DEG = Math.PI / 180, PI = Math.PI;
const capG = th => { const c = Math.cos(th), s = Math.sin(th); return PI * (2 - 3 * c + c * c * c) / (3 * s * s * s); };
// height of a spherical cap of volume V on a footprint of radius r
function capHeight(V, r) {
  const q = 3 * V / PI, s = Math.sqrt(q * q + r * r * r * r * r * r);
  return Math.cbrt(q + s) - Math.cbrt(s - q);
}
// Harkins-Brown fraction psi(r / V^(1/3)), quadratic fit through the usual table values
function harkinsBrown(rel) { return Math.max(0.55, Math.min(0.95, 0.9045 - 0.7249 * rel + 0.4293 * rel * rel)); }
function tateVolume(rEdge = PHYS.rEdge, g = 9810) {
  const VT = 2 * PI * rEdge * PHYS.gamma / g; let V = 0.62 * VT;
  for (let i = 0; i < 20; i++) V = VT * harkinsBrown(rEdge / Math.cbrt(V));
  return { ideal: VT, released: V };
}

// Volume of the tapered cap relative to an untapered cap of the same rx, ry, height (table over p, matches the splat shader)
// half width along the axis u in [-1,1]: sqrt(1-u^2) * N * (f + (1-f)(1+u)/2)^p ; the floor f keeps the tail end round
const TAPER_FLOOR = 0.13;
const taperNorm = p => { const g = (1 - TAPER_FLOOR) / 2, c = TAPER_FLOOR + g, u = (-c + Math.sqrt(c * c + 4 * g * g * p * (1 + p))) / (2 * g * (1 + p)); return 1 / (Math.sqrt(1 - u * u) * Math.pow(c + g * u, p)); };
const SV = (() => { const t = []; for (let k = 0; k <= 14; k++) { const p = k / 10, N = taperNorm(p); let a = 0, b = 0; for (let i = 0; i < 80; i++) for (let j = -60; j < 60; j++) { const u = -1 + (i + 0.5) / 40, v = (j + 0.5) / 50, m = N * Math.pow(TAPER_FLOOR + (1 - TAPER_FLOOR) * (1 + u) / 2, p), r2 = u * u + v * v / (m * m), q2 = u * u + v * v; if (r2 < 1) a += (1 - r2) * Math.min(1, m); if (q2 < 1) b += 1 - q2; } t.push(a / b); } return t; })();
const shapeVolume = p => { const q = Math.min(13.99, Math.max(0, p * 10)), i = q | 0; return SV[i] + (SV[i + 1] - SV[i]) * (q - i); };

function createDrops(opts = {}) {
  const D = opts.domain ?? 120, MAX = opts.maxDrops ?? 2500, P = { ...PHYS, ...(opts.phys || {}) };
  const killY = opts.killY ?? D * 1.7;
  let s0 = (opts.seed ?? 1) >>> 0;
  const rnd = () => { s0 = (s0 + 0x6D2B79F5) | 0; let t = Math.imul(s0 ^ (s0 >>> 15), 1 | s0); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * PI * rnd());
  const logn = (med, sig) => med * Math.exp(sig * gauss());

  const gA = capG(P.thA * DEG), gR = capG(P.thR * DEG), gM = capG(0.5 * (P.thA + P.thR) * DEG);
  const Cs = P.k * P.gamma * (Math.cos(P.thR * DEG) - Math.cos(P.thA * DEG)); // mm^3/s^2 per (unit width) -> mm^4/s^2
  const PIN = 0, RUN = 1, RIM = 2, NECK = 3;

  // ---- state -------------------------------------------------------------
  const F = () => new Float32Array(MAX);
  const x = F(), y = F(), V = new Float64Array(MAX), r = F(), U = F(), hd = F(), as = F(), ps = F(), sk = F(), wob = F(), wph = F(),
    age = F(), grace = F(), seed = F(), fs = F(), tl = F(), lamb = F(), tLen = F(), hy = F(), hv = F(), vdet = F(), asR = F(), iceT = F(), kx = F(), ky = F(); // kx, ky: elongation still to come after a merger
  const tVol = new Float64Array(MAX);
  const st = new Uint8Array(MAX), alive = new Uint8Array(MAX), hn = new Uint8Array(MAX), hh = new Uint8Array(MAX);
  const uid = new Uint32Array(MAX), own = new Uint32Array(MAX);
  const NL = 2, lx = new Float32Array(MAX * NL), ly = new Float32Array(MAX * NL), lv = new Float64Array(MAX * NL), lr = new Float32Array(MAX * NL);
  const HK = 28, HS = 0.42, hx = new Float32Array(MAX * HK), hyy = new Float32Array(MAX * HK);
  const scal = [x, y, V, r, U, hd, as, ps, sk, wob, wph, age, grace, seed, fs, tl, lamb, tLen, hy, hv, vdet, asR, iceT, kx, ky, tVol, st, alive, hn, hh, uid, own];
  let n = 0, nextUid = 1, time = 0;
  const led = { sourced: 0, evaporated: 0, absorbed: 0, fallen: 0 };
  const falls = [];
  const stats = { drips: [], runsStarted: 0, stops: 0, toRim: 0, merges: 0, beads: 0 };

  // ---- surface heterogeneity: smooth 2-octave noise + sparse defects -------
  const PN = 256, pinT = new Float32Array(PN * PN);
  {
    const lattice = (m) => { const a = new Float32Array(m * m); for (let i = 0; i < a.length; i++) a[i] = rnd() * 2 - 1; return a; };
    const add = (scale, amp) => {
      const m = Math.ceil(D / scale) + 2, a = lattice(m);
      for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) {
        const u = i / PN * D / scale, v = j / PN * D / scale, iu = u | 0, iv = v | 0; let fu = u - iu, fv = v - iv; fu = fu * fu * (3 - 2 * fu); fv = fv * fv * (3 - 2 * fv);
        const q = a[iv * m + iu] * (1 - fu) * (1 - fv) + a[iv * m + iu + 1] * fu * (1 - fv) + a[(iv + 1) * m + iu] * (1 - fu) * fv + a[(iv + 1) * m + iu + 1] * fu * fv;
        pinT[j * PN + i] += amp * q;
      }
    };
    pinT.fill(1); add(9, 0.16); add(2.6, 0.30); add(1.2, 0.12);
    const nd = Math.round(D * D * 0.006);
    for (let d = 0; d < nd; d++) { const cx = rnd() * PN, cy = rnd() * PN, a = 0.25 + rnd() * 0.5, R = 1 + rnd() * 1.6; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const X = (cx + i) | 0, Y = (cy + j) | 0; if (X >= 0 && Y >= 0 && X < PN && Y < PN) pinT[Y * PN + X] += a * Math.exp(-(i * i + j * j) / (R * R)); } }
    for (let i = 0; i < pinT.length; i++) pinT[i] = Math.max(0.55, pinT[i]);
  }
  const bil = (T, m, px, py) => {
    let u = px / D * m - 0.5, v = py / D * m - 0.5; u = u < 0 ? 0 : u > m - 1.001 ? m - 1.001 : u; v = v < 0 ? 0 : v > m - 1.001 ? m - 1.001 : v;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * m + i;
    return (T[o] * (1 - a) + T[o + 1] * a) * (1 - b) + (T[o + m] * (1 - a) + T[o + m + 1] * a) * b;
  };
  const pinAt = (px, py) => bil(pinT, PN, px, py);

  // residual micro-film left by runners (mm^3 per cell); also the "wet track" that later drops follow
  const RN = 128, RC = D / RN, resid = new Float32Array(RN * RN), wetRef = RC * RC * 0.003;
  const wetAt = (px, py) => { const w = bil(resid, RN, px, py) / wetRef; return w > 1 ? 1 : w; };

  // ---- film (water that has arrived but not beaded yet), on the env grid ---
  let film = null, thr = null, fn = 0, skin = null, thrS = null; // skin: melt water on the face of the ice, waiting to bead
  const absorbed = { grid: null };
  const newSkin = () => 0.25 + 3.2 * rnd() ** 2; // beads start at few places; elsewhere the film trickles on
  const newThr = () => Math.min(0.9, Math.max(0.0035, logn(0.028, 1.05)));

  // ---- spatial hash --------------------------------------------------------
  const HC = 2.0, HN = Math.ceil(D / HC) + 2, head = new Int32Array(HN * HN), nxt = new Int32Array(MAX);
  let rMax = 1;
  const hc = v => { const i = (v / HC + 1) | 0; return i < 0 ? 0 : i >= HN ? HN - 1 : i; };
  function hashAdd(i) { const c = hc(y[i]) * HN + hc(x[i]); nxt[i] = head[c]; head[c] = i; }
  function rebuild() { head.fill(-1); rMax = 0.5; for (let i = 0; i < n; i++) if (alive[i]) { hashAdd(i); const q = r[i] * Math.sqrt(as[i]); if (q > rMax) rMax = q; } }

  function add(px, py, vol, state = PIN) {
    if (n >= MAX) return -1;
    const i = n++;
    for (const a of scal) a[i] = 0;
    x[i] = px; y[i] = py; V[i] = vol; r[i] = Math.cbrt(vol / gM); as[i] = 1; asR[i] = 1 + 0.32 * rnd() * rnd() + 0.03; ps[i] = rnd() * PI; seed[i] = 1 + ((rnd() * 4000) | 0);
    fs[i] = pinAt(px, py); alive[i] = 1; st[i] = state; uid[i] = nextUid++; lamb[i] = 1; vdet[i] = 1 + 0.10 * gauss();
    for (let l = 0; l < NL; l++) lv[i * NL + l] = 0;
    hashAdd(i); return i;
  }
  const mainVol = i => { let v = V[i]; for (let l = 0; l < NL; l++) v -= lv[i * NL + l]; return v; };
  // support radius of the footprint in direction (dx,dy)
  function reach(i, dx, dy, d) {
    const a = as[i]; if (a < 1.05 || d < 1e-6) return r[i];
    const c = (dx * Math.cos(ps[i]) + dy * Math.sin(ps[i])) / d, c2 = c * c; return r[i] / Math.sqrt(c2 / a + (1 - c2) * a);
  }
  // survivor i takes drop j. The smaller one lives on as a lobe that drains in (visible neck), centre of mass is conserved.
  function absorb(i, j) {
    stats.merges++;
    let Vi = V[i], Vj = V[j]; U[i] = U[i] * Vi / (Vi + Vj) + (st[j] === RUN ? U[j] * Vj / (Vi + Vj) : 0);
    if (Vj > Vi && st[i] <= RUN && st[j] <= RUN) { // geometry of the bigger one leads
      let t; t = x[i]; x[i] = x[j]; x[j] = t; t = y[i]; y[i] = y[j]; y[j] = t; t = r[i]; r[i] = r[j]; r[j] = t; t = as[i]; as[i] = as[j]; as[j] = t; t = ps[i]; ps[i] = ps[j]; ps[j] = t;
      t = seed[i]; seed[i] = seed[j]; seed[j] = t;
      for (let l = 0; l < NL; l++) { const a = i * NL + l, b = j * NL + l; t = lx[a]; lx[a] = lx[b]; lx[b] = t; t = ly[a]; ly[a] = ly[b]; ly[b] = t; t = lv[a]; lv[a] = lv[b]; lv[b] = t; t = lr[a]; lr[a] = lr[b]; lr[b] = t; }
      t = Vi; Vi = Vj; Vj = t; if (st[i] === RUN) { seedHist(i); tl[i] *= 0.45 * Vj / Vi; } else { tl[i] = 0; hn[i] = 0; } t = kx[i]; kx[i] = kx[j]; kx[j] = t; t = ky[i]; ky[i] = ky[j]; ky[j] = t;
    }
    V[i] = Vi + Vj; iceT[i] = Math.max(iceT[i], iceT[j]);
    let s = i * NL; if (lv[s] > 0) s = lv[s + 1] < lv[s] ? s + 1 : s;
    if (lv[s] > 0) { const m = mainVol(i), q = lv[s]; x[i] += lx[s] * q / (m + q); y[i] += ly[s] * q / (m + q); lv[s] = 0; }
    lv[s] = Vj; lx[s] = x[j] - x[i]; ly[s] = y[j] - y[i]; lr[s] = r[j];
    // elongation of the merged contact line along the line of centres; it only relaxes down to the pinned aspect asR
    const d = Math.hypot(lx[s], ly[s]), e = Math.min(1.1, 2.4 * d / Math.max(r[i], 0.05) * Vj / V[i]);
    if (st[i] === PIN && d > 1e-4) {
      const a1 = Math.atan2(ly[s], lx[s]); kx[i] += e * Math.cos(2 * a1); ky[i] += e * Math.sin(2 * a1); // the contact line follows within a few hundredths of a second
    }
    wob[i] = Math.min(0.30, wob[i] + 0.45 * Vj / V[i]); if (st[i] === PIN) fs[i] = pinAt(x[i], y[i]);
    alive[j] = 0; V[j] = 0; if (tVol[j]) { V[i] += tVol[j]; tVol[j] = 0; }
  }
  function drainLobes(i, dt) {
    for (let l = 0; l < NL; l++) {
      const s = i * NL + l; if (!(lv[s] > 0)) continue;
      const tau = 0.018 + 2.6 * Math.sqrt(V[i] / P.gamma), m = mainVol(i);
      let q = lv[s] * (1 - Math.exp(-dt / tau)); if (lv[s] - q < 0.004 * V[i]) q = lv[s];
      const wx = lx[s] * q / (m + q), wy = ly[s] * q / (m + q); x[i] += wx; y[i] += wy; lv[s] -= q;
      if (st[i] === RUN) { const c = U[i] * dt * 0.8; lx[s] -= Math.sin(hd[i]) * c; ly[s] -= Math.cos(hd[i]) * c; const d = Math.hypot(lx[s], ly[s]); if (d > r[i]) { lx[s] *= r[i] / d; ly[s] *= r[i] / d; } }
      const k = Math.exp(-dt / (tau * 2.2)); lx[s] = (lx[s] - wx) * k; ly[s] = (ly[s] - wy) * k;
    }
  }
  function relaxFoot(i, dt) {
    const m = mainVol(i), rmin = Math.cbrt(m / gA), rmax = Math.cbrt(m / gR);
    if (r[i] < rmin) { r[i] += (rmin - r[i]) * (1 - Math.exp(-dt / 0.030)); if (r[i] < 0.95 * rmin) r[i] = 0.95 * rmin; } else if (r[i] > rmax) r[i] += (rmax - r[i]) * (1 - Math.exp(-dt / (0.05 + 0.05 * r[i])));
  }

  // ---- outline helpers -----------------------------------------------------
  let sdf = null; const nrm = [0, 1];
  function sdNormal(px, py) { const e = 0.05, a = sdf(px + e, py) - sdf(px - e, py), b = sdf(px, py + e) - sdf(px, py - e), l = Math.hypot(a, b) || 1; nrm[0] = a / l; nrm[1] = b / l; }
  let segs = new Float32Array(6 * 1024), nseg = 0;
  function seg(x0, y0, x1, y1, w, h) { if ((nseg + 1) * 6 > segs.length) { const q = new Float32Array(segs.length * 2); q.set(segs); segs = q; } const o = nseg++ * 6; segs[o] = x0; segs[o + 1] = y0; segs[o + 2] = x1; segs[o + 3] = y1; segs[o + 4] = w; segs[o + 5] = h; }

  // point at arc distance d behind the head along the recorded path
  const pt = [0, 0, 0, 1];
  function behind(i, d) {
    let px = x[i], py = y[i], left = d, k = hh[i], cnt = hn[i], dx = -Math.sin(hd[i]), dy = -Math.cos(hd[i]);
    while (cnt > 0) {
      const qx = hx[i * HK + k], qy = hyy[i * HK + k], L = Math.hypot(qx - px, qy - py);
      if (L > 1e-4) { dx = (qx - px) / L; dy = (qy - py) / L; }
      if (L >= left) { pt[0] = px + dx * left; pt[1] = py + dy * left; pt[2] = dx; pt[3] = dy; return; }
      left -= L; px = qx; py = qy; k = (k + HK - 1) % HK; cnt--;
    }
    pt[0] = px + dx * left * 0; pt[1] = py; pt[2] = dx; pt[3] = dy; // history exhausted: clamp to its end
  }
  const tailLen = i => r[i] * (1.0 + 2.1 * tl[i]);

  // path history starts at the drop's own rear edge, so the first moving frame has the same outline as the last resting one
  function seedHist(i) { const c = Math.min(HK - 4, Math.ceil(1.6 * r[i] / HS) + 1), sx = Math.sin(hd[i]), sy = Math.cos(hd[i]); for (let k = 0; k < c; k++) { const d = (c - 1 - k) * HS; hx[i * HK + k] = x[i] - sx * d; hyy[i * HK + k] = y[i] - sy * d; } hh[i] = c - 1; hn[i] = c; }
  function startRun(i, G, iceTop) {
    st[i] = RUN; U[i] = Math.max(U[i], 2); hd[i] = 0; seedHist(i); tLen[i] = 0; tVol[i] = 0; lamb[i] = logn(4.2, 0.4); stats.runsStarted++;
    if (iceTop) { // the neck under the snow snaps: part of the water stays at the feeding point
      const q = V[i] * (0.10 + 0.12 * rnd()), b = add(x[i] + 0.2 * r[i] * gauss() * 0.5, y[i] - r[i] * 0.62, q); if (b >= 0) { V[i] -= q; grace[b] = 0.5; own[b] = uid[i]; as[b] = 1.5; ps[b] = PI / 2; iceT[b] = 1; }
    }
  }
  function emitBead(i) {
    const L = tLen[i], use = st[i] === RUN ? 0.12 + 0.88 * rnd() : 1, q = tVol[i] * use; tLen[i] = 0; tVol[i] -= q; if (q <= 0) return; // uneven beads: the rest is carried on to the next one
    let keep = q * 0.05; // stays as micro-film on the track
    behind(i, tailLen(i) + L * 0.5);
    const cx = pt[0], cy = pt[1], ang = Math.atan2(pt[3], pt[2]);
    const c = Math.min(RN - 1, Math.max(0, (cy / RC) | 0)) * RN + Math.min(RN - 1, Math.max(0, (cx / RC) | 0));
    let left = q - keep;
    for (let k = 0, m = (rnd() * 3.4) | 0; k < m && left > 0.02; k++) { // satellites from the thinning necks between beads
      const s = left * 0.16 * Math.pow(rnd(), 2.2) + 0.0015, t = (rnd() < 0.5 ? -1 : 1) * L * (0.24 + 0.28 * rnd()), b = add(cx + pt[2] * t + 0.16 * gauss(), cy + pt[3] * t, s); if (b >= 0) { left -= s; grace[b] = 0.4; own[b] = uid[i]; as[b] = 1 + rnd(); ps[b] = ang; }
    }
    const off = (rnd() - 0.5) * L * 0.35, b = add(cx + pt[2] * off + 0.10 * gauss(), cy + pt[3] * off, left);
    if (b >= 0) { stats.beads++; r[b] = Math.cbrt(left / gR) * 0.94; grace[b] = 0.4; own[b] = uid[i]; ps[b] = ang; as[b] = Math.min(4.2, Math.max(1.2, L / (2 * r[b]))); asR[b] = 1.03 + 0.45 * rnd() * rnd(); left = 0; }
    resid[c] += keep + left; lamb[i] = logn(3.4, 0.55);
  }

  // =========================================================================
  function step(dt, env) {
    dt = Math.min(dt, 0.05); time += dt; nseg = 0; sdf = env.sdf;
    const N = env.n, cell = env.cell, ice = env.ice, src = env.source, heat = env.heat ?? 0, freeze = env.freeze ?? 0;
    const gx = env.gravity ? env.gravity[0] : 0, gy = env.gravity ? env.gravity[1] : 9810, G = Math.hypot(gx, gy) || 1e-6, gdx = gx / G, gdy = gy / G, gAng = Math.atan2(gdx, gdy);
    if (fn !== N) { fn = N; film = new Float32Array(N * N); thr = new Float32Array(N * N); absorbed.grid = new Float32Array(N * N); for (let i = 0; i < thr.length; i++) thr[i] = newThr(); skin = new Float32Array(N * N); thrS = Float32Array.from(thr, () => rnd() < 0.045 ? newSkin() : 0); }
    absorbed.grid.fill(0);
    const wet = env.wet, top = env.top; // wet ice does not stop a drop: it runs over it
    const wetIce = (px, py) => { if (!wet) return 0; const i = (px / cell) | 0, j = (py / cell) | 0; return i < 0 || j < 0 || i >= N || j >= N ? 0 : wet[j * N + i]; };
    const iceAt = (px, py) => { if (wetIce(px, py) > 0.3) return 0; const i = (px / cell) | 0, j = (py / cell) | 0; return i < 0 || j < 0 || i >= N || j >= N ? 0 : ice[j * N + i]; };
    const evapK = 8.6e-4 * (0.6 + 16 * heat * heat); // mm^3/s per mm of radius (diffusion-limited)
    rebuild();

    // 1. film -> feed a touching drop / creep along the snow edge / bead up --------------------
    const crowd = n > MAX * 0.8 ? 1 + 40 * (n / MAX - 0.8) : 1;
    for (let j = N - 1; j >= 0; j--) for (let i = 0; i < N; i++) {
      const c = j * N + i; const q0 = src[c] * dt; if (q0 > 0) { film[c] += q0; led.sourced += q0; }
      let f = film[c]; if (f < 1e-6) continue;
      if (ice[c] > 0.05) { if (j < N - 1) { film[c + N] += f; film[c] = 0; } continue; }
      const cx = (i + 0.5) * cell, cy = (j + 0.5) * cell;
      let best = -1, bg = 0.75; const x0 = hc(cx - rMax - 0.8), x1 = hc(cx + rMax + 0.8), y0 = hc(cy - rMax - 0.8), y1 = hc(cy + rMax + 0.8);
      for (let b = y0; b <= y1; b++) for (let a = x0; a <= x1; a++) for (let k = head[b * HN + a]; k >= 0; k = nxt[k]) { if (!alive[k] || V[k] < 0.02) continue; const dx = cx - x[k], dy = cy - y[k], g = Math.hypot(dx, dy) - r[k] - 0.15 * r[k]; if (g < bg) { bg = g; best = k; } }
      if (best >= 0) { const q = f * Math.min(1, dt / 0.10); film[c] -= q; V[best] += q; const s = 0.35 * q / V[best]; if (st[best] === PIN) { x[best] += (cx - x[best]) * s; y[best] += (cy - y[best]) * s; } continue; }
      if (sdf(cx, cy) > -0.4) { if (f < 0.25) continue; let bx = cx, by = cy; const sd = sdf(cx, cy); sdNormal(cx, cy); if (nrm[0] * gdx + nrm[1] * gdy < 0.25) { bx -= nrm[0] * (sd + 1.2); by -= nrm[1] * (sd + 1.2); } const b = add(bx, by, f, PIN); if (b >= 0) film[c] = 0; continue; }
      // creep to a lower neighbour that also touches snow: water gathers at the lowest points of the edge
      if (j < N - 1 && ice[c - N] > 0.05) {
        let t = -1; const L = i > 0, R = i < N - 1; if (L && ice[c + N - 1] <= 0.05 && ice[c - 1] > 0.05) t = c + N - 1; if (R && ice[c + N + 1] <= 0.05 && ice[c + 1] > 0.05 && (t < 0 || rnd() < 0.5)) t = c + N + 1;
        if (t >= 0) { const q = f * Math.min(1, dt / 0.12); film[c] -= q; film[t] += q; f -= q; }
      }
      if (f > thr[c] * crowd) {
        const top = j > 0 && ice[c - N] > 0.05, b = add(cx + (rnd() - 0.5) * cell, cy + (rnd() - 0.5) * cell + (top ? Math.cbrt(f / gM) * 0.5 : 0), f);
        if (b >= 0) { film[c] = 0; thr[c] = newThr(); as[b] = 1 + 0.6 * rnd() * rnd(); }
      }
    }
    if (top) for (let k = 0; k < n; k++) { // drops drink the film they sit on
      if (!alive[k] || st[k] > RUN) continue; const R = r[k] + 0.4, x0 = Math.max(0, ((x[k] - R) / cell) | 0), x1 = Math.min(N - 1, ((x[k] + R) / cell) | 0), y0 = Math.max(0, ((y[k] - R) / cell) | 0), y1 = Math.min(N - 1, ((y[k] + R) / cell) | 0);
      for (let b = y0; b <= y1; b++) for (let a = x0; a <= x1; a++) { const c = b * N + a, q = skin[c] * Math.min(1, dt / 0.08); if (q > 0) { skin[c] -= q; V[k] += q; } }
    }
    if (top) for (let c = 0; c < top.length; c++) {
      const q = top[c] * dt; if (q > 0) { skin[c] += q; led.sourced += q; }
      if (skin[c] <= 0) continue;
      if (!thrS[c]) { const m = skin[c] * Math.min(1, dt / 0.12); skin[c] -= m; const t = c + N + (rnd() < 0.25 ? -1 : rnd() < 0.33 ? 1 : 0); if (t < top.length) skin[t] += m; else film[c] += m; continue; }
      if (skin[c] > thrS[c] * crowd) {
        const i = c % N, px = (i + rnd()) * cell, py = ((c - i) / N + rnd()) * cell; if (sdf(px, py) > -0.6) { film[c] += skin[c]; skin[c] = 0; continue; }
        const b = add(px, py, skin[c]); if (b >= 0) { skin[c] = 0; thrS[c] = newSkin(); as[b] = 1 + 0.5 * rnd() * rnd(); }
      }
    }
    // residual film dries
    { const e = evapK * 0.035 * RC * RC * dt; for (let c = 0; c < resid.length; c++) if (resid[c] > 0) { const q = Math.min(resid[c], e + resid[c] * dt * 0.05); resid[c] -= q; led.evaporated += q; } }

    // 2. individual drops ----------------------------------------------------------------------
    const n0 = n;
    for (let i = 0; i < n0; i++) {
      if (!alive[i]) continue;
      age[i] += dt; if (grace[i] > 0) grace[i] -= dt;
      const e = Math.min(V[i], evapK * r[i] * dt); V[i] -= e; led.evaporated += e;
      if (V[i] < 1.5e-4) { led.evaporated += V[i]; V[i] = 0; alive[i] = 0; continue; }
      if (freeze > 0) { const q = Math.min(V[i] * 0.5, dt * freeze * (0.32 * V[i] + 0.12)); V[i] -= q; led.absorbed += q; } // below zero the frost takes the drops up
      wph[i] += dt * Math.min(95, 2.6 * Math.sqrt(P.gamma / V[i])); wob[i] *= Math.exp(-dt / 0.11);
      drainLobes(i, dt); relaxFoot(i, dt);
      const s = st[i];
      if (s === RUN) { run(i, dt, G, gAng, iceAt, cell, N, wetIce); continue; }
      if (s >= RIM) { rim(i, dt, G, gdx, gdy); continue; }
      // --- pinned ---
      if (kx[i] || ky[i]) {
        const f = 1 - Math.exp(-dt / (0.030 + 0.02 * r[i])), dx = kx[i] * f, dy = ky[i] * f; kx[i] -= dx; ky[i] -= dy; if (Math.hypot(kx[i], ky[i]) < 0.004) kx[i] = ky[i] = 0;
        const e0 = as[i] - 1, ex = e0 * Math.cos(2 * ps[i]) + dx, ey = e0 * Math.sin(2 * ps[i]) + dy, el = Math.hypot(ex, ey);
        if (el > 1e-4) ps[i] = 0.5 * Math.atan2(ey, ex); as[i] = Math.min(2.2, 1 + el); asR[i] = Math.max(asR[i] * 0.98, Math.min(1.46, 1.04 + 0.45 * el));
      }
      as[i] += (Math.min(as[i], asR[i]) - as[i]) * (1 - Math.exp(-dt / (0.045 + 0.10 * r[i])));
      if (as[i] > 1.15) { // the long sides may not stand steeper than the advancing angle: they spread
        const q = 0.84 * r[i] / capHeight(V[i], r[i]), lim = Math.max(1.02, q * q * 1.12); if (as[i] > lim) as[i] += (lim - as[i]) * (1 - Math.exp(-dt / 0.022)); if (as[i] > lim * 1.35) as[i] = lim * 1.35;
      }
      tl[i] += (0 - tl[i]) * (1 - Math.exp(-dt / 0.16));
      if (tVol[i] > 0) { V[i] += tVol[i]; tVol[i] = 0; tLen[i] = 0; }
      { const sd = sdf(x[i], y[i]) + 0.6 * r[i]; if (sd > 0) { sdNormal(x[i], y[i]); if (nrm[0] * gdx + nrm[1] * gdy < 0.2) { const q = Math.min(sd, 14 * dt); x[i] -= nrm[0] * q; y[i] -= nrm[1] * q; } } } // the edge recedes with the snow
      const R = r[i], up = iceAt(x[i] - gdx * R * 0.9, y[i] - gdy * R * 0.9) > 0.05, dn = iceAt(x[i] + gdx * R * 0.9, y[i] + gdy * R * 0.9) > 0.05;
      iceT[i] = up ? 1 : iceT[i] * Math.exp(-dt / 0.1);
      if (dn && !up || (up && dn)) { // snow below the drop drinks it
        const q = Math.min(V[i], dt * (0.6 + 3.0 * V[i]) * (up ? 0.3 : 1)), c = Math.min(N - 1, ((y[i] + R) / cell) | 0) * N + Math.min(N - 1, Math.max(0, (x[i] / cell) | 0));
        V[i] -= q; led.absorbed += q; absorbed.grid[c] += q; continue;
      }
      const w = 2 * Math.cbrt(V[i] / gM), wet = wetAt(x[i] + gdx * R, y[i] + gdy * R), load = G * V[i] / (Cs * w * fs[i] * (wetIce(x[i], y[i]) > 0.3 ? 0.55 : 1) * (1 - 0.22 * wet) * (up ? 1.12 : 1));
      sk[i] += (Math.min(1, load) * 0.75 - sk[i]) * (1 - Math.exp(-dt / 0.06));
      if (R > 0.4 && sdf(x[i] + gdx * R * 0.9, y[i] + gdy * R * 0.9) > -0.1) { sdNormal(x[i], y[i]); if (nrm[0] * gdx + nrm[1] * gdy > 0.2) { toRim(i); continue; } }
      if (load > 1) startRun(i, G, up);
    }

    // 3. coalescence of resting drops (larger one looks for smaller neighbours) ------------------
    rebuild();
    for (let i = 0; i < n; i++) {
      if (!alive[i] || st[i] !== PIN) continue;
      const Q = r[i] * Math.sqrt(as[i]) * 2 + 0.05, x0 = hc(x[i] - Q), x1 = hc(x[i] + Q), y0 = hc(y[i] - Q), y1 = hc(y[i] + Q);
      for (let b = y0; b <= y1; b++) for (let a = x0; a <= x1; a++) for (let k = head[b * HN + a]; k >= 0; k = nxt[k]) {
        if (k === i || !alive[k] || !alive[i] || st[k] !== PIN) continue;
        if (r[k] > r[i] || (r[k] === r[i] && k > i)) continue;
        if ((grace[i] > 0 || grace[k] > 0) && (own[k] === own[i] || own[k] === uid[i] || own[i] === uid[k])) continue;
        const dx = x[k] - x[i], dy = y[k] - y[i], d = Math.hypot(dx, dy); if (d > Q) continue;
        if (d < reach(i, dx, dy, d) + reach(k, dx, dy, d) + 0.04 + 0.06 * r[k]) absorb(i, k);
      }
    }
    rimPairs(dt);
    // 4. free fall -------------------------------------------------------------------------------
    for (let k = falls.length - 1; k >= 0; k--) {
      const f = falls[k]; f.t += dt; const drag = 0.00045 * 0.6 * f.vy * f.vy / Math.cbrt(f.volume); // ~v^2 drag, tiny at these speeds
      f.vx += gx * dt; f.vy += (gy - drag) * dt; f.x += f.vx * dt; f.y += f.vy * dt;
      const om = 5.8 * Math.sqrt(P.gamma / f.volume); f.stretch = 1 + f.a0 * Math.exp(-f.t / 0.12) * Math.cos(Math.min(om, 120) * f.t);
      if (f.y > killY || f.x < -D || f.x > 2 * D || f.y < -D) falls.splice(k, 1);
    }
    // 5. compact -----------------------------------------------------------------------------------
    for (let i = 0; i < n;) {
      if (alive[i]) { i++; continue; }
      const m = --n; if (i === m) break;
      for (const a of scal) a[i] = a[m];
      for (let l = 0; l < NL; l++) { const a = i * NL + l, b = m * NL + l; lx[a] = lx[b]; ly[a] = ly[b]; lv[a] = lv[b]; lr[a] = lr[b]; }
      if (hn[i]) { hx.copyWithin(i * HK, m * HK, m * HK + HK); hyy.copyWithin(i * HK, m * HK, m * HK + HK); }
    }
  }

  // ---- a sliding drop --------------------------------------------------------------------------
  function run(i, dt, G, gAng, iceAt, cell, N, wetIce) {
    const sub = Math.min(12, Math.max(1, Math.ceil(U[i] * dt / Math.min(0.7, 0.5 * r[i] + 0.1)))), h = dt / sub;
    let sx = x[i], sy = y[i];
    for (let s = 0; s < sub; s++) {
      const w = 2 * Math.cbrt(V[i] / gM), R = r[i], sn = Math.sin(hd[i]), cs = Math.cos(hd[i]);
      const p = pinAt(x[i] + sn * R * 0.7, y[i] + cs * R * 0.7) * (wetIce(x[i], y[i]) > 0.3 ? 0.55 : 1), wet = wetAt(x[i] + sn * R, y[i] + cs * R);
      const Fk = P.kin * Cs * w * p * (1 - 0.35 * wet), drive = G * V[i] * Math.cos(hd[i] - gAng);
      U[i] = Math.max(0, (U[i] + h * (drive - Fk) / V[i]) / (1 + h * P.beta * w * P.nu / V[i]));
      if (U[i] < 1.5 && G * V[i] < Cs * w * p * (1 - 0.22 * wet)) { stopRun(i, p); break; }
      const ds = U[i] * h;
      // steering: the front advances where the surface resists least; slow drops wander, fast ones run straight
      const lxp = cs * R, lyp = -sn * R, ax = x[i] + sn * R * 1.1, ay = y[i] + cs * R * 1.1;
      const bias = (pinAt(ax + lxp, ay + lyp) - pinAt(ax - lxp, ay - lyp)) - 0.5 * (wetAt(ax + lxp, ay + lyp) - wetAt(ax - lxp, ay - lyp));
      const tgt = gAng + Math.max(-0.85, Math.min(0.85, -4.2 * bias / (1 + U[i] / 110)));
      hd[i] += (tgt - hd[i]) * (1 - Math.exp(-ds / (0.55 * R + 0.5)));
      const nx = x[i] + Math.sin(hd[i]) * ds, ny = y[i] + Math.cos(hd[i]) * ds;
      // film loss
      const Ca = P.nu * U[i] / P.gamma, A = P.kTrail * w * 0.94 * Math.sqrt(P.gamma / G) * Math.pow(Ca, 2 / 3);
      let q = A * ds; if (q > V[i] * 0.3) q = V[i] * 0.3; V[i] -= q; tVol[i] += q; tLen[i] += ds; x[i] = nx; y[i] = ny;
      { const k = hh[i]; if (Math.hypot(nx - hx[i * HK + k], ny - hyy[i * HK + k]) > HS || hn[i] === 0) { const k1 = (k + 1) % HK; hh[i] = k1; hx[i * HK + k1] = nx; hyy[i * HK + k1] = ny; if (hn[i] < HK) hn[i]++; } }
      if (tLen[i] > Math.min(lamb[i], HK * HS * 0.55)) emitBead(i);
      // rim, sides, snow
      const fx = x[i] + Math.sin(hd[i]) * R, fy = y[i] + Math.cos(hd[i]) * R, sd = sdf(fx, fy);
      if (sd > -0.05) { sdNormal(fx, fy); if (nrm[0] * Math.sin(gAng) + nrm[1] * Math.cos(gAng) > 0.2) { emitBead(i); toRim(i); break; } else { x[i] -= nrm[0] * (sd + 0.05); y[i] -= nrm[1] * (sd + 0.05); hd[i] *= 0.5; } }
      { const d = sdf(x[i], y[i]); if (d > -0.9 * R) { sdNormal(x[i], y[i]); if (nrm[0] * Math.sin(gAng) + nrm[1] * Math.cos(gAng) < 0.35) { const c = Math.min(d + 0.9 * R, 0.25 * ds + 0.02); x[i] -= nrm[0] * c; y[i] -= nrm[1] * c; } } } // the side edges pin the line: run along them, on the face
      if (iceAt(fx, fy) > 0.05) { stopRun(i, 1); break; }
      // swallow what lies in the way
      const Q = R * 1.3 + rMax + 0.1, x0 = hc(x[i] - Q), x1 = hc(x[i] + Q), y0 = hc(y[i] - Q), y1 = hc(y[i] + Q);
      for (let b = y0; b <= y1; b++) for (let a = x0; a <= x1; a++) for (let k = head[b * HN + a]; k >= 0; k = nxt[k]) {
        if (k === i || !alive[k] || (grace[k] > 0 && own[k] === uid[i])) continue;
        const dx = x[k] - x[i], dy = y[k] - y[i], d = Math.hypot(dx, dy); if (d > Q) continue;
        if (d < R * 0.97 + reach(k, dx, dy, d)) { if (st[k] >= RIM) { emitBead(i); V[k] += tVol[i]; tVol[i] = 0; V[k] += V[i]; hv[k] += 0.25 * U[i] * V[i] / V[k]; wob[k] = Math.min(0.3, wob[k] + 0.3 * V[i] / V[k]); alive[i] = 0; V[i] = 0; return; } absorb(i, k); }
      }
    }
    if (!alive[i]) return;
    const T = Math.min(1.25, U[i] / 105); tl[i] += (T - tl[i]) * (1 - Math.exp(-dt / (T > tl[i] ? 0.05 : 0.14)));
    sk[i] += (0.85 - sk[i]) * (1 - Math.exp(-dt / 0.05)); as[i] += (1 - as[i]) * (1 - Math.exp(-dt / 0.05)); ps[i] = PI / 2 - hd[i];
    if (Math.hypot(x[i] - sx, y[i] - sy) > 0.02) seg(sx, sy, x[i], y[i], 1.7 * r[i], 0.94 * 2.76 * Math.pow(P.nu * U[i] / P.gamma, 2 / 3));
  }
  function stopRun(i, p) { stats.stops++; st[i] = PIN; U[i] = 0; fs[i] = p; as[i] = 1.12; asR[i] = 1.10 + 0.2 * rnd(); ps[i] = PI / 2 - hd[i]; if (tVol[i] > 0.02 && tLen[i] > 1.5) emitBead(i); else { V[i] += tVol[i]; tVol[i] = 0; tLen[i] = 0; } }

  // ---- lower rim -------------------------------------------------------------------------------
  const VT = () => tateVolume(P.rEdge);
  const tate = VT(), Vcrit = tate.released / 0.63; // water hanging when the neck goes unstable
  function toRim(i) {
    stats.toRim++;
    for (let k = 0; k < 6; k++) { const d = sdf(x[i], y[i]); sdNormal(x[i], y[i]); x[i] -= nrm[0] * d; y[i] -= nrm[1] * d; } // snap to the edge; offset keeps the picture continuous
    st[i] = RIM; hv[i] = Math.min(60, 0.35 * U[i]); U[i] = 0; hy[i] = -r[i] * 0.95; tVol[i] && (V[i] += tVol[i]); tVol[i] = 0; tLen[i] = 0; as[i] = 1; tl[i] *= 0.4; wob[i] = 0.12;
  }
  const hangEq = (v, R) => { const t = Math.min(1, v / Vcrit); return R * (-0.80 + 1.45 * Math.pow(t, 0.75)); };
  const rimR = v => Math.min(Math.cbrt(v / gM), Math.cbrt(v * 0.75 / (PI * 0.86))); // cap on the face -> nearly free drop
  function rim(i, dt, G, gdx, gdy) {
    sdNormal(x[i], y[i]); const tx = -nrm[1], ty = nrm[0], gt = gdx * tx + gdy * ty, R = rimR(V[i]); r[i] = R;
    // slide along the edge (the edge stays wet: weak hysteresis)
    const w = 2 * R, Fs = 0.30 * Cs * w * fs[i], dr = G * gt * V[i];
    if (st[i] === RIM && (Math.abs(dr) > Fs || Math.abs(U[i]) > 1)) {
      const f = Math.sign(U[i] || dr) * Fs * 0.75; U[i] = (U[i] + dt * (dr - f) / V[i]) / (1 + dt * P.beta * w * P.nu / V[i]); if (Math.abs(U[i]) < 1 && Math.abs(dr) < Fs) U[i] = 0;
      x[i] += tx * U[i] * dt; y[i] += ty * U[i] * dt; const d = sdf(x[i], y[i]); sdNormal(x[i], y[i]); x[i] -= nrm[0] * d; y[i] -= nrm[1] * d;
    } else { U[i] = 0; const d = Math.max(-6 * dt, Math.min(6 * dt, sdf(x[i], y[i]))); x[i] -= nrm[0] * d; y[i] -= nrm[1] * d; } // follow the edge as the snow on it recedes
    const down = nrm[0] * gdx + nrm[1] * gdy;
    if (st[i] === RIM) {
      const eq = hangEq(V[i], R), om = Math.min(70, 1.5 * Math.sqrt(P.gamma / Math.max(V[i], 1))); // damped slosh around the static sag
      const sub = 3, h = dt / sub; for (let s = 0; s < sub; s++) { hv[i] += h * (om * om * (eq - hy[i]) - 0.42 * om * hv[i]); hy[i] += h * hv[i]; }
      if (V[i] > Vcrit * vdet[i] && down > 0.35) { st[i] = NECK; tl[i] = 0; grace[i] = hy[i]; hv[i] = Math.max(hv[i], 4); }
    } else { // necking: the bulb falls away while the neck thins
      tl[i] += dt; const g0 = grace[i], ext = hy[i] - g0, a = G * down * Math.min(1, 0.10 + 0.9 * ext / (1.7 * R)); hv[i] += a * dt; hy[i] += hv[i] * dt;
      if (ext > 2.1 * R) {
        const Vf = tate.released * vdet[i] * (0.96 + 0.08 * rnd()), v = Math.min(V[i] * 0.8, Vf), sat = v * (0.004 + 0.012 * rnd()), cx = x[i] + gdx * hy[i], cy = y[i] + gdy * hy[i];
        falls.push({ x: cx, y: cy, vx: gdx * hv[i], vy: gdy * hv[i], volume: v - sat, stretch: 1.25, a0: 0.28, t: 0 });
        falls.push({ x: cx - gdx * R * 1.55, y: cy - gdy * R * 1.55, vx: gdx * hv[i] * 0.72, vy: gdy * hv[i] * 0.72, volume: sat, stretch: 1.3, a0: 0.3, t: 0 });
        led.fallen += v; V[i] -= v; stats.drips.push({ t: time, volume: v }); st[i] = RIM; vdet[i] = 1 + 0.10 * gauss(); grace[i] = 0; tl[i] = 0;
        const R1 = rimR(V[i]); r[i] = R1; hy[i] = hangEq(V[i], R1) + 0.9 * R1; hv[i] = -90; // recoil
      }
    }
    sk[i] = 0.3;
  }
  function rimPairs(dt) {
    for (let i = 0; i < n; i++) if (alive[i] && st[i] >= RIM) for (let k = i + 1; k < n; k++) if (alive[k] && st[k] >= RIM) {
      const d = Math.hypot(x[i] - x[k], y[i] - y[k]); const gap = d - r[i] - r[k]; if (gap > 7) continue;
      if (gap > 0.7) { // connected by the wet edge: the shorter drop drains into the one that hangs lower
        const a = V[i] > V[k] ? i : k, b = a === i ? k : i; if (st[b] === NECK) continue;
        const q = Math.min(V[b] * 0.5, dt * 9 * (1 - gap / 7) * (V[a] - V[b]) / V[a]); V[b] -= q; V[a] += q; continue;
      }
      const a = st[i] === NECK || (st[k] !== NECK && V[i] >= V[k]) ? i : k, b = a === i ? k : i; if (st[b] === NECK) continue;
      const v = V[a] + V[b]; const f = V[b] / v; // slide together instead of jumping
      let s = a * NL; if (lv[s] > 0) s++; if (lv[s] > 0) continue;
      const px = x[b] - x[a], py = y[b] - y[a]; hy[a] = (hy[a] * V[a] + hy[b] * V[b]) / v; V[a] = v; lv[s] = V[b]; lx[s] = px; ly[s] = py; lr[s] = r[b]; wob[a] = Math.min(0.3, wob[a] + f); hv[a] += 40 * f; alive[b] = 0; V[b] = 0;
    }
  }

  // ---- render output -----------------------------------------------------------------------------
  // stride 12: 0 x, 1 y, 2 rx (half length along angle), 3 ry (half width), 4 angle (rad; +axis = head side), 5 height,
  //            6 taper p (0 ellipse .. 1.2 long-tailed teardrop), 7 outline irregularity 0..1, 8 seed, 9 bend (mm, sideways bow), 10 kind (0 on enamel, 1 hanging off the rim), 11 free
  const PS = 12; let prim = new Float32Array(PS * MAX * 3), np = 0;
  function put(px, py, rx, ry, ang, h, p, ir, sd, bend = 0, kind = 0) { const o = np * PS; if (o + PS > prim.length) return; prim[o] = px; prim[o + 1] = py; prim[o + 2] = rx; prim[o + 3] = ry; prim[o + 4] = ang; prim[o + 5] = h; prim[o + 6] = p; prim[o + 7] = ir; prim[o + 8] = sd; prim[o + 9] = bend; prim[o + 10] = kind; np++; }
  const hFor = (v, rx, ry, p) => { const re = Math.sqrt(rx * ry); return capHeight(v / shapeVolume(p), re); };
  function primitives() {
    np = 0;
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue; const m = Math.max(1e-6, mainVol(i)), R = r[i], w = 1 + wob[i] * Math.cos(wph[i]);
      const irr = Math.min(1, 0.30 + R * 0.45);
      if (st[i] === RUN || (st[i] === PIN && tl[i] > 0.05 && hn[i] > 2)) {
        const T = tl[i], Rh = R * (1 - 0.24 * Math.min(1, T)) * (1 + 0.16 * Math.max(-1, Math.min(1, pinAt(x[i], y[i]) - 1)) * T), L = tailLen(i), fx = x[i] + Math.sin(hd[i]) * Rh, fy = y[i] + Math.cos(hd[i]) * Rh;
        behind(i, L); const bx = pt[0], by = pt[1]; behind(i, Math.max(0, (L - Rh) / 2)); // front, tail tip, path midpoint
        const dx = fx - bx, dy = fy - by, len = Math.hypot(dx, dy) || 1, cx = (fx + bx) / 2, cy = (fy + by) / 2, bend = (-(pt[0] - cx) * dy + (pt[1] - cy) * dx) / len;
        const p = Math.min(1.0, 0.14 + 0.60 * T), rx = len / 2; put(cx, cy, rx, Rh, Math.atan2(dy, dx), hFor(m, rx, Rh, p) * w, p, irr * 0.75, seed[i], bend);
        if (st[i] === RUN && tVol[i] > 0 && tLen[i] > 0.3) { // filament that has not broken up yet
          const A = tVol[i] / (tLen[i] + 1.5), b = Math.min(0.24 * Rh, Math.sqrt(A / 0.62)), k = Math.max(1, Math.round(tLen[i] / 2.6)), dl = tLen[i] / k;
          for (let q = 0; q < k; q++) { behind(i, L - 0.25 * Rh + dl * (q + 0.5)); put(pt[0], pt[1], dl * 0.62 + b, b * (1 - 0.10 * q), Math.atan2(-pt[3], -pt[2]), b * 0.46, 0, 0.25, seed[i] + q); }
        }
      } else if (st[i] >= RIM) {
        sdNormal(x[i], y[i]); const an = Math.atan2(nrm[1], nrm[0]), o = hy[i], t = Math.min(1, V[i] / Vcrit), nx = nrm[0], ny = nrm[1];
        const ext = st[i] === NECK ? Math.min(1, Math.max(0, hy[i] - grace[i]) / (2.1 * R)) : 0;
        // one continuous family from a resting rim drop to pinch-off: foot on the face, waist, belly. Only ext (neck stretch) changes in the last 60 ms.
        const nk = R * (0.93 - 0.10 * t) * Math.pow(1 - ext, 0.667) * (1 - 0.35 * Math.min(1, ext * 2)), a0 = -0.45 * R, belly = R * (0.97 + 0.02 * t - 0.08 * ext), w = 1 + 0.4 * wob[i] * Math.cos(wph[i]), sw = Math.sqrt(w);
        let S = Math.min(1, Math.max(0, (t - 0.08) / 0.42)); S = S * S * (3 - 2 * S); // small rim drops are a single cap, the foot separates as the belly sinks
        if (S > 0.02) { const cF = o * (1 - S) - 0.20 * R * S; put(x[i] + nx * cF, y[i] + ny * cF, R * (0.70 - 0.08 * t), R * (0.90 + 0.17 * S - 0.10 * ext), an, R * (0.40 + 0.12 * t) * S, 0.10, 0.5, seed[i] + 3, 0, 1); }
        { const e1 = o + belly * (0.96 + 0.08 * t), top = a0 * S + (o - 0.95 * belly) * (1 - S), rx = (e1 - top) / 2; put(x[i] + nx * (top + e1) / 2, y[i] + ny * (top + e1) / 2, rx * w, belly * 0.98 / sw, an, R * (0.52 + 0.40 * t), 0.04 + 0.10 * S * t + 1.05 * ext, 0.2 * (1 - t), seed[i], 0, 1); } // body: hangs from the foot, draws out into a cone
        if (nk > 0.05 && S > 0.05 && o > -0.3 * R) { const e1 = o + 0.35 * R; put(x[i] + nx * (a0 + e1) / 2, y[i] + ny * (a0 + e1) / 2, (e1 - a0) / 2 + 0.15 * nk, nk, an, nk * (0.55 + 0.30 * t) * S, 0.06 * (1 - ext), 0, seed[i], 0, 1); }
if (S > 0.02) put(x[i] + nx * o, y[i] + ny * o, belly * (0.78 + 0.18 * ext) * w, belly * (0.78 + 0.18 * ext) / sw, an, R * (0.40 + 0.46 * ext) * S, 0.06, 0, seed[i], 0, 1); // round bulb, emerges from the cone while necking
      } else {
        // pinned: ellipse left by its history, bulging at the lower side
        let a = ps[i] % PI; if (a < 0) a += PI; const q = Math.sqrt(as[i]), c = Math.sin(a), round = as[i] < 1.10, p = 0.42 * sk[i] * (round ? 1 : c), rx = round ? R * (1 + 0.10 * sk[i]) : R * q, ry = round ? R / (1 + 0.05 * sk[i]) : R / q;
        put(x[i], y[i], rx, ry, round ? PI / 2 : a, hFor(m, rx, ry, p) * w, p, irr, seed[i]);
      }
      for (let l = 0; l < NL; l++) { const s = i * NL + l; if (lv[s] > 0) { const rl = Math.cbrt(lv[s] / gM); let ox = 0, oy = 0, k = 0; if (st[i] >= RIM) { sdNormal(x[i], y[i]); const o = Math.max(-0.6 * rl, hangEq(lv[s], rl)); ox = nrm[0] * o; oy = nrm[1] * o; k = 1; } put(x[i] + lx[s] + ox, y[i] + ly[s] + oy, rl, rl, PI / 2, capHeight(lv[s], rl), 0.1, 0.4, seed[i] + 7, 0, k); } }
    }
    return { data: prim, count: np, stride: PS };
  }
  const volumeOnSurface = () => { let v = 0; for (let i = 0; i < n; i++) if (alive[i]) v += V[i] + tVol[i]; return v; };
  const volumeFilm = () => { let v = 0; if (film) for (let i = 0; i < film.length; i++) v += film[i] + skin[i]; for (let i = 0; i < resid.length; i++) v += resid[i]; return v; };
  return {
    step, primitives, trails: () => ({ data: segs, count: nseg, stride: 6 }), falling: () => falls, wetness: { grid: resid, n: RN, ref: wetRef }, absorbedGrid: () => absorbed.grid,
    addDrop: (px, py, vol) => { led.sourced += vol; return add(px, py, vol); }, get count() { return n; }, moving() { for (let i = 0; i < n; i++) if (alive[i] && (st[i] === RUN || st[i] === NECK)) return true; return falls.length > 0; }, get time() { return time; }, ledger: led, stats, volumeOnSurface, volumeFilm, tate, Vcrit,
    pinAt, criticalVolume: (p = 1, g = 9810) => Math.pow(2 * Cs * p / (g * Math.cbrt(gM)), 1.5), phys: P,
    debug: { x, y, V, r, U, st, as, hd, setPin(v) { pinT.fill(v); } },
  };
}
return createDrops;
})();

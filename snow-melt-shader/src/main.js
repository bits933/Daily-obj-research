// Orchestration: static relief, melt model on the GPU, drop solver on the CPU, final picture.
// Everything is in badge millimetres, y down; see logo.js for the pose.
const startPiece = (canvas, options = {}) => {
const params = new URLSearchParams(location.search);
const TEST = params.has('test');               // exact reference framing, no clock: used by the fitting and checking scripts
const G = createGL(canvas), { gl } = G;
const small = Math.min(screen.width, screen.height) < 700;
const Q = { surf: +(params.get('surf') || (small ? 1024 : 2048)), light: +(params.get('light') || (small ? 512 : 1024)), sim: 512, water: small ? 1024 : 2048, sub: 4 };

/* ---------- logo outlines ---------- */
const loop = (a) => { const out = []; for (let i = 0; i < a.length; i += 2) { const j = (i + 2) % a.length; out.push(a[i], a[i + 1], a[j], a[j + 1]); } return out; };
const mark = (pts) => pts.map((v, i) => v * 2.05 + (i % 2 ? LOGO.mark.y : LOGO.mark.x)); // a plain bold R, about 4 mm tall
const markGlyph = mark([-.62, -1, .1, -1, .42, -.93, .62, -.74, .68, -.45, .62, -.16, .42, .04, .26, .1, .74, 1, .28, 1, -.12, .2, -.2, .2, -.2, 1, -.62, 1]);
const markBowl = mark([-.2, -.64, .06, -.64, .2, -.58, .26, -.42, .2, -.24, .06, -.16, -.2, -.16]);
const starRidge = (() => { // centreline of the star's tube: halfway between the outlines, pulled back at the tips so its round end meets them
  const o = LOGO.starOuter, q = LOGO.starInner, out = [], idx = [...Array(10).keys()];
  const cx = idx.reduce((s, i) => s + o[i * 2] / 10, 0), cy = idx.reduce((s, i) => s + o[i * 2 + 1] / 10, 0);
  const rad = (i) => Math.hypot(o[i * 2] - cx, o[i * 2 + 1] - cy), mean = idx.reduce((s, i) => s + rad(i) / 10, 0);
  for (const i of idx) {
    const dx = q[i * 2] - o[i * 2], dy = q[i * 2 + 1] - o[i * 2 + 1], k = rad(i) > mean ? 2.7 / Math.hypot(dx, dy) : .55;
    out.push(o[i * 2] + dx * k, o[i * 2 + 1] + dy * k);
  }
  return out;
})();
const loops = [LOGO.letter, LOGO.bowl, LOGO.starOuter, LOGO.starInner, markGlyph, markBowl, starRidge, LOGO.signOuter, LOGO.signInner].map(loop);
const seg = new Float32Array(256 * 4 * 4); { let k = 0; for (const l of loops) { seg.set(l, k); k += l.length; } }
const segTex = G.texture(256, 4, 'rgba32f', { filter: gl.NEAREST, data: seg });

/* ---------- where the crust is thick: zones read off the reference (x, y in its pixels; half length, half width in mm; angle; sign) ---------- */
const inv = (sx, sy, z = 6) => { // reference pixel -> badge mm at height z
  const f = POSE.pxPerMm * POSE.dist, c = Math.cos(POSE.roll), s = Math.sin(POSE.roll);
  const qx = (sx - POSE.cx) / f, qy = (sy - POSE.cy) / f, a = qx * c + qy * s, b = -qx * s + qy * c;
  const ca = Math.cos(POSE.tilt), sa = Math.sin(POSE.tilt);
  const y = (b * (POSE.dist - z * ca) + z * sa) / (ca + b * sa);
  return [a * (POSE.dist - y * sa - z * ca), y];
};
const DRIFTS = [
  [300, 250, 11, 6, -.5, 1], [255, 330, 7, 6, .3, 1], [330, 770, 14, 4.2, .5, 1], [430, 850, 11, 4.5, .55, 1], [250, 700, 7, 5, .2, 1],
  [950, 270, 12, 5, .55, 1], [930, 330, 9, 4.5, .3, 1], [960, 420, 8, 6, 0, 1], [250, 560, 7, 9, 0, 1], [330, 420, 9, 5, -.2, 1],
  [1000, 770, 7, 6, .4, 1], [690, 930, 9, 3.6, -.15, 1], [330, 935, 11, 4, .5, 1], [520, 960, 9, 3, 0, 1],
  [560, 180, 14, 4, 0, -1], [600, 760, 12, 9, 0, -1], [1010, 560, 5, 6, 0, -1], [930, 520, 9, 6, 0, -1], [470, 150, 7, 3.5, .2, 1], [200, 200, 7, 5, -.8, 1],
];
const drift = new Float32Array(24 * 4), driftA = new Float32Array(24 * 2);
DRIFTS.forEach(([x, y, l, w, a, h], i) => { const p = inv(x, y); drift.set([p[0], p[1], l, w], i * 4); driftA.set([a - POSE.roll, h], i * 2); });

/* ---------- programs and targets ---------- */
const prog = {
  sdf: G.program('sdf', FS_SDF), bake: G.program('bake', FS_BAKE), dry: G.program('dry', FS_DRY), compose: G.program('compose', FS_COMPOSE), light: G.program('light', FS_LIGHT),
  stat: G.program('stat', FS_STAT), init: G.program('init', FS_MELT_INIT), melt: G.program('melt', FS_MELT), out: G.program('out', FS_MELT_OUT), gather: G.program('gather', FS_GATHER),
  splat: G.program('splat', FS_SPLAT, VS_SPLAT), water: G.program('water', FS_WATER), view: G.program('view', FS_VIEW), fall: G.program('fall', FS_FALL, VS_FALL), edge: G.program('edge', FS_EDGE),
};
const T = {
  sdf: G.target(1024, 1024, ['rgba16f', 'rgba16f'], { mips: true }),
  bake: G.target(Q.surf, Q.surf, ['rgba16f', 'rgba16f'], { mips: true }),
  dry: G.target(Q.surf, Q.surf, ['rgba16f'], { mips: true }),
  surf: G.target(Q.surf, Q.surf, ['rgba16f', 'rgba8'], { mips: true }),
  light: G.target(Q.light, Q.light, ['rgba16f'], { mips: true }),
  stat: G.target(Q.sim, Q.sim, ['rgba32f'], { filter: gl.NEAREST }),
  melt: G.pingpong(Q.sim, Q.sim, ['rgba32f', 'rgba32f', 'rgba32f'], { filter: gl.NEAREST }),
  out: G.target(Q.sim, Q.sim, ['rgba16f']),
  gather: G.target(128, 128, ['rgba32f'], { filter: gl.NEAREST }),
  splat: G.target(Q.water, Q.water, ['rgba16f'], { filter: gl.NEAREST }),
  water: G.target(Q.water, Q.water, ['rgba16f'], { mips: true }),
  pic: null,
};
const soakTex = G.texture(128, 128, 'r32f', { filter: gl.NEAREST });

/* ---------- fitted to the reference photograph (see README): drift height (mm), packing tone (log), outline offset (mm) ---------- */
const SC = 256, ST = 512, SE = 720;
const sculpt = G.texture(SC, SC, 'r16f'), tone = G.texture(ST, ST, 'r16f'), edge = G.texture(SE, 1, 'r16f', { wrap: gl.REPEAT });
if (typeof SCULPT !== 'undefined') {
  const d = new DataView(Uint8Array.from(atob(SCULPT), (c) => c.charCodeAt(0)).buffer);
  const a = SC * SC * 2, b = a + ST * ST;
  sculpt.upload(Float32Array.from({ length: SC * SC }, (_, i) => d.getInt16(i * 2, true) / 8000));
  tone.upload(Float32Array.from({ length: ST * ST }, (_, i) => d.getInt8(a + i) / 80));
  edge.upload(Float32Array.from({ length: SE }, (_, i) => d.getInt8(b + i) / 40));
}

/* ---------- look ---------- */
const uMark = [LOGO.mark.x, LOGO.mark.y, LOGO.mark.r];
const LOOK = { az: 8 * Math.PI / 180, key: 1.5, fill: .17, exposure: .60, el: [.15, .85], focus: 3, sss: [.45, .2, .2, .15], micro: [.25, .13, .3, .03], leak: [.6, .45], seed: 3, ...JSON.parse(params.get('look') || '{}') };
const keyDir = [Math.sin(LOOK.az), -Math.cos(LOOK.az)];
const view = { yaw: 0, pitch: 0, adapt: 1, glow: [.55, .57, .60], gun: [0, 0, 9, 0] };
const U = (o) => ({
  uSdf: T.sdf.tex[0], uSdf2: T.sdf.tex[1], uBake: T.bake.tex[0], uBake2: T.bake.tex[1], uDry: T.dry.tex[0], uMelt: T.out.tex[0], uH: T.surf.tex[0], uState: T.surf.tex[1], uLight: T.light.tex[0], uWater: T.water.tex[0],
  uSculpt: sculpt, uTone: tone, uEdge: edge, uMark, uKey: [...keyDir, LOOK.focus, LOOK.key], uKeyEl: LOOK.el, uFill: LOOK.fill, uExposure: LOOK.exposure * view.adapt, uSss: LOOK.sss, uMicro: LOOK.micro, uLeak: LOOK.leak, uGlow: view.glow, uGun: view.gun, ...o });

/* ---------- static bake ---------- */
gl.useProgram(prog.sdf.p); gl.uniform1iv(prog.sdf.u.uCount.loc, loops.map((l) => l.length / 4));
G.pass(prog.sdf, T.sdf, { uSeg: segTex }); T.sdf.mip();
G.pass(prog.bake, T.bake, { uSdf: T.sdf.tex[0], uMark, uDrift: drift, uDriftA: driftA, uDrifts: DRIFTS.length, uSeed: LOOK.seed }); T.bake.mip();
G.pass(prog.dry, T.dry, U()); T.dry.mip();
G.pass(prog.stat, T.stat, U());

/* ---------- melt model ---------- */
const SUB = Q.sub, STEP = 1 / 60, CELL = 120 / 128;
const soak = new Float32Array(128 * 128); let soakDirty = false, soakZero = true;
function meltStep(dial, gun) { // one 60th of a second
  const air = dial <= 0 ? dial : 1.5 * dial, rad = dial <= 0 ? 0 : 55 * (dial / 100) ** 1.7 + 1.5 * Math.min(dial / 5, 1);
  if (soakDirty) { soakTex.upload(soak); soak.fill(0); soakDirty = false; soakZero = false; }
  const uGun = gun ? [(gun[0] + 60) / 120 * Q.sim, (gun[1] + 60) / 120 * Q.sim, gun[2], gun[3]] : [0, 0, 1, 0];
  for (let i = 0; i < SUB; i++) {
    const r = T.melt.read.tex;
    G.pass(prog.melt, T.melt.write, { uS0: r[0], uS1: r[1], uS2: r[2], uStat: T.stat.tex[0], uSoak: soakTex, uSoakOn: i === 0 && !soakZero ? 1 : 0, uDt: STEP / SUB, uDx: 120 / Q.sim, uTair: air, uRad: rad, uGun });
    T.melt.swap();
  }
  soakZero = true;
}

/* ---------- water ---------- */
const sdPlate = (x, y) => { const qx = Math.abs(x) - 48.8 + 22.3, qy = Math.abs(y + .9) - 49.7 + 22.3; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 22.3; };
const NA = 128, rim = new Float32Array(NA), rimNow = new Float32Array(NA), ring = new Float32Array(NA), ring0 = new Float32Array(NA); // how far snow still overhangs the plate, by angle
const rimAt = (x, y) => { let a = (Math.atan2(y, x) / (2 * Math.PI) + .5) * NA - .5; if (a < 0) a += NA; const i = Math.floor(a), f = a - i; return rim[i % NA] * (1 - f) + rim[(i + 1) % NA] * f; };
const edgeSd = (x, y) => sdPlate(x - 60, y - 60) - rimAt(x - 60, y - 60);
const plateSd = new Float32Array(128 * 128), angleOf = new Uint8Array(128 * 128), cellKind = new Uint8Array(128 * 128); // kind: 0 away, 1 plate, 2 overhang, 3 registered mark
for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
  const x = (i + .5) * CELL - 60, y = (j + .5) * CELL - 60, c = j * 128 + i, d = plateSd[c] = sdPlate(x, y);
  angleOf[c] = Math.min(NA - 1, Math.floor((Math.atan2(y, x) / (2 * Math.PI) + .5) * NA));
  cellKind[c] = Math.hypot(x - LOGO.mark.x, y - LOGO.mark.y) < LOGO.mark.r + 1 && d > .8 ? 3 : d < 0 ? 1 : d < 6 ? 2 : 0;
}
const env = { n: 128, cell: CELL, ice: new Float32Array(128 * 128), source: new Float32Array(128 * 128), sdf: edgeSd, gravity: [9810 * Math.sin(POSE.roll), 9810 * Math.cos(POSE.roll)], heat: 0 };
const pendingWater = new Float32Array(128 * 128), pendingSkin = new Float32Array(128 * 128);
env.wet = new Float32Array(128 * 128); env.top = new Float32Array(128 * 128);
const iceStart = new Float32Array(128 * 128); let warm = false;
const newDrops = () => createDrops({ domain: 120, seed: 5, maxDrops: small ? 1200 : 2200, killY: 400, phys: { kTrail: .55 } });
let drops = newDrops(), prev = null;
const total = { cover: 1, ice: 0, ice0: 0, rate: 0, runoff: 0, lost: 0 };
function onGather(d) { // coarse state read back from the GPU
  let ice = 0, cover = 0, plate = 0, run = 0; ring.fill(0); if (!prev) ring0.fill(0);
  for (let c = 0; c < 128 * 128; c++) {
    const o = c * 4, k = cellKind[c]; ice += d[o + 1]; run += d[o];
    const dv = prev ? d[o] - prev[o] : 0;
    if (dv > 0) { if (k === 1 || k === 2) pendingWater[c] += dv; else total.lost += dv; }
    const loss = prev ? prev[o + 1] - d[o + 1] : 0; if (k === 1 && loss > 0 && d[o + 3] > .4) pendingSkin[c] += loss * CELL * CELL;
    if (!prev) iceStart[c] = d[o + 1];
    env.wet[c] = k === 1 && d[o + 3] > .4 && warm ? Math.min(1, Math.max(0, (iceStart[c] - d[o + 1]) / Math.max(iceStart[c], .05) * 9)) : 0;
    env.ice[c] = d[o + 3] > .4 && k ? Math.max(.1, d[o + 1] * 3) : 0;
    if (k === 1) { plate++; cover += d[o + 3]; }
    if (k === 1 && plateSd[c] > -3.4) { const a = angleOf[c]; ring[a] += d[o + 1]; if (!prev) ring0[a] += d[o + 1]; }
  }
  for (let a = 0; a < NA; a++) { const f = Math.min(1, ring[a] / Math.max(ring0[a], .01)); rimNow[a] = Math.max(0, Math.min(3.4, 5.2 * f ** 2.4 - .5)); } // same law as in FS_COMPOSE
  for (let a = 0; a < NA; a++) { const s = (rimNow[(a + NA - 1) % NA] + 2 * rimNow[a] + rimNow[(a + 1) % NA]) / 4; rim[a] += (s - rim[a]) * (prev ? .25 : 1); }
  total.rate = prev ? ice * CELL * CELL - total.ice : 0; total.ice = ice * CELL * CELL; if (!prev) total.ice0 = total.ice; total.cover = cover / plate; total.runoff = run;
  prev = d;
}
const gatherData = () => new Float32Array(128 * 128 * 4);
function gatherNow() { G.pass(prog.gather, T.gather, { uS0: T.melt.read.tex[0], uS1: T.melt.read.tex[1], uS2: T.melt.read.tex[2] }); const d = gatherData(); gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.FLOAT, d); onGather(d); }
let fence = null, epoch = 0, fenceEpoch = 0; const pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, 128 * 128 * 16, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
function gatherAsync() { // never waits for the GPU
  if (fence) {
    const s = gl.clientWaitSync(fence, 0, 0); if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return;
    gl.deleteSync(fence); fence = null; const d = gatherData();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    if (fenceEpoch === epoch) onGather(d);
  }
  G.pass(prog.gather, T.gather, { uS0: T.melt.read.tex[0], uS1: T.melt.read.tex[1], uS2: T.melt.read.tex[2] });
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); fenceEpoch = epoch; gl.flush();
}
// The badge is 10 cm wide but fills a screen about twice that size, so drops move as they would at the size they appear: time runs sqrt(2) slower.
// The melt itself is a time lapse; only part of its water is shown as drops, or the plate would be a waterfall.
const DROP_TIME = .7, SHOWN = .28, SKIN = .30; // SKIN: share of the melting that beads on the face of the ice
function dropStep(dial) {
  for (let c = 0; c < pendingWater.length; c++) { const q = pendingWater[c] * .25; env.source[c] = q * SHOWN / (STEP * DROP_TIME); pendingWater[c] -= q; const s = pendingSkin[c] * .25; env.top[c] = s * SKIN / (STEP * DROP_TIME); pendingSkin[c] -= s; } // spread each read-back over a few steps
  env.heat = Math.max(0, dial) / 100; env.freeze = Math.min(1, Math.max(0, -dial) / 12); drops.step(STEP * DROP_TIME, env);
  const a = drops.absorbedGrid(); if (a) for (let c = 0; c < a.length; c++) if (a[c] > 0) { soak[c] += a[c] / (CELL * CELL); soakDirty = true; }
}

/* ---------- drawing the drops ---------- */
const vao = gl.createVertexArray(), quad = gl.createBuffer(), inst = gl.createBuffer(), STRIDE = 12;
gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, inst); for (const l of [1, 2, 3]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, STRIDE * 4, (l - 1) * 16); gl.vertexAttribDivisor(l, 1); }
const vaoFall = gl.createVertexArray(), instFall = gl.createBuffer();
gl.bindVertexArray(vaoFall); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, instFall); for (const l of [1, 2]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, (l - 1) * 16); gl.vertexAttribDivisor(l, 1); }
gl.bindVertexArray(G.vao);
let waterClear = false;
function drawWater() {
  const P = drops.primitives();
  if (!P.count) { if (!waterClear) { for (const t of [T.splat, T.water]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } T.water.mip(); waterClear = true; } return; }
  waterClear = false;
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.splat.fbo); gl.viewport(0, 0, Q.water, Q.water); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(prog.splat.p); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, P.data.subarray(0, P.count * STRIDE), gl.DYNAMIC_DRAW);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, P.count); gl.disable(gl.BLEND); gl.bindVertexArray(G.vao);
  G.pass(prog.water, T.water, { uSplat: T.splat.tex[0] }); T.water.mip();
}

/* ---------- camera ---------- */
const mul = (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0)));
function camRows() { // badge -> camera
  const a = POSE.tilt + view.pitch, b = view.yaw, r = POSE.roll, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cr = Math.cos(r), sr = Math.sin(r);
  return mul([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]], mul([[1, 0, 0], [0, ca, -sa], [0, sa, ca]], [[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]]));
}
const FOCAL = POSE.pxPerMm * POSE.dist;
function fit() { // reference pixels per canvas pixel, and where reference (0,0) lands
  const R = TEST ? [0, 0, POSE.w, POSE.h] : [64, 0, 1112, 1108], dpr = canvas.width / Math.max(1, canvas.clientWidth), pad = TEST ? 0 : (options.pad?.() ?? 0) * dpr, H = canvas.height - pad;
  const s = Math.max(R[2] / canvas.width, R[3] / H); return [s, s, (canvas.width - R[2] / s) / 2 - R[0] / s, (H - R[3] / s) / 2 - R[1] / s];
}
function project(x, y, z) { const M = camRows(), p = M.map((r) => r[0] * x + r[1] * y + r[2] * z), f = fit(), k = FOCAL / (POSE.dist - p[2]) / f[0]; return [p[0] * k + POSE.cx / f[0] + f[2], p[1] * k + POSE.cy / f[0] + f[3], k]; }
function unproject(px, py, z = 5) { // canvas pixel -> badge mm on the plane z
  const M = camRows(), f = fit(), d = [((px - f[2]) * f[0] - POSE.cx) / FOCAL, ((py - f[3]) * f[0] - POSE.cy) / FOCAL, -1];
  const rd = [0, 1, 2].map((j) => M[0][j] * d[0] + M[1][j] * d[1] + M[2][j] * d[2]), ro = [0, 1, 2].map((j) => M[2][j] * POSE.dist), t = (z - ro[2]) / rd[2];
  return [ro[0] + rd[0] * t, ro[1] + rd[1] * t];
}

/* ---------- frame ---------- */
function compose() {
  G.pass(prog.out, T.out, { uStat: T.stat.tex[0], uS0: T.melt.read.tex[0], uS1: T.melt.read.tex[1] });
  G.pass(prog.compose, T.surf, U()); T.surf.mip();
}
function light() {
  G.pass(prog.light, T.light, U({ uTexel: [1 / Q.surf, 1 / Q.surf] })); T.light.mip();
}
const relight = () => { compose(); light(); };
function drawFalls(dst) {
  const F = drops.falling(); if (!F.length) return;
  const b = new Float32Array(F.length * 8); let n = 0;
  for (const f of F) {
    const r = Math.cbrt(f.volume * .75 / Math.PI), [x, y, k] = project(f.x - 60, f.y - 60, -3), v = Math.hypot(f.vx, f.vy) || 1, M = camRows();
    const dx = (M[0][0] * f.vx + M[0][1] * f.vy) / v, dy = (M[1][0] * f.vx + M[1][1] * f.vy) / v, l = Math.hypot(dx, dy) || 1, blur = v * DROP_TIME / 60 * .25; // shutter
    if (y - 40 * k > canvas.height) continue;
    b.set([x, y, r * k / Math.sqrt(f.stretch), (r * Math.min(1.5, Math.max(.85, f.stretch)) + blur * .5) * k, dx / l, dy / l, Math.max(.35, r / (r + blur * .35)), 0], n++ * 8);
  }
  if (!n) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo); gl.viewport(0, 0, dst.w, dst.h); gl.useProgram(prog.fall.p);
  G.setUniforms(prog.fall, { uRes: [canvas.width, canvas.height], uExposure: LOOK.exposure * view.adapt, uGlow: view.glow });
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(vaoFall); gl.bindBuffer(gl.ARRAY_BUFFER, instFall); gl.bufferData(gl.ARRAY_BUFFER, b.subarray(0, n * 8), gl.DYNAMIC_DRAW);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.disable(gl.BLEND); gl.bindVertexArray(G.vao);
}
function draw(debug = 0) {
  if (!T.pic || T.pic.w !== canvas.width || T.pic.h !== canvas.height) { T.pic?.dispose(); T.pic = G.target(canvas.width, canvas.height, ['rgba8']); }
  const M = camRows();
  G.pass(prog.view, debug ? null : T.pic, U({ uRes: [canvas.width, canvas.height], uFrameFit: fit(), uPoseC: [POSE.cx, POSE.cy, FOCAL], uCam: new Float32Array(M.flat()), uTexel: 1 / Q.surf, uTime: 0, uDebug: debug }));
  if (!debug) { drawFalls(T.pic); G.pass(prog.edge, null, { uPic: T.pic.tex[0] }); }
}
function reset() { // fresh snow
  const m = T.melt.write; G.pass(prog.init, m, { uStat: T.stat.tex[0] }); T.melt.swap();
  pendingWater.fill(0); pendingSkin.fill(0); env.wet.fill(0); soak.fill(0); soakDirty = false; soakZero = true; rim.fill(0); drops = newDrops(); prev = null; epoch++; Object.assign(total, { cover: 1, rate: 0, lost: 0 }); view.adapt = 1; view.glow = [.55, .57, .60];
  drawWater(); relight();
}
function settle(dt) { // the camera opens up a little as the white snow goes, as a photographer would
  const c = total.cover, k = 1 - Math.exp(-dt / .8), g = [.55 * c + .80 * (1 - c), .57 * c + .36 * (1 - c), .60 * c + .02 * (1 - c)];
  view.adapt += (1 + .30 * (1 - c) - view.adapt) * k; view.glow = view.glow.map((v, i) => v + (g[i] - v) * k);
}
let simFrame = 0;
function simulate(dial, gun, sync) { warm = dial > 0 || !!gun; meltStep(dial, gun); if (simFrame++ % 3 === 0) (sync ? gatherNow : gatherAsync)(); dropStep(dial); }
// For scripts: run the model for some seconds without showing it.
function advance(seconds, dial, gun) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) { simulate(dial, gun, true); settle(STEP); } drawWater(); relight(); }

reset(); gatherNow();
return { G, T, U, Q, prog, LOOK, view, total, STEP, get drops() { return drops; }, env, relight, compose, light, draw, drawWater, simulate, settle, advance, reset, project, unproject, inv };
};

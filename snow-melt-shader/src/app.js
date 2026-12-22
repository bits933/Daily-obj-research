// The page around the piece: heat dial, heat gun, clock, and keeping the frame rate up.
{
const $ = (id) => document.getElementById(id), canvas = $('view'), heat = $('heat'), read = $('read'), hint = $('hint'), panel = $('panel');
const query = new URLSearchParams(location.search), still = matchMedia('(prefers-reduced-motion: reduce)');
const say = (text) => { $('notice').textContent = text; $('notice').hidden = false; $('hint').hidden = true; heat.disabled = $('fresh').disabled = true; };
let P = null, scale = 1;

const size = () => {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  const k = Math.min(dpr, Math.sqrt(2.6e6 / Math.max(1, w * h))) * scale;                 // at most 2.6 megapixels
  const W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; return true; }
  return false;
};
const boot = () => {
  if (query.has('test')) { panel.hidden = true; panel.style.display = 'none'; canvas.width = innerWidth; canvas.height = innerHeight; } else size();
  try { P = window.PIECE = startPiece(canvas, { pad: () => panel.offsetHeight * .92 }); }
  catch (e) { console.error(e); say(String(e.message || e).includes('WebGL') ? e.message : 'This piece needs WebGL 2 with floating-point textures, and this browser did not provide them.'); return; }
  P.draw(); document.documentElement.dataset.ready = '1';
  if (!query.has('test')) run();
};

let dial = +heat.value;
const showDial = () => {
  dial = +heat.value; const t = `${dial < 0 ? '−' : ''}${Math.abs(dial)}`;
  read.textContent = t; heat.setAttribute('aria-valuetext', `${dial} degrees Celsius`); heat.style.setProperty('--at', (dial + 20) / 120);
};
showDial();

function run() {
  let gun = null, last = 0, owed = 0, awake = 0, phase = 0, dirty = true, iceWas = -1, quiet = 0, slow = 0, count = 0, relightEvery = 3;
  const eye = { x: 0, y: 0, tx: 0, ty: 0 };
  const wake = () => { awake = 4; quiet = 0; };
  heat.addEventListener('input', () => { showDial(); wake(); if (dial > 0) hint.classList.add('gone'); });
  $('fresh').addEventListener('click', () => { P.reset(); heat.value = -12; showDial(); awake = 0; owed = 0; quiet = 0; iceWas = -1; dirty = true; hint.classList.remove('gone'); });

  // Hold on the snow: a heat gun about two centimetres wide.
  const at = (e) => { const r = canvas.getBoundingClientRect(), k = canvas.width / r.width; return P.unproject((e.clientX - r.left) * k, (e.clientY - r.top) * k); };
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; try { canvas.setPointerCapture(e.pointerId); } catch {} gun = [...at(e), 8, 0]; hint.classList.add('gone'); wake(); });
  canvas.addEventListener('pointermove', (e) => {
    if (gun) { const p = at(e); gun[0] = p[0]; gun[1] = p[1]; }
    if (e.pointerType === 'mouse' && !still.matches) { eye.tx = (e.clientX / innerWidth - .5) * 2; eye.ty = (e.clientY / innerHeight - .5) * 2; }
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, () => { if (gun) wake(); gun = null; });
  document.documentElement.addEventListener('pointerleave', () => { eye.tx = eye.ty = 0; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); P = null; say('The graphics device was reset. Reload the page to start again.'); });
  new ResizeObserver(() => { dirty = true; }).observe(canvas);

  const frame = (now) => {
    if (!P) return; requestAnimationFrame(frame);
    const dt = Math.min(.1, (now - last) / 1000 || 0); last = now;
    if (size()) dirty = true;
    // Is anything moving? A frozen, untouched block costs nothing.
    const T = P.total, hot = dial > 0 && (T.ice > 2 || P.drops.count > 0), healing = dial <= 0 && T.ice < T.ice0 * .995, live = awake > 0 || !!gun || P.drops.falling().length > 0 || (hot || healing) && quiet < 8;
    awake = Math.max(0, awake - dt);
    if (gun) gun[3] = Math.min(650, gun[3] + 1300 * dt);
    const g = P.view.gun, aim = gun ? 1 : 0; g[3] += (aim - g[3]) * Math.min(1, dt * 9); if (gun) { g[0] = gun[0]; g[1] = gun[1]; } if (g[3] < .004) g[3] = 0; else dirty = true;
    if (live) {
      owed = Math.min(owed + dt, 2.5 / 60); let n = 0;                                     // a slow device sees slow motion, never a stall
      while (owed >= P.STEP - 1e-4 && n < 2) { P.simulate(dial, gun); P.settle(P.STEP); owed -= P.STEP; n++; }
      quiet = Math.abs(T.ice - iceWas) < .02 && !P.drops.moving() ? quiet + dt : 0; iceWas = T.ice;
      P.drawWater(); phase++;
      if (phase % relightEvery === 0) P.compose(); else if (phase % relightEvery === 1) P.light();
      dirty = true;
    } else if (phase) { P.compose(); P.light(); phase = 0; dirty = true; }
    const ex = (eye.tx - eye.x) * Math.min(1, dt * 4), ey = (eye.ty - eye.y) * Math.min(1, dt * 4);
    if (Math.abs(ex) + Math.abs(ey) > 2e-5) { eye.x += ex; eye.y += ey; P.view.yaw = -eye.x * .10; P.view.pitch = eye.y * .06; dirty = true; }
    if (dirty) { P.draw(); dirty = false; }
    // Keep up: first relight less often, then draw fewer pixels.
    if (live && dt > 0) { slow = slow * .97 + dt * .03; if (++count > 90) { if (slow > 1 / 38) { if (relightEvery < 5) relightEvery++; else if (scale > .5) scale *= .85; count = 0; } } }
  };
  requestAnimationFrame((t) => { last = t; frame(t); });
}
requestAnimationFrame(() => setTimeout(boot, 0)); // let the page paint first
}

# 03: Thin-film (grid) water solver

One height field `h(x,y)` [mm] and one staggered velocity field [mm/s] on a 120 mm square. Beads, pinning, runners,
tails, merging, the hanging bead and pinch-off all come out of the same equations. No drop is an object until it has
left the badge.

Marks: **[S]** = seen in a web search result (abstract or summary; the pages themselves were not opened),
**[M]** = from memory or own derivation, **[T]** = measured in this work.

## 1. What the literature gives us

| Topic | Finding | Mark |
|---|---|---|
| Lubrication equation | `h_t = -div[h^3/(3 mu) (grad(gamma lap h + Pi(h)) + rho g)]`. Pressure = Laplace + disjoining pressure; `Pi` derives from a wetting energy; the usual `Pi` is two antagonistic power laws, with a precursor film so the contact line can move ([Thiele 2002](https://www.uni-muenster.de/Physik.TP/~thiele/Paper/TNBP2002csa-pea.pdf), [Engelnkemper 2016](https://www.uni-muenster.de/Physik.TP/~thiele/Paper/EWGT2016prf.pdf)) | S |
| Its stiffness | Fourth order: explicit step ~ `dx^4/(32 sigma h^3/3nu)`. Water, h = 2 mm, dx = 0.234 mm: about 5e-10 s. Unusable explicitly | M |
| Real-time version | [Vantzos, Raz, Ben-Chen 2018](https://mirelabc.github.io/publications/rtvtf.pdf): gradient-flow scheme with local GPU stencils, mass preserving, non-negative height. Viscous films, so no inertia | S |
| Inertial version | [Wang, Miller, Turk 2007](https://wanghmin.github.io/publication/wang-2007-sgs/Wang-2007-SGS.pdf): shallow water on surfaces with implicit gravity and surface tension; drops, rivulets, capillary events. Closest ancestor of this solver | S |
| Shallow water + disjoining pressure | Lallement et al. 2017 ([pdf](https://core.ac.uk/download/199285385.pdf)): conservative form, extra variable to lower the order, equals lubrication when inertia vanishes. Hysteresis judged from whether the contact line gains or loses mass ([JFM 2023](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/sliding-and-merging-of-strongly-sheared-droplets/23470AC94B1BCA322A04A3757C123ADF)) | S |
| Lattice Boltzmann thin film | [Swalbe.jl](https://joss.theoj.org/papers/10.21105/joss.04312.pdf), [Zitz 2019](https://arxiv.org/pdf/1810.07642): GPU, recovers contact angle, sliding drops, Tanner and Cox-Voinov laws. Needs 9 distributions per cell, no cheaper than this | S / M |
| Sliding drops | [Podgorski, Flesselles, Limat 2001](https://scilit.com/publications/d19b5c6fbda57ef42f67272f9fae91e3): rounded at low Ca, then a rear corner that sharpens (to 60 deg), then a cusp that emits "pearls" | S |
| Rivulet breakup | [Diez, Gonzalez, Kondic 2009](https://web.njit.edu/~kondic/thin_films/PFl_2009_films.pdf): drop spacing scales with cross-section much like a Rayleigh-Plateau jet (free jet: 9.0 x radius) | S / M |
| Retention | `rho g V sin(a) = k gamma w (cos r - cos a)`, k near 1 and disputed ([review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12080332/)); aspect ratio matters little, `theta_min` at the critical point = receding angle ([ElSherbini and Jacobi 2006](https://experts.illinois.edu/en/publications/retention-forces-and-contact-angles-for-critical-liquid-drops-on-/)) | S |
| Water in snow | Irreducible saturation about 7 % of pore volume; finer grains hold more ([source](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/F7427A5EFD031119CBB3487A31AEF4C9/S002214300002339Xa.pdf/the-capillary-effects-on-water-percolation-in-homogeneous-snow.pdf)) | S |
| Constants | gamma/rho = 7.2e4 mm^3/s^2, g = 9810 mm/s^2, nu = 1.0 (20 C) to 1.8 (0 C) mm^2/s, capillary length 2.7 mm | M |

## 2. Model

```
h_t + div(h u) = src
u_t + (u.grad)u = c(h) [ -grad p + g ] - 3 nu u/(h^2+h0^2) + nuLat lap u - k_snow u - pinning
p  = sigma [ W(x) H'(hb) - lap hb ]        H(h) = 1-(1-h/eps)^2 for h<eps, else 1
pinning (yield force) = sigma D(x) |grad (h/eps)^2| , opposing the motion
W = 1 - cos(theta_e),   D = (cos theta_r - cos theta_a)/2
```

- **Contact angle** comes from the wetting energy `W H(h)`. It has compact support, so dry enamel is exactly `h = 0`:
  no precursor film, no creeping film, no mass hidden in one.
- **Hysteresis** is a Coulomb force that lives only where `h` crosses 0..eps, solved implicitly, so pinned drops really
  stop. Half acts on the velocity vector and half only on the normal component (`nrm`). All-vector gives square-backed
  drops, all-normal lets small drops creep. [T]
- **Yield on `(h/eps)^2`, not on `H`.** With `H`, thin trails are pinned for ever and each runner leaves a flat ribbon. [T]
- **Heterogeneity**: value noise at 1.9 and 0.85 mm on D (+-35 %) and 5.5 mm on W (+-12 %) gives the irregular outlines.
- **Snow**: W is replaced by a suction that holds `min(0.35, 0.06 + 0.035 x thickness)` mm, plus Darcy drag 16 /s. Snow
  wets, enamel does not, so water collects along the lower snow edge and breaks out as beads where pinning is weakest.
- **Past the badge outline**: `W = 1.3`, no pinning, no basal drag. Water hangs, necks and pinches off by itself. (Two free
  faces would be W = 2; that is steeper than the grid resolves and gives a jagged edge.)

### The one deliberate cheat: `timeScale`
Gravity and surface tension are both multiplied by 0.022. Contact angle, Bond number, critical size and hanging-drop
size depend only on their ratio, so **all statics keep real millimetres**; inertia runs 1/sqrt(0.022) = 6.7x slower.
A real merge takes about one video frame; here it takes 0.1-0.2 s and can be seen. `nu` is 0.2 rather than 1-1.8 so that
runners do not look like honey.

## 3. Discretisation and stability

Staggered grid, symplectic: velocity from old `h`, then `h` from new velocity. Flux = van Leer upwind with an outflow
limiter, so `h >= 0` and mass is conserved to round-off. Isotropic 9-point Laplacian (weights 1,2,1 / 2,-12,2 / 1,2,1, over 4).

Explicit limit `dt < 2/omega`, `omega = L sqrt(min(h,hcap) sigma)/dx^2`: scales as dx^2.

| Step | L | Substeps per 1/60 s (h = 2 mm, dx = 0.234) |
|---|---|---|
| 5-point Laplacian, real sigma | 8 | 460 |
| + binomial filter on h inside the Laplacian (`alpha` 0.88) | about 2 | 113 |
| + `timeScale` 0.022 | | 17 |
| + `hcap` 1 mm (thick water accelerates as hcap/h; mimics tanh(kh) dispersion, statics unchanged) | | 12 |
| Needed in practice [T] | | **16-20** (contact line adds stiffness) |

- `alpha = 1`: fastest but nothing restores the grid mode, giving checkerboard in the highlights. `alpha = 0.8` at
  timeScale 0.02 with hcap 2 was unstable. 0.88 is the usable middle. [T]
- Signature of instability here is not NaN: drops **freeze in place** with speeds at the clamp. Mass stays exact. [T]
- Speed clamp 0.45 dx/dt = 126 mm/s. Never stretch dt; run `step()` twice instead.

### Measured (noise off; GLSL solver unless marked C = CPU twin of the same scheme)

| Check | Result |
|---|---|
| Mass, 1600 substeps, 7 drops, 3 running | RGBA32F: relative error 1.4e-8. RGBA16F: 1.6e-4, same motion |
| Negative or NaN texels in that run | 0 |
| Contact angle, D = 0 | target 60.0 deg: 60.8 / 58.1 / 58.1 / 56.2 for drops 8.9 / 6.7 / 5.0 / 3.4 mm wide; target 45.6: 43.6 / 43.1 / 42.7 / 39.7 (C, 5 s). Small drops read low because the edge spans about 2 cells |
| Critical size, vertical, W 0.40, D 0.33 | 16.3 uL creeps at 1 mm/s; 21.2 uL slides at 12 mm/s. Critical about 18-20 uL, 5.3 mm wide |
| Furmidge factor implied | k = 0.7 on dry-surface D, 1.0 once the 30 % wet-surface reduction of pinning is counted (derived) |
| Speed after 1 s | 21 uL: 12 mm/s; 33 uL: 29 mm/s; 10 mm wide drop: 50 mm/s (C) |

Grid independence, 5 / 7 / 10 mm drops on a vertical plate, front travel after 0.6 s (C):

| Full-domain N | Substeps | timeScale | Travel, mm | Note |
|---|---|---|---|---|
| 384 (eps 0.40) | 12 | 0.022 | 2.1 / 12.8 / 18.7 | cheapest that is stable; 10 substeps blows up |
| **512** | **20** | **0.022** | **2.9 / 12.8 / 18.8** | default |
| 512 | 16 | 0.017 | 2.9 / 10.9 / 16.0 | |
| 640 | 32 | 0.022 | 2.8 / 12.6 / 19.1 | smoother edges, 2.5x the cost |
| 640 | 20 | 0.009 | 2.8 / 7.5 / 11.2 | slow motion |
| 768 | 20 | 0.0045 | 2.8 / 5.7 / 8.2 | syrup |

So more resolution buys nothing in behaviour; 512 is the sweet spot and 384 a sound fallback.

### Cost per frame

Each substep is 2 draws. Velocity pass: 36 state + 3 material + 1 tile fetch. Height pass: 13 state + 1 source + 1 tile.

| Preset | Draws | Texels per draw | Fetches if every tile were wet |
|---|---|---|---|
| 512 / 20 | 40 + 4 small | 262 k | about 290 M |
| 384 / 12 | 24 + 4 small | 147 k | about 97 M |

This is over the "20 passes" target at 512. An 8x8-tile activity mask makes dry tiles exit after one fetch, so the real
load follows the wet area. **No real GPU was available**: on software rendering (shared CPU) a full 512 frame takes about
1.5 s, which says nothing useful about a GPU. Time it on target hardware before committing.


## 4. Drips without a stall

1. After stepping, a reduce pass sums 4x4 blocks of the rows below y = 80 mm into a 128 x 43 texture: off-badge volume,
   its momentum, and a flag if on-badge water is present.
2. `readPixels` into a PIXEL_PACK_BUFFER plus `fenceSync`; the buffer is read 1-3 frames later, only once signalled.
3. CPU flood fill. An off-badge blob touching no on-badge water has pinched off: emit `{x, y, volume, vy, r}` and send its
   box back as an `erase` uniform for the next frame.

`film.takeDrips()` returns the list. The particle then falls under any gravity you like. The volume handed over is a
frame or more old, so it is approximate: 81.6 uL reported against 82.2 uL removed in the test, 0.7 % [T]. On the badge mass
is exact. Drips measured: 62-68 uL in the full scene (4 drips over two runs), 82 uL when three big drops merge at the edge.

## 5. Use

```js
const film = new Film(gl, { N: 512 });
film.ice = tex; film.src = tex; film.mask = tex;       // mm, mm/s, 0..1; *Ch picks the channel, *UV scales/offsets
film.step();                                           // once per 1/60 s
film.state;                                            // RGBA = h, u, v, wetness; row 0 = top of badge
for (const d of film.takeDrips()) spawn(d);
```

Shade from a cubic B-spline of `h` (16 fetches, value and gradient): smooth at any zoom. `test.html` has the full shading.

## 6. Known weaknesses

- **Clock.** Water moves about 7x slower than the real thing under inertia. It reads as heavy and wet, not as syrup, but fast
  splashing or a sudden gush cannot be shown; nothing exceeds 126 mm/s.
- **Below 1.5 mm** a bead is under 7 cells: it sits flat, has no highlight and never moves. Add a static micro-droplet normal map for mist.
- **Trails** are smears and a few satellite beads, not the regular string of pearls seen behind fast drops.
- **Slanted edges** of large drops show faint one-cell steps in close-up (0.23 mm). Visible above about 25 px/mm.
- **Slopes** are small-slope physics: contact angles above 70 deg are flattened, and true overhang is impossible.
- **Fresh snow** must fill to its holding capacity first, so nothing seeps for the first seconds. The test page pre-soaks it.
- Snow-edge seepage was tested only against a stand-in snow texture, not the real melt model.

## 7. Verdict

Visually good enough to ship, subject to timing it on a real GPU, and I would pick it for the water on the badge: irregular pinned beads, merging, necking and the
hanging bead are exactly what is hard to script. Use particles only for what has left the badge.

# Water drops, Lagrangian solver

Files in `drops-lagrangian/`: `drops.js` (solver), `test.html` (WebGL2 view), `scenario.js` (stand-in melting snow for the tests), `verify.mjs` (numbers below), `frame-*.png`.

Marks: **[S]** found through web search (abstract or snippet only, direct page fetches were blocked), **[M]** from memory, not checked, **[T]** tuned by eye.

## 1. Physics that decides the look

| Topic | Finding | Used in the model |
|---|---|---|
| Wetting | PMMA: receding 54-64 deg, hysteresis 23.5 +- 1.5 deg [S1]. Glass advancing about 39 deg [S2]. No measured pair found for vitreous enamel. | advancing 80, receding 50 deg (acrylic or lightly waxed enamel) [T] |
| Retention | Furmidge: `rho g V = k gamma w (cos thR - cos thA)`; k = 1 is the classic form, k depends on how the angle varies around the line [S3]. | k = 24/pi^3 = 0.774 (circular base, ElSherbini and Jacobi) [M] |
| Start of sliding | Lateral adhesion splits into a static and a kinetic regime [S4]; disputed by MD simulations [S5]. This is why runners start abruptly. | kinetic = 0.70 x static [T] |
| Speed | Above a threshold Bond number the speed is steady and rises linearly with it [S6]. Friction is set by one dimensionless coefficient beta per liquid and surface [S7]. Water drops did not exceed 0.7 m/s on test surfaces [S8]. | beta = 85 [T] |
| Shape | Rounded, then a corner at the tail, then a cusp that sheds "pearls" as Ca rises [S6, S9]. | taper grows with speed |
| Merging | The merged drop relaxes exponentially, slowly, limited by its contact line [S10]. Early bridge height grows as t^(2/3) for angles below 90 deg [S11]. | volume drains in about 20-60 ms; outline relaxes in 50-300 ms and stops at a pinned aspect ratio |
| Trail | Landau-Levich film `h = 0.94 lc Ca^(2/3)` [S12]. A strip breaks into drops at roughly the fastest-growing wavelength [S13]. | film over 0.42 w [T], bead spacing log-normal around 3.4 mm [T] |
| Dripping | Tate volume `2 pi r gamma / (rho g)`, of which about 60-65 % falls (Harkins-Brown) [M]. Spacing under a horizontal film 2 pi sqrt(2) lc, about 24 mm [S14]; not strictly valid for a plate edge. | edge radius 2.0 mm [T] |

Derived scales: capillary length 2.76 mm. Critical drop 12.3 mm^3, footprint 4.5 mm; local surface variation spreads this to roughly 7-20 mm^3. Bond number falls with size squared, so a 1 mm drop never moves by itself.

## 2. Model

Drop state: position, volume V, footprint radius r, speed U, heading, elongation, two draining lobes, path history.

- **Pinned:** stays while `g V < Cs w P(x,y)`, with `Cs = k (gamma/rho)(cos thR - cos thA)` and P a fixed noise field (1.2, 2.6, 9 mm octaves plus sparse defects).
- **Footprint:** r moves only when it leaves `[(V/G(thA))^(1/3), (V/G(thR))^(1/3)]`. This alone gives constant-radius evaporation, flat trail beads and steep fed drops.
- **Sliding:** `V dU/dt = g V cos(phi) - 0.7 Cs w P (1 - 0.35 wet) - beta w nu U`, solved implicitly.
- **Steering:** the heading relaxes toward the side with less resistance, or with an existing wet track. The effect fades with speed, so slow drops wander and fast ones run straight.
- **Loss:** `dV/ds = -0.42 w 0.94 lc Ca^(2/3)`. Lost water is drawn as a filament, then becomes one bead plus 0-3 satellites. 5 % stays as film.
- **Coalescence:** the smaller drop becomes a lobe that drains into the larger one. Centre of mass is conserved, and the smooth union draws the neck.
- **Snow:** arriving water creeps to the lowest points of the snow edge and feeds the nearest drop. On release, 10-22 % stays behind at the feeding point. Snow below a drop drinks it.
- **Rim:** the sharp edge holds water, which slides along it with weak hysteresis; shorter drops drain into lower-hanging ones. Above about 99 mm^3 the neck goes unstable, stretches, drops about 62 mm^3 plus a satellite, and the rest recoils as a damped spring.

## 3. Interface

`createDrops({domain, seed, maxDrops, phys, killY})`, then `sim.step(dt, env)` as you specified. Differences to note:

- **`primitives()` returns `{data, count, stride: 12}`, not 8.** Order: x, y, rx, ry, angle, height, taper, irregularity, seed, bend, kind, free. `kind` 1 means the primitive hangs off the rim. Draw only `count` items.
- `trails()` returns `{data, count, stride: 6}`: x0, y0, x1, y1, width, thickness (mm).
- `falling()` returns objects with x, y, vx, vy, volume, stretch.
- Extras: `absorbedGrid()` (mm^3 taken up by snow this step, on your grid), `wetness`, `ledger`, `stats`.
- `source` must hold mm^3/s per cell. Releasing about 0.03 mm of water where snow has just cleared creates the fine dew between big drops; without it the bare enamel looks too clean.

## 4. Drawing it (shaders in test.html)

1. **Profile:** half width along the axis `sqrt(1-u^2) N (f + (1-f)(1+u)/2)^p`, f = 0.13. Height is a spherical cap; the solver already sets it so the volume is right.
2. **Outline:** distort with harmonic polynomials Re(c z^n), n = 2..5. Scaling the radius by a function of angle alone makes star-shaped creases.
3. **Union:** add `exp(4 z)` per primitive, then `h = ln(sum)/4`. Let z go negative outside the outline, with a window to zero at the quad edge, or no neck forms.
4. **Refraction:** bend the view ray at the surface and sample the logo at `p + h t.xy/|t.z|`.
5. **Light on the enamel:** find where light enters the drop, and brighten by `1/|det J|` of that mapping. This yields the dark top, bright lower edge and contact shadow without painting them. Soften it, or a hard bright line crosses large drops.
6. **Reflection:** Fresnel 2 % needs a softbox about 45x brighter than white.
7. **Hanging drops:** no enamel behind them; use ball-lens deflection `2(i - t)`, which flips the page behind.

## 5. What gives fakes away

Perfect circles; equal sizes; every drop moving; constant speed; straight tracks; evenly spaced beads; drops that vanish or pop when merging; a highlight without the dark top and bright lower edge; drops that slide off the edge without collecting.

Published real-time work: particles plus a height map with residual droplets (Chen, Chen and Wong 2013) [S15]; height-map drops on the GPU (Stuppacher and Supan 2007) [S16]; flipped-texture refraction (Codrops 2015) [S17]. None of the summaries I saw mention hysteresis or footprint pinning, which are the main additions here.

## 6. Verification (`node verify.mjs`)

| Check | Result | What it proves |
|---|---|---|
| Volume balance, two full 40 s melts | error 0.0000 % | nothing leaks |
| Critical volume at 3 surface strengths | 7.19 / 12.27 / 20.33 mm^3, equal to Furmidge | code matches the formula; the formula is an input, so not independent evidence |
| Speed against volume | 65 mm/s at 12 mm^3 to 455 at 55 mm^3; `Ca = 0.0061 (Bo - 0.48)`, R^2 0.9999 | the linear law emerges from the force balance; the slope depends on tuned beta |
| Runner losing water | 17 to 4.5 mm^3, 96 to 14 mm/s, stops after about 275 mm on a uniform surface | it slows and stops, but far beyond the badge when the surface is uniform |
| Where runners stop, three full melts | 717 launched; about 84 stopped on bare enamel, 280 at snow (classified by position, a few unclear) | roughly 1 in 9 stops mid-face; raise `phys.kTrail` for more |
| Drip volume, 75 drips | 63.0 +- 5.9 mm^3 against 62.3 | Harkins-Brown is built in; the spread is chosen |
| Isolated drops, 0.01-30 mm^3 | smallest to move 8.6 mm^3 (3.9 mm) | small drops stay put |
| Size spread at 16 s | diameters: 10th percentile 0.4, median 0.9, 90th 1.9 mm; rim drops to 9 mm | many small, few large |

Cost of `step` + `primitives` on one core, drop count held constant with runners added continuously. "Best of 6" repeats the same run and keeps the lowest time per step, which removes interference from other processes:

| Drops | Best of 6: median / worst step | Single runs: median / 99th percentile / worst |
|---|---|---|
| 1500 | 0.87 / 1.93 ms | 0.98 / 17.8 / 69 ms |
| 2400 | 1.40 / 2.15 ms | 1.55 / 9.3 / 12.8 ms |

The machine was running other renders (load about 5 on 4 cores), so I read the single-run spikes as interference, but did not repeat this on an idle machine.

## 7. Weak points

- The seam between the water on the face and the hanging belly is still visible in close-ups of the rim.
- Large drops show a faint curved bright line across the lower third.
- For about 50 ms after a big merger the drop can look too steep and dark.
- Several pinned drops have one slightly pointed end; many together look repetitive.
- At very high runoff real water forms continuous rivulets; this gives trains of drops instead.
- Contact angles, beta, trail width and rim radius are chosen for looks, not measured on enamel.

## Sources

- [S1] Receding angle of drops on polymers by evaporation: https://researchportal.northumbria.ac.uk/en/publications/determination-of-the-receding-contact-angle-of-sessile-drops-on-p/
- [S2] Search summary, apparently from https://arxiv.org/pdf/2407.14555
- [S3] Furmidge Equation Revisited: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12080332/
- [S4] Gao et al., Nature Physics 14, 191 (2018): https://www.doi.org/10.1038/NPHYS4305
- [S5] Koplik: https://arxiv.org/pdf/1809.05577
- [S6] Le Grand, Daerr, Limat, J. Fluid Mech. 541, 293 (2005): https://labo.msc.u-paris.fr/~daerr/reprints/Le-Grand-et-al_Shape-of-drops_JFM2005.pdf
- [S7] Li et al., Kinetic drop friction, Nat. Commun. 14, 4571 (2023): https://www.nature.com/articles/s41467-023-40289-8
- [S8] Mainz dissertation on drop sliding: https://openscience.ub.uni-mainz.de/bitstream/20.500.12030/9363/1/drop_sliding__influence_of_su-20230804092504095.pdf
- [S9] Podgorski, Flesselles, Limat, PRL 87, 036102 (2001): https://scilit.com/publications/d19b5c6fbda57ef42f67272f9fae91e3
- [S10] Andrieu et al., Coalescence of sessile drops: https://arxiv.org/pdf/1601.06961
- [S11] Eddi, Winkels, Snoeijer, quoted in a search summary; original not opened
- [S12] Search summary of several thin-film papers, e.g. https://arxiv.org/pdf/2306.09838; the prefactor varies with definition
- [S13] Diez, Gonzalez, Kondic, Phys. Fluids 2009: https://web.njit.edu/~kondic/thin_films/PFl_2009_films.pdf
- [S14] Brun et al. 2015: https://arxiv.org/pdf/1503.02345
- [S15] https://ir.lib.nycu.edu.tw/handle/11536/23427
- [S16] https://www.old.cescg.org/CESCG-2007/papers/Hagenberg-Stuppacher-Ines/cescg_StuppacherInes.pdf
- [S17] https://tympanus.net/codrops/2015/11/04/rain-water-effect-experiments/

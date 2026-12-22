# Snow melt on the buried badge

Scope: heat, phase change, water inside the snow, slumping, frost regrowth, and how wet snow looks.
Liquid on bare enamel belongs to the drop solvers; this hands them a water source.

Tags: **[S]** number or statement seen in a search result (link given). **[M]** from memory, not re-checked.
**[T]** tuned by eye for this piece. The web-fetch route was not used, so [S] means abstract/snippet level, not a full read.

## 1. Findings

### Energy
| Quantity | Value | Tag |
|---|---|---|
| Latent heat of fusion | 333 kJ/kg (334 used) | [S] [Pomeroy](https://www.inscc.utah.edu/~campbell/snowdynamics/reading/Pomeroy.pdf) |
| Packed powder density | 350-410 kg/m3 wind-packed; about 350 for skier-compacted | [S] [Pomeroy](https://www.inscc.utah.edu/~campbell/snowdynamics/reading/Pomeroy.pdf), [UBC](https://www.eoas.ubc.ca/courses/atsc113/snow/met_concepts/07-met_concepts/07b-newly-fallen-snow-density/) |
| Soaked, settled snow (ice matrix only) | 500-600 kg/m3 (560 used) | [M] |
| Specific heat of ice | 2.1 kJ/kg/K | [M] |
| Snow conductivity | rises steeply with density; k = 2.5e-6 rho^2 - 1.23e-4 rho + 0.024, so 0.29 W/m/K at 350 | trend [S] [Calonne 2011](https://bibliotheque.meteo.fr/pub/DOC00018783-numerical-and-experimental-investigations-the-effe.html), formula [M] |
| Hot-air gun coefficient | 50-200 W/m2/K (130 used) | [M] |

**Load.** Work in mm of water equivalent (w.e.; 1 mm = 1 kg/m2): `I = h * rho/1000`.
Field 5.4 mm x 350 = 1.9 mm w.e. = 630 kJ/m2. Relief 9.8 mm = 3.4 mm w.e. = 1150 kJ/m2.
Clearing the field in 18 s therefore needs about 35 kW/m2 *absorbed*. That is a close heat gun plus an IR lamp,
so **full heat is close to real time, not time-compressed**. A real room at +3 degC (about 30 W/m2) would take hours.

**Why it is never uniform**
- Time to clear is proportional to load, so thin or loose patches open first, and the relief outlasts the field.
- Convex edges and lumps have more surface per volume and a thinner air boundary layer; hollows are sheltered.
- Thin snow lets heating light through. The enamel absorbs it (0.55 yellow, 0.95 black) and melts the snow from beneath.
- Once a hole opens, bare plate warms by several K/s and conducts under the rim. The reach is
  `sqrt(k*d/h_contact)` = about 5 mm for thin enamelled steel. This drives the melt-back from holes. [M, arithmetic]
- Wet snow absorbs more. Broadband albedo 0.80 to 0.42 raises absorption from 0.20 to 0.58, about 3x. This feedback turns
  small density differences into ragged holes. [values M/T]

### Water in the snow
- Irreducible water depends only on porosity [S] ([Coleou & Lesaffre 1998](https://resolve.cambridge.org/core/product/43681FA258D8B17C34B37EBDD156AF1E/core-reader)); about 5-7 % of pore volume [M].
- Pendular (water only at grain contacts) to funicular (connected films): 7-18 % saturation [S] ([Denoth](https://cambridge.org/core/product/C50574DC4C8BF18CE9E34265C008BCE4/core-reader)).
  By volume: 3-8 % "wet", 8-15 % "very wet" [S] ([table](https://www.nohrsc.noaa.gov/~cline/clp/field_exp/clpx_plan/tables/CLPX_plan_table19.html)).
- Permeability `K = 3 r^2 exp(-0.013 rho)` [S] ([Calonne 2012](https://tc.copernicus.org/articles/6/939/2012/)). At r = 0.3 mm, rho = 350 this gives a saturated Darcy
  velocity of 16 mm/s; unsaturated flow scales as Se^3 [M]. So water needs seconds, not frames, to cross the badge.
- Capillary rise reaches several centimetres [S] ([Coleou 1999](https://bvbvf1.bib-bvb.de/vufind/PrimoRecord/cdi_proquest_miscellaneous_17285204)). On a 100 mm badge the lower edge therefore stays
  soaked and only seeps when nearly full. The lower snow turns to slush first.

### Mechanics
- Defrosting plates: meltwater is first drunk by the frost, then drains once melting outruns permeation [S] ([Univ. Minnesota](https://experts.umn.edu/en/publications/an-experimental-study-of-defrost-on-treated-surfaces-effect-of-fr/)).
  Water collecting at the wall weakens adhesion; sublimation is under 1 % of the heat [S] ([thesis](https://conservancy.umn.edu/items/d262138d-676e-4b9c-91f0-1c55227d340d), [paper](https://conservancy.umn.edu/items/aa310f53-cf7f-4c63-a9c0-f1926760ef96)).
- Wet snow leaves a plate by sliding, compressing, or both, depending on surface temperature and liquid content [S] ([Appl. Sci. 2020](https://mdpi.com/2076-3417/10/16/5407)).
  Adhesion peaks at 12-16 % liquid [S] ([poster](https://eprints.hud.ac.uk/id/eprint/16647/1/poster_kollar_fonyo.pdf)); one heated-surface study saw shedding just above 40 % [S] ([thesis](https://s-space.snu.ac.kr/bitstream/10371/187799/1/000000171841.pdf)).
- A slab on a continuous 0.1 mm film would slide at over 1 m/s (30 Pa shear). Real slush creeps because contact is patchy and
  the wet rim is pinned. Pinning beats weight for thin bits below about 4 mm across, which melt in place. [M, arithmetic]
- Grain growth follows a power law in liquid content [S] ([Brun 1989](https://www.cambridge.org/core/product/179A0ADEE95B01B87B0E841D61089D26/core-reader)), but takes days. What changes in seconds is *clustering*: films join
  grains into optically large clumps. The `age` channel stands for that and is sped up by a factor of 10^4 or more. [T]

### Look
- Water itself barely changes snow optics. It darkens snow by gluing grains into clusters that act as large grains [S] ([Dozier & Painter](https://misr.jpl.nasa.gov/media/documents/dozier2004.pdf)).
  A little water darkens slightly; a high fraction coats grains and darkens a lot [S] ([Gallet 2014](https://tc.copernicus.org/articles/8/1139/2014/tc-8-1139-2014.xml)).
- Sequence: matt white -> faintly grey and softer -> grey-blue, glossy, lumps rounded -> translucent slush with the logo
  ghosting through -> lacy islands with bright wet rims, creeping down -> gone.

### Frost
- Three stages: separate crystals, layer growth, full growth [S] ([review](https://hal.archives-ouvertes.fr/hal-01457281/file/1-s2.0-S0140700716300457-main(1).pdf)).
- Starts at specks, scratches and leftover ice, spreads sideways from neighbours, and lumps grow faster because they reach
  humid air. Real rate is of order 1 mm/h [M]; here about 1000x faster.

## 2. Model

State per texel: `I` ice (mm w.e.), `W` pore water (mm), `T` snow temp, `A` wet age; `P` plate temp, `R` runoff (mm/s),
`L` basal looseness, `O` distance slid (mm). Static: `RHO`, `I0`, `ABS`, `NOI`.

    rho_s = mix(RHO, max(RHO,560), A)      h = 1000 I/rho_s        soaking alone sinks the surface about 35 %
    cap   = I (1000/rho_s - 1000/917)      S = W/cap               Se = (S-0.07)/0.93

    dI/dt = -m + frost - d(v I)/dy
    dW/dt = +m - d(v W)/dy - d(qg)/dy + capillary spreading + film drunk - R
    m     = max melt allowed by column enthalpy  E = ci I T + dt (qs+qb+qe)     (E<0 refreezes W)

    qs = G (1-alb)(1-tau) expo + hc (Ta-T) area expo       area = sqrt(1+min(|grad h|^2,2))
    expo = clamp(1 + 1.2 (h - mean h at 2 mm)/6, .45, 2.2) tau = exp(-I/mix(.35,.80,wet))
    qb = hb (P-T)          contact melt from the plate
    qe = he P_bare h/dx/4  per bare side: warm film licking the rim
    Cp dP/dt = Cp Dp lap(P) + G tau ABS + 0.6 hc (Ta-P)(1-cov) - qb   (+ chill (Tair-P) when the dial is below 0)

    qg = K h Se^3, K = mix(8,30,A) mm/s x noise(.5..1.7);  into a bare texel only above S = 0.80 -> goes to R
    v  = 2.0 L smoothstep(.12,.7,I+W) + 0.08 S^2 (h/6)^2 mm/s
    dL/dt = 0.35 (target-L) + smoothing,  target = smoothstep(4,18,P) smoothstep(.3,.75,S)
    dA/dt = 0.30 smoothstep(.02,.5,S)(1-A)
    frost = 0.16 (I0/2) cold site tip (1-I/I0)^0.6 mm w.e./s at -20 degC

All fluxes are face fluxes computed identically from both sides, so mass is conserved by construction. Slides use a superbee
limiter, which keeps rims sharp. Constants are listed with units at the top of `melt_update.glsl`.

**Dial D (degC, -20..100)**: `D<=0: uTair=D, uRad=0`; `D>0: uTair=1.5 D, uRad=55 (D/100)^1.7 + 1.5 min(D/5,1)`.

### Results (dx-independent: 256 and 512 agree within 1 % on coverage at 18 s)
| Dial | Field half clear | Relief half clear | Nearly all gone |
|---|---|---|---|
| 100 | 17 s | 21 s | 25 s |
| 45 | 43 s | 55 s | 64 s |
| 15 | after 60 s: 33 % of the ice melted, nothing bare yet | | |
| 3 | after 60 s: 4 % of the mass is water, still white | | |
| 100 for 18 s, then -20 | sliding stops in about 2 s, plate covered again in 10-15 s, 92 % of the original ice after 37 s | | |

### Checks
- Mass `ice + pore + film + drained` vs start, dial 100, 24 s: float32 **1.2e-7** relative; GLSL at 512x512 **1.0e-7** (21 s).
- Heat then frost (deposit counted): 9e-5 relative over 60 s in float32 numpy, 1e-15 in float64: rounding of tiny deposits, not a leak. The GLSL has no deposit counter, but matches numpy texel by texel.
- GLSL compiled and run in headless Chromium (SwiftShader) against the numpy version, film input off:
  largest difference after 3600 steps, heat then frost, is 2e-6 mm in ice and 2e-5 mm in water.
- Not tested: a physical GPU, mobile, or RGBA16F.

## 3. Using it
- Stability: capillary exchange is capped at 0.11 per face and seepage at 0.35 of the donor's or receiver's room. Higher values
  (0.20/0.45) grew a pixel checkerboard in `W` at 512. Do not raise them without re-testing at the final grid size.
- 4 sub-steps per frame at 512 (dt 1/240). Two (1/120) work at 256. About 32 texel fetches per texel per sub-step.
- **RGBA32F is required.** Half float loses the melt increment at gentle heat.
- Clamp the frame time: run a fixed dt and drop steps after a stall.
- `R` is a rate for *that sub-step*. Step the film each sub-step, or sum `R*dt`. Using only the last one loses water.
- Relief lingers only as much as its load exceeds the field's. Keep `I0` at 1.6x or more there, and make thin lines (the star) in
  snow about 0.8 mm wider per side than the print, as in the photo.
- Noise sets the character: +-1 mm height at 24 mm scale opens the first holes, +-16 % density at 14 mm makes fronts ragged,
  +-0.5 mm at 6 mm gives lace.

## 4. How to shade it
Inputs `I, W, A, O` (bilinear), `RHO`; `S`, `h` as above. All tuned by eye [T].

    wet    = 1 - (1 - 0.6 A)(1 - smoothstep(.05,.60,S))            0 powder .. 1 slush
    albedo = mix(vec3(.93,.95,.98), vec3(.50,.57,.63), wet)        linear; red falls most, hence the blue-grey
    Tr     = exp(-I / mix(0.12, 0.42, wet))                        logo seen through the snow
             tint per channel: exponent x vec3(1.15, 1.0, 0.92)    (not in the prototype render)
    cover  = clamp((I + 0.10 n(p) min(I/0.2,1) - 0.06)/0.12, 0,1)  n = grain noise, unit variance: lacy rims
    colour = cover (albedo*light*(1-Tr) + logo*Tr*0.85) + (1-cover) logo + spec
    rough  = mix(0.95, 0.22, wet*wet)      F0 = 0.02 (water film)  spec weight 0.02 + 0.75 wet^2 (powder about none)
    grainN = 0.17 mm * (1 - 0.7 wet)       height of grain noise; feature size mix(0.3, 1.2, A) mm
    wrap   = mix(0.45, 0.25, wet)          soft scattering in powder, crisper in slush
    sparkle= (1-wet)^3                     dry facets only
    noise lookup: n(x, y_mm + O)           grain travels with sliding slush

- Displace by `h`, not `I`: the drop from settling is what makes snow look soaked before anything is bare.
- Rims read as wet because `S` is near 1 there. Add a thin contact shadow of about 0.5 h on the lower side.
- Refrozen slush keeps a high `A` with `W` near 0, so it stays grey and glassy; new frost lowers `A` and turns it white again.

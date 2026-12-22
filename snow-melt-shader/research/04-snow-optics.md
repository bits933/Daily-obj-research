# Snow appearance: measurements, optics, recipe

Unit everywhere: **1 px of the reference = 0.001 badge width (W)**. The badge spans x 114-1141, y 27-1073 in ref.png. Luma = encoded sRGB 0-255, Rec.709 weights. "Linear" = after sRGB decode.
Labels: **[M]** measured here, **[F]** fitted with a model, **[S]** sourced (list at the end), **[K]** from memory, not confirmed by a source I could open.

Files: `compare.py` (scorer), `snow_patch.py` (prototype), `snow_noise.glsl` (GLSL twin).

## 1. The two photos [M]

They are the same picture: `ref = 1.19279 * ref2 + (-28.8, -130.8)`, correlation 0.9999. ref.png is a soft upscale, equivalent to a 0.8 px Gaussian blur. Take the finest grain from ref2, everything else from ref. Blur a sharp render by about 0.8 px before judging it against ref.png (the scorer does this).

## 2. Tone and colour [M]

Object percentiles, luma (linear): p1 54 (.04), p5 91 (.10), p10 112 (.16), p25 144 (.28), p50 173 (.42), p75 194 (.54), p90 216 (.69), p95 229 (.79), p99 243 (.90). Background 0-4.

| region | mean | p5 | p50 | p95 | | region | mean | p5 | p50 | p95 |
|---|---|---|---|---|---|---|---|---|---|---|
| field left | 169 | 140 | 168 | 200 | | rim crest top | 202 | 142 | 208 | 244 |
| field right | 179 | 146 | 181 | 204 | | rim crest bottom | 214 | 172 | 217 | 242 |
| field lower | 179 | 150 | 181 | 204 | | rim crest left | 180 | 135 | 182 | 221 |
| field crust (lower left) | 173 | 125 | 170 | 221 | | rim crest right | 190 | 163 | 190 | 217 |
| field top | 175 | 144 | 177 | 199 | | wall under bottom rim | 71 | 55 | 69 | 95 |
| R face | 187 | 142 | 185 | 239 | | shadow under top rim | 110 | 86 | 107 | 143 |
| R counter floor | 121 | 95 | 120 | 152 | | shadow below R foot | 91 | 79 | 89 | 110 |
| star face | 179 | 126 | 181 | 218 | | shadow in R notch | 80 | 65 | 81 | 89 |
| star ridge | 210 | 178 | 213 | 231 | | shadow in counter / below star | 85 / 83 | 72 / 63 | 86 / 82 | 98 / 109 |

Deepest creases are about 0.2x the lit field in linear light. Nothing is black, almost nothing clips.

Colour is a function of luma only (scatter 2 or less), so grade once at the end (`snowTint`):

| luma | 50 | 70 | 90 | 110 | 130 | 150 | 170 | 190 | 210 | 230 | 240 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R | 51 | 70 | 89 | 108 | 127 | 146 | 166 | 186 | 206 | 226 | 237 |
| G | 51 | 70 | 90 | 110 | 130 | 150 | 170 | 190 | 210 | 230 | 240 |
| B | 51 | 71 | 94 | 117 | 140 | 162 | 182 | 202 | 222 | 240 | 248 |

Creases go **neutral grey**, not blue. The blue peaks in the mid tones (+12) and fades in highlights. Do not add blue subsurface tint in shadows.

## 3. Light

- **Direction [M]:** from 12 o'clock, about 8 deg toward the right. Mean luma 4-20 px outside a raised edge by facing: up 196-206, sideways 140-190, down 88-110. Residual of the cosine fit is 17 luma, so read the angle as 0-15 deg.
- **Elevation [F]:** about 28 deg above the badge plane (24-28 fit equally well), softbox half-size about 20 deg (12-30 all fit, weak), key 0.78 and fill 0.22 of the light on an open flat point. R relief height 0.036-0.045 W. These come from fitting a block model to the R foot shadow and bevel. Known misfit: the photo's side shadows are wider (reach 50-60 px, model 25) and creases right at the wall are brighter (0.24 against 0.15). Add wide AO (radius about 0.06 W) and crease glow.
- **R foot shadow [M]:** luma at distance from the edge, px: 12:92, 18:89, 24:86, 30:86, 36:90, 42:103, 48:117, 54:130, 60:141, 72:156, 84:169, 90:177. Darkest at 24-30, half recovered at 54, gone at 85-90. Transition width (10-90 %) about 45 px = 0.045 W.
- **Falloff [M]:** field brightens by 19 luma per W to the right and 13 per W downward. Nearly flat.
- **View [inferred]:** about 45-60 px of the bottom outer wall is visible, but only about 12 px beyond the crest at the top. With a visible 15 px wall below the R (height ~40 px) that suggests a tilt near 20 deg and a badge thickness near 0.13-0.15 W. Check by eye.

## 4. Shape [M]

- **Rim:** half-round band. Inner foot to crest 55 px at the bottom, 50 at the top, 25-30 at the sides; crest to outer break 25-30 px. Profile across the bottom rim (outward): -60:180, -34:200, -10:223, **+6:228**, 22:192, 38:151, 54:96, 70:63, 86:40, 94:background.
- **Edge radius:** the lit bevel along the top of the R is 25-30 px wide and peaks at 243, 1.8x the face in linear light. Use a radius of 0.02-0.03 W on lit edges. The foot edge is crisper, about 0.01 W.
- **Star:** raised ridge 40-45 px wide with its crest at the middle, face sunk inside it.
- **Silhouette roughness**, rms over a smooth base: top 3.8 px (bumps up to 13), right 3.3, bottom 2.3, left 2.0. Band rms at wavelengths 13/26/52/104 px: top .28/.61/1.03/1.11, right .15/.34/.76/1.09, bottom .28/.47/.52/.35, left .12/.26/.39/.31. 2-3 distinct bumps per 100 px. The top edge is lumpy, the left and bottom nearly smooth. The right figure includes some corner curvature.
- **Crumbs:** only 70-90 separate ones on the whole badge. Radius mostly 3-9 px (.003-.009 W), a few to 17 px. Per 0.1 x 0.1 W: rim left 4.3, rim right 3.8, R face 1.7, crust 1.2, rest of the field 0.5-0.7, none on the smooth floor, star face or in shadows. Automatic blob detection: treat as +-30 %.

Surface character by place (ref px, by eye):

| character | where | preset |
|---|---|---|
| smooth fine powder | floor below the R and left of the star (400-690, 690-915); strip above the R (430-740, 165-240); below the star; counter floor | snField, fleck x0.8, lumps 0 |
| fine powder, soft patches | field left of the R; star face | snField |
| feathery, wispy, slightly horizontal | R face; field right (830-1040, 250-560) | snRtop; field right = mix(field, Rtop, .5) |
| clumpy crust | diagonal bank lower left (225-500, 690-880); upper left (190-440, 165-330); upper right (820-1040, 110-380); inside of the bottom rim (300-720, 900-1000); clump on the left rim (195, 530) | snCrust |
| lumpy crest | top rim (520-600, 40-80), (740-880, 30-60) | snCrust + silhouette bumps 8-13 px |

## 5. Grain [M]

Std in luma per octave band:

| wavelength px (ref2 px in the lower half) | 3 | 6 | 13 | 26 | 52 | 104 |
|---|---|---|---|---|---|---|
| ref: field left | 1.5 | 2.5 | 3.0 | 3.3 | 3.8 | 5.2 |
| ref: R face | 1.5 | 2.6 | 3.5 | 4.6 | 6.4 | 7.1 |
| ref: bottom rim | 1.0 | 1.9 | 3.0 | 4.5 | 6.1 | 6.0 |
| ref2: field left | 3.3 | 3.3 | 3.3 | 3.4 | 4.2 | 5.2 |
| ref2: crust | 2.8 | 3.2 | 3.6 | 4.6 | 6.9 | 11.7 |
| ref2: R face | 3.2 | 3.5 | 3.8 | 5.0 | 6.7 | 7.6 |

- **No characteristic grain size.** Power spectrum slope: field -1.4 to -1.9 at 12-40 px, R and crust -2.5, rims -2.6 to -3.1. A slope of -2 is equal contrast per octave.
- **Low contrast:** about 2 % of the local luma per octave in the light, 1.2-1.4 % in creases. So grain must fade in shadow, to about 0.65x relative.
- **Bright flecks on a mid tone, mildly:** skew +0.45 / +0.36 / +0.3 / +0.2 / -0.1 at 3/6/13/26/52 px. Up close they are short curled fibres about 1-2 px wide and 4-8 px long.
- **Sparkle is almost absent:** pixels more than 30 luma above their surroundings cover 0.7 % of the area, 1.3 blobs per 1000 px, median 2 px across. They reach +40 luma, not white. Matte powder under a large softbox.
- **Direction:** vertical detail carries 2-2.5x the power of horizontal detail, as expected from top light on an isotropic height field. It is a result of the light, not a texture to paint.

## 6. Why snow looks like this

- Ice barely absorbs visible light, so photons scatter many times and leave almost white [S1, S2]. Scattering is independent of wavelength at 350-600 nm [S3]. At this scale there is no blue from depth; the cool tint in the photo is grading or light colour.
- Single grains scatter strongly forward. Asymmetry g about 0.86-0.89 for spheres, about 0.75-0.8 for real shapes; single-scattering albedo above 0.9999 [K]. Grain shape matters: absorption enhancement B measured at 0.8-2.0 [S4], 1.6 recommended against 1.25 for spheres [S5].
- Diffusion length [K, own arithmetic]: extinction = 3 rho / (2 r rho_ice). For 300 kg/m3 and r = 0.1 mm that is 4.9 per mm, a mean free path of 0.2 mm; divided by (1-g) with g = 0.86 the transport length is 1.5 mm. If the badge is about 100 mm wide, that is **0.015 W**. Detail far below it is softened by scattering, detail above it shades like an ordinary diffuse surface.
- Creases glow for the same reason. Light enters lit snow within 1-2 transport lengths and exits in the shadow, and white walls bounce light into the gap. With albedo a and openness AO, interreflection gives `AO / (1 - a (1 - AO))`: at AO = 0.1 and a = 0.9 this is 0.53, not 0.1 (standard approximation, [K]).
- Glints come from flat facets near the mirror direction. A large softbox dims them by spreading the reflection, which is why this photo has almost none.

Published approaches worth borrowing: Meng et al. 2015 combine path tracing of grains nearby with volumetric tracing and diffusion at larger scale, snow included [S6]. That split is the model below: explicit relief plus blurred irradiance. For glints: jittered 3-D grid of seeds, Wang and Bowles 2016, used in a shipped game [S7]; Zirr and Kaplanyan 2016 [S8]; Deliot and Belcour 2023 [S9]. Here a sparse hash is enough.

## 7. Recommended shading model

```
E_key  = key(28 deg elev, 8 deg right of 12 o'clock) * wrap(N.L, sin 20deg) * softShadow(half-size 20 deg)
AOw    = wide ambient occlusion, radius 0.06 W
fill   = AOw / (1 - 0.85*(1-AOw))              // white-wall bounce; lower 0.85 if creases exceed ~85 luma
E      = 0.78*E_key/sin(28deg) + 0.22*fill      // = 1 on the open flat field
Es     = 0.45*E + 0.30*blur(E, 0.003 W) + 0.25*blur(E, 0.010 W)
direct = 0.78*E_key/sin(28deg) / E
Es    *= 1 + 0.16*fleck*snowGrain(q)*(0.35 + 0.65*direct)
Es    *= exp(cav * clamp((h - blur(h, 0.005 W))/0.003 W, -1.5, 1.5))   // cav .2-.3, tops of lumps glow
luma   = sRGBencode(0.45 * Es);  colour = snowTint(luma)
```
0.45 puts the open field at luma 179. No specular lobe is needed. Fold highlights softly above 240: 1.8x the field is luma 232, 2.0x is 243 (the brightest bevel). The `fill` bounce term was not in the prototype; the prototype used plain AO.

Height recipe, all in `snow_noise.glsl`, rms height = 0.011 x wavelength x gain:

| layer | field | crust | R face |
|---|---|---|---|
| fBm gain at 160/80/40/20/10/5/2.5 px | 4.4 3.0 1.8 .9 .6 .45 .3 | 7.0 3.8 1.6 .7 .6 .45 .3 | 5.0 4.4 2.5 1.2 .7 .45 .3 |
| lumps (cells 46/19/8.5 px, heights .60/.45/.35) gain, coverage | .28, .50 | .50, .85 | .50, .60 |
| crumbs, density (cell 26 px, radius 2.6-8 px) | .02 | .08 | .04 |
| fibres (scales 16/9.5/6/3.8 px, weights .4/.75/1/1.35) | 3.3 | 2.6 | 3.0 |
| cavity glow | .20 | .30 | .25 |

Gains assume the 28 deg key. Shaded contrast goes with 1/tan(elevation), so for another elevation e multiply heights by tan(e)/tan(28 deg).

Fine detail must come from **brightness fibres, not from height**. Height noise at 3-10 px strong enough to reach the photo's contrast turned into wrinkles and cast shadows.

Prototype against photo, contrast ratio at 3/6/13/26/52/104 px: field 1.02 1.04 .99 1.08 .98 .94; crust 1.01 1.03 1.13 1.17 1.03 .90; R face 1.03 1.04 1.09 1.10 .97 .92. A second seed gave the same up to 26 px; crust at 104 px dropped to .53, since a 0.25 W patch holds only a few large lumps. Remaining gaps: large-scale skew is -0.3 to -0.75 (photo +0.2 to -0.15), meaning cast shadows a little too dark and too outlined, so prefer more fill to more height; and the photo's crust has crisper overlapping edges than a height field gives.

GLSL checked: compiles in WebGL2 (SwiftShader). Height agrees with numpy to 0.01 px; the grain can differ locally by up to 0.33 (rms .38) because low-precision sin/cos shifts the rotated layers by a few hundredths of a px. Not tested on a real GPU or for speed.

## Sources

Read as search results only; I did not open the papers.
- S1 [Wiscombe and Warren 1980](https://ui.adsabs.harvard.edu/abs/1980JAtS...37.2712W/abstract)
- S2 [Raisanen et al. 2015, single-scattering parameterisation](https://tc.copernicus.org/articles/9/1277/2015/tc-9-1277-2015.pdf)
- S3 [Warren et al. 2006](https://atmos.uw.edu/~sgwgroup/DC/pubs/absorptionPaper/WarrenEtAl2006.pdf)
- S4 [Libois et al. 2013](https://tc.copernicus.org/articles/7/1803/2013)
- S5 [Libois et al. 2014](https://www.cambridge.org/core/product/58196AD324BEBEEF215E686DEDFF4D14)
- S6 [Meng et al. 2015](https://cs.dartmouth.edu/~wjarosz/publications/meng15granular.html)
- S7 [Wang and Bowles 2016](https://hal.archives-ouvertes.fr/hal-01327604)
- S8 [Zirr and Kaplanyan 2016](https://research.nvidia.com/sites/default/files/pubs/2016-02_Real-time-Rendering-of/ZirrKaplanyan_MultiscaleI3D2016.pdf)
- S9 [Deliot and Belcour 2023](https://arxiv.org/pdf/2306.05051)

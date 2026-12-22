# Snow formed

A real-time WebGL 2 piece. A badge sculpted from powder snow sits on black. Turn up the heat and it melts: the snow
goes wet and grey, sags, beads of water form at its edge, run, merge, hang from the rim and drip, and the enamel logo
underneath appears. Below zero the frost grows back.

Open `index.html` in a browser. There is no build step and nothing to install.

- **Heat dial**, −20 to 100 °C. At 100 the logo is clear after about 25 seconds; at 45 it takes about a minute.
- **Hold on the snow** to melt it in one spot, like a heat gun.
- **Fresh snow** starts again.

## How it works

| File | What it does |
|---|---|
| `src/logo.js`, `src/sculpt.js` | Outlines, camera pose, and the relief data fitted to the reference photo |
| `src/shaders-snow.js` | Builds the snow relief once, then rebuilds its surface from the melt state; computes light by horizon search |
| `src/shaders-melt.js` | Melt model on a 512 × 512 grid: heat, ice, water held in the pores, run-off, settling, sliding, refreezing |
| `src/drops.js` | Drop solver on the CPU: beading on ice and enamel, pinning, running, trails, merging, hanging, pinching off |
| `src/shaders-water.js` | Turns drops into a height field; refraction, caustics, reflections |
| `src/shaders-view.js` | Final picture: scattering in snow, the glassy film on melting ice, enamel, drops |
| `src/main.js`, `src/app.js` | Runs the simulation; the dial, heat gun, clock and frame-rate control |

The physics notes and stand-alone prototypes are in `research/`.

## What is measured, fitted and chosen by eye

- **The fresh snow is fitted to the reference photo.** `src/sculpt.js` holds a 256 × 256 height map, a 512 × 512
  brightness map and an outline, all solved by rendering, comparing with the photo and correcting. The brightness map is
  in effect a low-resolution copy of the photo's shading; it fades as the surface melts. The fine grain is procedural.
- **The snow and the R are traced from that photo**, so they can differ slightly from the official mark. The enamel star
  uses the proportions of the official one.
- **The melt is a time lapse.** Energy, ice and water are tracked, but time is sped up and several coefficients were
  tuned by eye. Only 58 % of the melt water is shown as drops (28 % at the edges of the ice, 30 % beading on its face), and drops move at 0.7 of real speed because the badge
  looks larger on screen than its modelled 10 cm.
- **The research notes** quote sources read as search extracts, not full papers.

`?test` in the address renders the exact framing of the reference photo without the controls. `?surf=1024&light=512` lowers
the texture sizes.

The logo is a trademark of its owner. This is an unofficial study.

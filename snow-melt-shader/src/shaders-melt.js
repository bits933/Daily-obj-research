// Melting: heat, phase change, pore water, slumping and frost on a 512 x 512 grid.
// Model, sources and conservation tests: research/01-snow-melt.md. Differences from research/melt_update.glsl:
// rows run downwards, runoff is summed in a third target, and drops hand water back through uSoak.
//   uS0   I ice (mm water), W pore water (mm), T snow temperature (<= 0 C), A wet age 0..1
//   uS1   P plate temperature (C, -99 = no plate), R runoff (mm/s), L looseness 0..1, O distance slid (mm)
//   uStat RHO dry density, I0 pristine ice (mm water), ABS enamel absorptivity, NOI noise 0..1
const FS_MELT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
float sat(float x) { return clamp(x, 0.0, 1.0); }
uniform sampler2D uS0, uS1, uS2, uStat, uSoak;
uniform float uSoakOn;  // 1 on the first sub-step of a frame: pore water handed back by drops that touch snow
uniform float uDt;     // s        sub-step, 1/240 (use 1/120 with 2 passes)
uniform float uDx;     // mm       texel size, 120/512 = 0.234
uniform float uTair;   // degC     air temperature        } from the dial D (degC -20..100):
uniform float uRad;    // kW/m2    lamp irradiance        } D<=0: uTair=D, uRad=0
                       //            D>0: uTair=1.5*D, uRad=55*(D/100)^1.7+1.5*min(D/5,1)
uniform vec4  uGun;    // pointer heat gun: xy centre in texels, z radius mm, w kW/m2
                       //   w = 0 off, 40..90 = strong.  Also warms the air there by 4 degC per kW/m2

layout(location = 0) out vec4 o0;   // -> next uS0
layout(location = 1) out vec4 o1;   // -> next uS1
layout(location = 2) out vec4 o2;   // -> next uS2: r = runoff summed since the start, mm

const float LF = 334.0, CI = 2.1;            // kJ/kg, kJ/kg/K
const float RHOI = 917.0, RHOW = 560.0;      // kg/m3 ice, settled soaked snow
const float HC = 0.13, HB = 0.90, HE = 0.60; // kW/m2/K air, plate contact, bare rim
const float CP = 3.9, KP = 6.3, KS = 0.35;   // kJ/m2/K, mm2/s, mm2/s
const float ALBD = 0.80, ALBW = 0.42;        // broadband albedo dry / soaked
const float EXTD = 0.35, EXTW = 0.80;        // mm w.e., e-folding depth of heating light
const float CURV = 1.2, RT = 2.0;            // convex-edge gain, stencil radius mm
const float SIRR = 0.07, SSEEP = 0.80;       // irreducible sat., edge release sat.
const float KD = 8.0, KW = 30.0, DCAP = 2.6; // mm/s, mm/s, mm2/s
const float AGE = 0.30, LRATE = 0.35;        // 1/s
const float VSL = 2.0, VCR = 0.08, VLIP = 4.0; // mm/s slide, creep, edge crust
const float IJAM = 4.6, IBARE = 0.03;        // mm w.e.
const float GROW = 0.17, CHILL = 1.0;        // 1/s regrowth of frost, kW/m2/K back-side cooling below 0

float rhoS(float rho, float A) { return mix(rho, max(rho, RHOW), A); }
float capOf(float I, float rho, float A) { return I * (1000.0 / rhoS(rho, A) - 1000.0 / RHOI); }

struct Cell { float I, W, T, A, P, L, h, cap, S, K, v; bool snow, plate; };

ivec2 gSize;
ivec2 cl(ivec2 p) { return clamp(p, ivec2(0), gSize - 1); }

Cell load(ivec2 p) {
  p = cl(p);
  vec4 a = texelFetch(uS0, p, 0), b = texelFetch(uS1, p, 0), s = texelFetch(uStat, p, 0);
  Cell c;
  c.I = a.r; c.W = a.g; c.T = a.b; c.A = a.a; c.P = b.r; c.L = b.b;
  c.snow = c.I > IBARE; c.plate = c.P > -90.0;
  c.h = c.I * 1000.0 / rhoS(s.r, c.A);
  c.cap = capOf(c.I, s.r, c.A);
  c.S = sat(c.W / max(c.cap, 1e-4));
  c.K = mix(KD, KW, c.A) * mix(0.5, 1.7, s.a);
  c.v = c.plate ? VSL * c.L * smoothstep(0.12, 0.7, c.I + c.W) + VCR * c.S * c.S * c.h * c.h / 36.0
                : VLIP * smoothstep(0.25, 0.6, c.S);         // wet crust off the edge drops away
  c.v = min(c.v, 0.15 * uDx / uDt);
  return c;
}
float hAt(ivec2 p) {
  p = cl(p);
  vec4 a = texelFetch(uS0, p, 0);
  return a.r * 1000.0 / rhoS(texelFetch(uStat, p, 0).r, a.a);
}

// ice crossing the face from cell a down into cell b (uu = ice above a)
float slideFlux(float uu, Cell a, Cell b) {
  if (!a.snow) return 0.0;
  float vb = b.snow ? 0.5 * (a.v + b.v) : a.v;
  vb *= 1.0 - smoothstep(0.6 * IJAM, IJAM, b.I);
  float c = vb * uDt / uDx, den = b.I - a.I;
  float r = abs(den) > 1e-6 ? (a.I - uu) / den : 0.0;
  float phi = max(0.0, max(min(2.0 * r, 1.0), min(r, 2.0)));   // superbee keeps fronts sharp
  return c * (a.I + 0.5 * (1.0 - c) * phi * den);
}
// water percolating from a down into b
float seepFlux(Cell a, Cell b) {
  if (!a.snow) return 0.0;
  float mob = max(a.W - SIRR * a.cap, 0.0), q = uDt / uDx * a.K * a.h;
  if (b.snow) {
    float Se = sat((a.S - SIRR) / (1.0 - SIRR));
    return min(min(q * Se * Se * Se, 0.35 * mob), 0.35 * max(0.97 * b.cap - b.W, 0.0));
  }
  return min(q * 0.35 * sat((a.S - SSEEP) / (1.0 - SSEEP)), 0.4 * mob);
}
// capillary exchange, positive = from b into a
float capFlux(Cell a, Cell b, float kc) {
  if (!a.snow || !b.snow) return 0.0;
  float f = kc * min(a.cap, b.cap) * (b.S - a.S) * smoothstep(0.03, 0.25, max(a.S, b.S));
  return clamp(f, -0.07 * a.W, 0.07 * b.W);
}

void main() {
  gSize = textureSize(uS0, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  const ivec2 X = ivec2(1, 0), Y = ivec2(0, -1);      // Y points up; texture rows run down
  vec4 st = texelFetch(uStat, p, 0);
  float slid = texelFetch(uS1, p, 0).a, slidU = texelFetch(uS1, cl(p + Y), 0).a;
  Cell c = load(p), u = load(p + Y), d = load(p - Y), l = load(p - X), r = load(p + X);
  float dt = uDt, dx = uDx;

  // --- faces
  float Fi  = slideFlux(u.I, c, d);
  float FiU = slideFlux(texelFetch(uS0, cl(p + 2 * Y), 0).r, u, c);
  float Fw  = Fi * c.W / max(c.I, 1e-4), FwU = FiU * u.W / max(u.I, 1e-4);
  float Fg  = seepFlux(c, d), inG = seepFlux(u, c), seep = 0.0;
  if (!c.snow) { seep = inG; inG = 0.0; }
  float kc = min(DCAP * dt / (dx * dx), 0.11);   // above ~0.15 a pixel checkerboard grows
  float dW = capFlux(c, u, kc) + capFlux(c, d, kc) + capFlux(c, l, kc) + capFlux(c, r, kc);

  // --- transport
  float I = c.I - Fi + FiU, W = c.W - Fw + FwU - Fg + inG + dW;
  float keep = max(c.I - Fi, 0.0), tot = keep + FiU, T = c.T, A = 0.0, O = 0.0;
  if (tot > 1e-6) {
    T = (c.T * keep + u.T * FiU) / tot;
    A = (c.A * keep + u.A * FiU) / tot;
    O = (slid * keep + slidU * FiU) / tot + c.v * dt;
  }

  // --- water handed back by drops lying against the snow
  float soak = uSoakOn * texture(uSoak, (vec2(p) + .5) / vec2(gSize)).r;
  W += soak;

  // --- heat
  vec2 g = vec2(clamp(r.h - l.h, -9.0, 9.0), clamp(u.h - d.h, -9.0, 9.0)) / (2.0 * dx);
  float area = sqrt(1.0 + min(dot(g, g), 2.0));
  int k = max(1, int(RT / dx + 0.5));
  float cx = c.h - 0.25 * (hAt(p + k * Y) + hAt(p - k * Y) + hAt(p + k * X) + hAt(p - k * X));
  float expo = clamp(1.0 + CURV * cx / 6.0, 0.45, 2.2);
  float wet = 1.0 - (1.0 - 0.6 * A) * (1.0 - smoothstep(0.05, 0.6, c.S));
  float tau = exp(-I / mix(EXTD, EXTW, wet));
  vec2 dg = (vec2(p) + 0.5 - uGun.xy) * dx;
  float gun = uGun.w > 0.0 ? uGun.w * exp(-dot(dg, dg) / (uGun.z * uGun.z)) : 0.0;
  float G = uRad + gun, Ta = uTair + 4.0 * gun, cov = I / (I + 0.05);
  float qs = G * (1.0 - mix(ALBD, ALBW, wet)) * (1.0 - tau) * min(expo, 1.4)
           + HC * (Ta - T) * area * expo * (c.plate ? cov : 1.0);
  if (!c.plate) qs *= 2.2;                                   // crust hanging off the badge
  float qb = c.plate ? HB * (c.P - T) * cov : 0.0;
  float side = 0.0;                                          // melt-back at a bare rim
  if (u.plate && !u.snow) side += max(u.P, 0.0);
  if (d.plate && !d.snow) side += max(d.P, 0.0);
  if (l.plate && !l.snow) side += max(l.P, 0.0);
  if (r.plate && !r.snow) side += max(r.P, 0.0);
  float qe = HE * side * min(c.h, 2.5) / dx * 0.25 * cov;
  if (c.snow) {
    float lapT = (u.snow ? u.T - c.T : 0.0) + (d.snow ? d.T - c.T : 0.0)
               + (l.snow ? l.T - c.T : 0.0) + (r.snow ? r.T - c.T : 0.0);
    T += min(KS * dt / (dx * dx), 0.2) * lapT;
  }
  float E = CI * I * T + dt * (qs + qb + qe);                // column enthalpy, kJ/m2
  float m = clamp(E / LF, -W, I);                            // >0 melts, <0 refreezes
  I -= m; W += m; E -= m * LF;
  float left = max(E, 0.0);
  T = I > 1e-4 ? clamp(min(E, 0.0) / (CI * max(I, 0.02)), -40.0, 0.0) : min(Ta, 0.0);

  // --- plate
  float P = c.P;
  if (c.plate) {
    float a1 = (u.plate ? u.P - P : 0.0) + (d.plate ? d.P - P : 0.0)
             + (l.plate ? l.P - P : 0.0) + (r.plate ? r.P - P : 0.0);
    vec4 q2 = vec4(texelFetch(uS1, cl(p + 2 * Y), 0).r, texelFetch(uS1, cl(p - 2 * Y), 0).r,
                   texelFetch(uS1, cl(p + 2 * X), 0).r, texelFetch(uS1, cl(p - 2 * X), 0).r);
    float a2 = dot(mix(vec4(0.0), q2 - P, greaterThan(q2, vec4(-90.0))), vec4(1.0));
    float lap = (0.04 * a1 + 0.11 * a2) * min(1.0, KP * dt / (0.48 * dx * dx));
    float qp = G * tau * st.b + HC * (Ta - P) * (1.0 - cov) * 0.6 - qb
             + (uTair < 0.0 ? CHILL * (uTair - P) : 0.0);
    P = clamp(P + lap + (dt * qp + left) / CP, -40.0, 95.0);
  }

  // --- frost regrowth: starts in patches, spreads from snow to bare neighbours, and settles into the original relief.
  // (Letting the tips grow faster, as in the prototype, is truer to real frost but folds the surface into a maze.)
  if (Ta < 0.0 && st.g > IBARE && (!c.plate || P < 0.0)) {
    float nbr = 0.25 * (u.I + d.I + l.I + r.I);
    float cold = sat(-(c.plate ? min(P, T) : T) / 12.0);
    float site = max(sat(nbr / 0.10), c.plate ? max(smoothstep(0.62, 0.80, st.a), 0.08) : 0.0);
    float f = GROW * cold * (st.g - I + 0.02) * mix(0.7, 1.3, st.a) * dt;
    f = f > 0.0 ? f * site : f;                      // heaps that slid down wear back
    float back = 1.0 - 0.16 * cold * dt;
    A *= back * I / max(I + max(f, 0.0), 1e-6); O *= back;
    I = max(I + f, 0.0);
  }

  // --- wet ageing and basal looseness
  float S2 = sat(W / max(capOf(I, st.r, A), 1e-4));
  A = sat(A + dt * AGE * smoothstep(0.02, 0.5, S2) * (1.0 - A));
  float L = 0.0;
  if (I > IBARE && P > 0.0) {
    float lapL = c.snow ? (u.snow ? u.L - c.L : 0.0) + (d.snow ? d.L - c.L : 0.0)
                        + (l.snow ? l.L - c.L : 0.0) + (r.snow ? r.L - c.L : 0.0) : 0.0;
    float tgt = smoothstep(4.0, 18.0, c.P) * smoothstep(0.30, 0.75, S2);
    L = sat(c.L + 0.2 * lapL + dt * (Ta > 0.0 ? LRATE * (tgt - c.L) : -2.0 * c.L));
  }

  // --- whatever no longer fits, or is no longer snow, leaves as free water
  float dump;
  bool melting = Ta >= 0.0 || P > 0.0;
  if ((melting && I < (c.plate ? IBARE : 0.25)) || (!c.plate && !c.snow && FiU > 0.0)) {
    dump = I + W; I = 0.0; W = 0.0; A = 0.0; O = 0.0;
  } else {
    dump = max(W - capOf(I, st.r, A), 0.0); W -= dump;
  }

  o0 = vec4(I, W, T, A);
  o1 = vec4(P, (seep + dump) / dt, L, O);
  o2 = vec4(texelFetch(uS2, p, 0).r + seep + dump, 0.0, 0.0, 1.0);
}`;

// Starting state from the relief: more ice where the snow is thick, looser or denser in patches.
const FS_STAT = GLSL_COMMON + GLSL_SHAPES + `
uniform sampler2D uDry, uSdf, uSdf2; out vec4 o;
void main(){
  vec2 p=toMm(vUv); vec4 d=textureLod(uDry,vUv,2.), s=texture(uSdf,vUv); s.yz=texture(uSdf2,vUv).gb;
  float n1=fbm(p*.11+3.7,3)+.5, n2=fbm(p*.34+21.,3)+.5;
  float rho=mix(230.,470.,sat(.5+1.5*(n1-.5)+.5*(n2-.5)));
  float T0=max(d.r+TB,0.);
  bool plate=sdPlate(p)<0.||length(p-uMark.xy)<uMark.z-.1;
  float black=max(step(min(s.x,s.y),0.)*step(0.,s.z), step(0.,sdPlate(p)+4.4));
  o=vec4(rho, T0*rho/1000., plate?mix(.55,.95,black):0., n2);
}`;
const FS_MELT_INIT = GLSL_COMMON + `
uniform sampler2D uStat; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c;
void main(){ vec4 s=texelFetch(uStat,ivec2(gl_FragCoord.xy),0); a=vec4(s.g<.03?0.:s.g,0.,-4.,0.); b=vec4(s.b>0.?-4.:-99.,0.,0.,0.); c=vec4(0.); }`;
// What the renderer needs, filterable: r settled thickness (mm), g saturation of the pores, b wet age, a distance slid (mm)
const FS_MELT_OUT = GLSL_COMMON + `
uniform sampler2D uStat, uS0, uS1; out vec4 o;
void main(){ ivec2 i=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(uStat,i,0), a=texelFetch(uS0,i,0), b=texelFetch(uS1,i,0);
  float rs=mix(s.r,max(s.r,560.),a.a), cap=a.r*(1000./rs-1000./917.);
  // The surface melts first: a thin film of water lies on it long before the pores fill, and is gone when it freezes.
  float film=smoothstep(.01,.13,(s.g-a.r)/max(s.g,.05))*smoothstep(-1.2,-.1,a.b)*step(.03,a.r);
  o=vec4(a.r*1000./rs, max(sat(a.g/max(cap,1e-3)), film), a.a, b.a); }`;
// Coarse copy for the drop solver: r runoff so far (mm3 per cell), g mean ice (mm water), b plate temperature, a snow cover 0..1
const FS_GATHER = GLSL_COMMON + `
uniform sampler2D uS0, uS1, uS2; out vec4 o;
void main(){ int k=textureSize(uS0,0).x/128; ivec2 q=ivec2(gl_FragCoord.xy)*k; vec4 s=vec4(0.);
  for(int j=0;j<k;j++) for(int i=0;i<k;i++){ ivec2 t=q+ivec2(i,j); float I=texelFetch(uS0,t,0).r; s+=vec4(texelFetch(uS2,t,0).r,I,texelFetch(uS1,t,0).r,step(.03,I)); }
  float dx=DOMAIN/float(textureSize(uS0,0).x); o=vec4(s.r*dx*dx, s.gba/float(k*k)); }`;

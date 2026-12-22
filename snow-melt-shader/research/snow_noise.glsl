// snow_noise.glsl : procedural snow, GLSL ES 3.00 (WebGL2). Twin of snow_patch.py, same integer hash.
// UNITS: every length below is in px = 0.001 badge widths. If your badge is 1 wide: q = p * 1000., height / 1000.
// COST: snowHeight ~ 7 octaves + 36 cells, snowGrain ~ 12 noise calls. The snow is static, so bake
// height and grain once into an RG16F texture (>= 2048 px across the badge) and sample that while marching.

uvec3 snPcg(uvec3 v){
  v = v*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return v;
}
vec3 snHash(vec2 c, int seed){ return vec3(snPcg(uvec3(ivec3(ivec2(c), seed)))) * (1.0/4294967296.0); }

float snG(vec2 i, vec2 f, vec2 o, int s){ float t = 6.2831853*snHash(i+o, s).x; return dot(vec2(cos(t), sin(t)), f-o); }
// gradient noise, rms ~1
float snNoise(vec2 x, int s){
  vec2 i = floor(x), f = x-i, u = f*f*f*(f*(f*6.0-15.0)+10.0);
  return 4.0*mix(mix(snG(i,f,vec2(0,0),s), snG(i,f,vec2(1,0),s), u.x),
                 mix(snG(i,f,vec2(0,1),s), snG(i,f,vec2(1,1),s), u.x), u.y);
}
float snSmax(float a, float b, float k){ float h = max(k-abs(a-b), 0.0)/k; return max(a,b) + h*h*k*0.25; }

// packed rounded lumps (cauliflower crust). cell px, cover 0..1, soft = crease softness in cells
float snLumps(vec2 x, float cell, float cover, int s, float soft){
  vec2 i = floor(x/cell); float h = 0.0;
  for(int b=-1;b<=1;b++) for(int a=-1;a<=1;a++){
    vec2 c = i + vec2(a,b); vec3 r0 = snHash(c, s); float d = snHash(c, s+1).x;
    float r = cell*(0.35 + 0.40*d*d);
    float q = length(x-(c+r0.xy)*cell)/r;
    float cap = r0.z < cover ? r*0.55*(1.0-q*q) : 0.0;
    h = snSmax(h, max(cap,0.0), soft*cell);
  }
  return h;
}
// loose crumbs: near-spheres lying on the surface, radius .10-.32 cell, mostly small
float snCrumbs(vec2 x, float cell, float cover, int s){
  vec2 w = x + vec2(snNoise(x/7.0, s+7), snNoise(x/7.0, s+8)), i = floor(x/cell); float h = 0.0;
  for(int b=-1;b<=1;b++) for(int a=-1;a<=1;a++){
    vec2 c = i + vec2(a,b); vec3 r0 = snHash(c, s); float d = snHash(c, s+1).x;
    if(r0.z >= cover) continue;
    float r = cell*(0.10 + 0.22*d*d*d); vec2 v = w-(c+r0.xy)*cell;
    h = max(h, r*1.25*sqrt(max(1.0-dot(v,v)/(r*r), 0.0)));
  }
  return h;
}

// ---- parameter sets: blend between them with your region masks (see 04-snow-optics.md, table of regions) ----
struct SnowP { float o[7]; float lumpGain, lumpCover, crumb, fleck, cav; };
// tuned for a key 28 deg above the badge plane. For another elevation e multiply o[] and lumpGain by tan(e)/tan(28 deg).
SnowP snField(){ return SnowP(float[7](4.4,3.0,1.8,0.9,0.6,0.45,0.3), 0.28,0.50,0.02,3.3,0.20); }   // fine packed powder
SnowP snCrust(){ return SnowP(float[7](7.0,3.8,1.6,0.7,0.6,0.45,0.3), 0.50,0.85,0.08,2.6,0.30); }   // clumpy crust
SnowP snRtop (){ return SnowP(float[7](5.0,4.4,2.5,1.2,0.7,0.45,0.3), 0.50,0.60,0.04,3.0,0.25); }   // letter faces
SnowP snMix(SnowP a, SnowP b, float t){
  SnowP r; for(int i=0;i<7;i++) r.o[i] = mix(a.o[i], b.o[i], t);
  r.lumpGain = mix(a.lumpGain,b.lumpGain,t); r.lumpCover = mix(a.lumpCover,b.lumpCover,t);
  r.crumb = mix(a.crumb,b.crumb,t); r.fleck = mix(a.fleck,b.fleck,t); r.cav = mix(a.cav,b.cav,t); return r;
}

// height in px, add to the relief
float snowHeight(vec2 x, SnowP p, int s){
  vec2 y = x + 3.0*vec2(snNoise(x/23.0, s+90), snNoise(x/23.0, s+91));
  float h = 0.0, l = 160.0;
  for(int k=0;k<7;k++){                         // rms height = 0.011 * wavelength * gain
    float t = 0.7*float(k), c = cos(t), n = sin(t);
    vec2 u = vec2(c*y.x+n*y.y, -n*y.x+c*y.y);
    h += 0.011*l*p.o[k]*snNoise(u/l + vec2(17.3,-9.1)*float(k), s+k); l *= 0.5;
  }
  float patch_ = smoothstep(-0.6, 0.8, snNoise(x/95.0, s+40) + 2.0*(p.lumpCover-0.5));
  h += p.lumpGain*patch_*(0.60*snLumps(y, 46.0, 0.70, s+20, 0.12)
                        + 0.45*snLumps(y, 19.0, 0.75, s+22, 0.10)
                        + 0.35*snLumps(y,  8.5, 0.80, s+24, 0.10));
  return h + 0.8*snCrumbs(x, 26.0, p.crumb*2.2*patch_, s+30);
}

// one layer of short curly bright fibres, 0..1
float snWisp(vec2 x, float l, int s){
  vec2 w = x + 0.45*l*vec2(snNoise(x/(1.4*l), s), snNoise(x/(1.4*l), s+1));
  float n = snNoise(w/l, s+2)/0.26, m = snNoise(x/(0.9*l) + vec2(5.2,-3.7), s+3);
  return smoothstep(-0.9, 1.3, m)/(1.0 + n*n);
}
// brightness grain, mean ~0. Use: E *= 1. + 0.16*p.fleck*snowGrain(x,s)*(0.35 + 0.65*directShare)
float snowGrain(vec2 x, int s){
  const float L[4] = float[4](16.0, 9.5, 6.0, 3.8), W[4] = float[4](0.40, 0.75, 1.0, 1.35);
  float f = 0.0;
  for(int i=0;i<4;i++){
    float t = 1.1*float(i), c = cos(t), n = sin(t);
    f += W[i]*(snWisp(vec2(c*x.x+n*x.y + 31.0*float(i), c*x.y-n*x.x), L[i], s+60+5*i) - 0.12);
  }
  f *= 1.0 + 0.2*snNoise(x/60.0, s+85);
  vec3 r = snHash(floor(x/2.6), s+80); vec2 q = fract(x/2.6)-0.5;               // rare tiny specks
  return f + (r.x < 0.035 ? 1.6*r.z*r.z*exp(-12.0*dot(q,q)) : 0.0);
}

// final grade: neutral encoded luma 0..1 -> the photo's cool tint (max error 1/255)
vec3 snowTint(float l){
  vec4 p = l*vec4(1.0, l, l*l, l*l*l);
  return clamp(l + vec3(dot(p, vec4( 0.0465,-0.2612, 0.2907,-0.0835)),
                        dot(p, vec4(-0.0040, 0.0159,-0.0229, 0.0108)),
                        dot(p, vec4(-0.0971, 0.6118,-0.6303, 0.1393))), 0.0, 1.0);
}

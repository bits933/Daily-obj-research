// Snow: distance fields, procedural bake, relief composition, object-space lighting.
// Every object-space texture covers the same 120 x 120 mm square, badge centred, y down.
const GLSL_COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv;
const float DOMAIN = 120.0;
const float BACK = -15.0;           // mm, rear face of the block
const float ZB = 6.0, TB = 5.0;     // heights and thicknesses are stored minus these, where half floats are finest
vec2 toUv(vec2 mm){ return mm/DOMAIN + .5; }
vec2 toMm(vec2 uv){ return (uv-.5)*DOMAIN; }
float sat(float x){ return clamp(x,0.,1.); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
const mat2 ROT = mat2(.8,.6,-.6,.8);
float fbm(vec2 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ s+=a*(vnoise(p)-.5); p=ROT*p*2.03+17.1; a*=.5; } return s; }
float sdBox(vec2 p, vec2 h, float r){ vec2 q=abs(p)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float smax(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return max(a,b)+h*h*k*.25; }
float smin(float a,float b,float k){ return -smax(-a,-b,k); }
// Cubic B-spline sampling of a mip level: a cheap, smooth, wide blur.
vec4 bspline(sampler2D t, vec2 uv, float lod){
  vec2 sz=vec2(textureSize(t,int(lod))); vec2 x=uv*sz-.5, f=fract(x); x-=f;
  vec2 f2=f*f,f3=f2*f; vec2 w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3;
  vec2 g0=w0+w1,g1=w2+w3, h0=(w1/g0-.5+x)/sz, h1=(w3/g1+1.5+x)/sz;
  return (textureLod(t,h0,lod)*g0.x+textureLod(t,vec2(h1.x,h0.y),lod)*g1.x)*g0.y+(textureLod(t,vec2(h0.x,h1.y),lod)*g0.x+textureLod(t,h1,lod)*g1.x)*g1.y;
}
`;

// Outline of the block of snow and of the enamel plate beneath it.
const GLSL_SHAPES = `
const vec2 SNOW_HALF = vec2(52.0,52.9); const float SNOW_R = 25.0;
const vec2 PLATE_HALF = vec2(48.8,49.7); const float PLATE_R = 22.3;
const vec2 BLOCK_C = vec2(0.,-.9);                                                    // centre of the block
const vec2 WELL_C = vec2(.8,-2.5), WELL_HALF = vec2(45.1,41.9); const float WELL_R = 17.; // the recessed field
uniform vec3 uMark; // registered mark: x, y, radius
float sdSnow(vec2 p){ return sdBox(p-BLOCK_C,SNOW_HALF,SNOW_R); }
float sdPlate(vec2 p){ return sdBox(p-BLOCK_C,PLATE_HALF,PLATE_R); }
float sdWell(vec2 p){ return sdBox(p-WELL_C,WELL_HALF,WELL_R); }

// Smooth step-up across an edge: 1 well inside (d<0), 0 outside.
float plateau(float d, float w){ return smoothstep(w, -w, d); }
// Quarter-round shoulder: 0 at the foot, 1 at depth w, rounded at the top.
float shoulder(float x){ x=sat(x); return sqrt(x*(2.-x)); }

// Height of the dry snow surface before noise.
// s = signed distances: letter, star outer, star inner, mark glyph. n = clump displacement, mm.
float snowMacro(vec2 p, vec4 s, float mid, float lateral, float n){
  float d = sdSnow(p) - lateral;
  float field = 5.0;
  // Border: a berm that rises from the field and rolls over into the outer wall.
  float w = sdWell(p) - .7*n;
  float berm = smoothstep(-.6, 3.6, w); berm = mix(berm, shoulder((w+.4)/5.), .5);
  float z = field + 4.7*berm;
  // Letter: flat top with rounded shoulders.
  float L = s.x - .3 - .25*n;
  z = smax(z, field + 4.7*mix(smoothstep(.12,-.75,L), shoulder(-L/1.3), .4), .35);
  // Star: a fat tube along the outline (mid = distance to its centreline), with a shallow basin inside.
  float u = 1.-(abs(mid) - .3*n)/2.15;
  float ridge = 4.2*mix(smoothstep(-.02,.7,u), shoulder(u*1.25), .55);
  float basin = 1.9*smoothstep(.3,-3.2,mid);
  z = smax(z, field + smax(ridge, basin, .7), .4);
  // Roll-over at the outer edge: a quarter ellipse, then a steep wall down to the back.
  float R = 5.0, t = sat((d+R)/R);
  z -= (1.-sqrt(max(1.-t*t,0.)))*(z+3.0);
  if(d>-.7) z = min(z, mix(z, BACK, sat((d+.7)/.9)));
  if(d>.2) z = BACK-4.;
  // Registered mark: a ring and a letter, free-standing.
  vec2 q = p-uMark.xy; float r=length(q);
  float dm = r-uMark.z-.08*n;
  if(dm<.25){
    float ring = 2.3*pow(sat(1.-pow(abs(r-(uMark.z-.88))/.95,2.6)),.5);
    float glyph = 2.1*plateau(s.w-.12, .42);
    float zm = .3 + max(ring, glyph);
    zm = mix(zm, -2.5, smoothstep(-.15,.2,dm));
    z = max(z, zm);
  }
  return z;
}

// Enamel sign: domed edge, the black parts stand very slightly proud.
float plateHeight(vec2 p, vec4 s){
  float d = sdPlate(p);
  float z = BACK-4.;
  if(d<0.){
    float R=3.2, t=sat((d+R)/R);
    z = -(1.-sqrt(max(1.-t*t,0.)))*R*1.5;
    if(d>-.25) z = mix(z, -12.5, smoothstep(-.25,-.02,d));
    float black = max(plateau(s.x,.16), max(plateau(s.y,.16)-plateau(s.z,.16), plateau(-(d+4.4),.16)));
    z += .38*black;
  }
  vec2 q = p-uMark.xy; float r=length(q)-uMark.z+.25;
  if(r<0.) z = max(z, mix(-1.0,-1.7, smoothstep(-.4,0.,r)));
  return z;
}
`;

const FS_SDF = GLSL_COMMON + `
uniform sampler2D uSeg; uniform int uCount[9]; // letter, bowl, star outer, star inner, mark glyph, its bowl, star ridge, printed star outer and inner
layout(location=0) out vec4 o; layout(location=1) out vec4 o1;
float poly(vec2 p, int from, int n){
  float d=1e9, s=1.;
  for(int i=0;i<n;i++){
    vec4 e=texelFetch(uSeg,ivec2((from+i)%256,(from+i)/256),0); vec2 a=e.xy,b=e.zw;
    vec2 ba=b-a, pa=p-a; vec2 q=pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=min(d,dot(q,q));
    bvec3 c=bvec3(p.y>=a.y,p.y<b.y,ba.x*pa.y>ba.y*pa.x); if(all(c)||all(not(c))) s=-s;
  }
  return s*sqrt(d);
}
void main(){
  vec2 p=toMm(vUv); int k=0; float d[9];
  for(int j=0;j<9;j++){ d[j]=poly(p,k,uCount[j]); k+=uCount[j]; }
  o=vec4(max(d[0],-d[1]), d[2], d[3], max(d[4],-d[5]));
  o1=vec4(d[6],d[7],d[8],1.);
}`;

// Noise measured against the reference photograph (research/04-snow-optics.md). Lengths in reference px.
const GLSL_SNOW = `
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

// ---- parameter sets: blend between them with your region masks (see 04-snow-optics.md, table of regions) ----
struct SnowP { float o[7]; float lumpGain, lumpCover, crumb, fleck, cav; };
SnowP snField(){ return SnowP(float[7](2.6,2.6,2.0,1.2,1.0,0.9,0.6), 0.35,0.40,0.012,2.7,0.20); }   // fine packed powder
SnowP snCrust(){ return SnowP(float[7](3.5,3.4,2.6,1.6,1.3,1.1,0.8), 1.15,0.90,0.05,2.3,0.30); }   // clumpy crust
SnowP snRtop (){ return SnowP(float[7](3.0,4.2,3.6,2.4,1.4,1.0,0.7), 0.90,0.60,0.02,2.6,0.25); }   // letter faces
SnowP snMix(SnowP a, SnowP b, float t){
  SnowP r; for(int i=0;i<7;i++) r.o[i] = mix(a.o[i], b.o[i], t);
  r.lumpGain = mix(a.lumpGain,b.lumpGain,t); r.lumpCover = mix(a.lumpCover,b.lumpCover,t);
  r.crumb = mix(a.crumb,b.crumb,t); r.fleck = mix(a.fleck,b.fleck,t); r.cav = mix(a.cav,b.cav,t); return r;
}

// height in reference px. x: broad undulation and lumps, y: fine relief below about 1 mm
vec2 snowHeight(vec2 x, SnowP p, int s){
  vec2 y = x + 3.0*vec2(snNoise(x/23.0, s+90), snNoise(x/23.0, s+91));
  float h = 0.0, f = 0.0, l = 160.0;
  for(int k=0;k<7;k++){                         // rms height = 0.011 * wavelength * gain
    float t = 0.7*float(k), c = cos(t), n = sin(t);
    vec2 u = vec2(c*y.x+n*y.y, -n*y.x+c*y.y);
    float a = 0.011*l*p.o[k]*snNoise(u/l + vec2(17.3,-9.1)*float(k), s+k);
    if(k<4) h += a; else f += a;
    l *= 0.5;
  }
  float patch_ = smoothstep(-0.6, 0.8, snNoise(x/95.0, s+40) + 2.0*(p.lumpCover-0.5));
  h += p.lumpGain*patch_*(0.26*snLumps(y, 46.0, 0.70, s+20, 0.12) + 0.32*snLumps(y, 21.0, 0.80, s+22, 0.10));
  f += p.lumpGain*patch_*(0.36*snLumps(y, 10.0, 0.85, s+24, 0.10) + 0.36*snLumps(y, 5.2, 0.85, s+26, 0.10));
  return vec2(h, f);
}
// one layer of short curly bright fibres, 0..1
float snWisp(vec2 x, float l, int s){
  vec2 w = x + 0.45*l*vec2(snNoise(x/(1.4*l), s), snNoise(x/(1.4*l), s+1));
  float n = snNoise(w/l, s+2)/0.26, m = snNoise(x/(0.9*l) + vec2(5.2,-3.7), s+3);
  return smoothstep(-0.9, 1.3, m)/(1.0 + n*n);
}
// brightness grain, mean ~0. Use: E *= 1. + 0.16*p.fleck*snowGrain(x,s)*(0.35 + 0.65*directShare)
float snowGrain(vec2 x, int s){
  const float L[4] = float[4](16.0, 9.5, 6.0, 3.8), W[4] = float[4](0.55, 0.95, 1.05, 0.80);
  float f = 0.0;
  for(int i=0;i<4;i++){
    float t = 1.1*float(i), c = cos(t), n = sin(t);
    f += W[i]*(snWisp(vec2(c*x.x+n*x.y + 31.0*float(i), c*x.y-n*x.x), L[i], s+60+5*i) - 0.12);
  }
  f = f*.62 + .20*snNoise(x/9., s+88) + .20*snNoise(x/5., s+89); // softer blotches between the fibres
  f *= 1.0 + 0.2*snNoise(x/60.0, s+85);
  vec3 r = snHash(floor(x/2.6), s+80); vec2 q = fract(x/2.6)-0.5;               // rare tiny specks
  return f + (r.x < 0.035 ? 1.6*r.z*r.z*exp(-12.0*dot(q,q)) : 0.0);
}

`;

// One-off bake of the snow's surface character.
// o0: r slush grains (mm), g clumps and undulation (mm), b fine relief (mm), a fibre brightness
// o1: r packing density 0..1, g crust 0..1, b sideways bulge of the outline (mm)
const FS_BAKE = GLSL_COMMON.replace('in vec2 vUv;', 'precision highp usampler2D; in vec2 vUv;') + GLSL_SHAPES + GLSL_SNOW + `
uniform sampler2D uSdf; uniform vec4 uDrift[24]; uniform vec2 uDriftA[24]; uniform int uDrifts; uniform int uSeed;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
const float PX = 9.444; // reference px per mm
void main(){
  vec2 p=toMm(vUv), x=p*PX; vec4 s=texture(uSdf,vUv);
  vec2 w1=vec2(snNoise(p*.21,uSeed+300),snNoise(p*.21,uSeed+301)), w2=vec2(snNoise(p*.9,uSeed+302),snNoise(p*.9,uSeed+303)), w3=vec2(snNoise(p*2.6,uSeed+304),snNoise(p*2.6,uSeed+305));
  float dbox=sdSnow(p), rim=smoothstep(-.5,3.,sdWell(p)), onLetter=plateau(min(s.x,s.y),.6);
  // Crusted zones: broad noise plus placed drifts.
  float crust=.8*smoothstep(.0,.9,snNoise(p*.055+4.2,uSeed+310)+.4*snNoise(p*.17,uSeed+311));
  for(int i=0;i<uDrifts;i++){
    vec2 q=p-uDrift[i].xy+w1*2.2+w2*.5; float a=uDriftA[i].x; q=mat2(cos(a),-sin(a),sin(a),cos(a))*q; q/=uDrift[i].zw;
    float g=exp(-dot(q,q)*1.2); if(uDriftA[i].y>0.) crust=max(crust,g*1.1); else crust*=1.-.8*g;
  }
  crust=sat(max(crust, rim*.8));
  SnowP sp=snMix(snMix(snField(),snRtop(),onLetter),snCrust(),crust);
  vec2 hh=snowHeight(x,sp,uSeed)/PX;
  float clump=hh.x-.18*crust, fine=hh.y;
  float bright=snowGrain(x,uSeed)*sp.fleck;
  // Small bumps of the outline.
  float side=.030*snLumps(x+40.,52.,.8,uSeed+330,.2)+.045*snLumps(x+9.,24.,.8,uSeed+331,.15)+.05*snLumps(x,11.,.8,uSeed+332,.12)-.42+.16*snNoise(p*.13,uSeed+333);
  float dens=.5+.22*snNoise(p*.12,uSeed+320)+.12*snNoise(p*.4,uSeed+321)+.08*snNoise(p*1.3,uSeed+322);
  // Slush: old wet snow is a pile of rounded grains, one to two millimetres across.
  float slush=(.95*snLumps(x+71.,14.,.96,uSeed+340,.10)+.55*snLumps(x+13.,7.,.9,uSeed+343,.12))/PX;
  o0=vec4(slush, clump, fine, bright); o1=vec4(sat(dens), crust, side, 0.);
}`;

// The untouched relief, computed once.
// r: snow thickness - TB, g: grain height, b: what the snow rests on (mm), a: 1 enamel behind, .5 overhang, 0 nothing
const FS_DRY = GLSL_COMMON + GLSL_SHAPES + `
uniform sampler2D uSdf, uSdf2, uBake, uBake2, uSculpt, uEdge;
out vec4 o;
void main(){
  vec2 p=toMm(vUv); vec4 s=texture(uSdf,vUv), b=texture(uBake,vUv), b2=texture(uBake2,vUv);
  float lateral=texture(uEdge,vec2(atan(p.y-BLOCK_C.y,p.x-BLOCK_C.x)/6.2831853+.5,.5)).r+.35*clamp(b2.b,-1.,1.);
  vec4 soft4=bspline(uSdf,vUv,2.); // rounded corners: snow cannot hold a sharp point
  float mid=bspline(uSdf2,vUv,1.5).r;
  float z=snowMacro(p,vec4(soft4.xyz,s.w),mid,lateral,clamp(b2.b+.3*b.g,-1.,1.2));
  if(z>BACK+.5) z+=smoothstep(-14.,-2.,z)*(min(b.g,2.2)*.4 + bspline(uSculpt,vUv,0.).r*step(.6,length(p-uMark.xy)-uMark.z)); // clumps, and drifts fitted to the reference
  vec2 star=texture(uSdf2,vUv).gb; float pz=plateHeight(p,vec4(max(s.x,-star.y),star,s.w)); // the leg of the R ends at the white star
  if(pz>BACK-1.) o=vec4(max(z-pz,0.)-TB,b.b,pz,1.);
  else if(z<BACK) o=vec4(-TB,0.,BACK-6.,0.);
  else { float T=min(z-BACK,9.); o=vec4(T-TB,b.b,z-T,.5); }
}`;

// Current surface = what the snow rests on + settled thickness from the melt grid + fine relief carried along by the snow.
// o0: r smooth height - ZB, g grain height (kept apart so half floats hold it), b: snow thickness (0 = bare), a: saturation of the pores
// o1: r how much of the original surface is left, g wet age, b distance slid / 16 mm, a as uDry.a
const FS_COMPOSE = GLSL_COMMON + GLSL_SHAPES + `
uniform sampler2D uDry, uMelt, uBake;
layout(location=0) out vec4 o; layout(location=1) out vec4 o1;
void main(){
  vec4 m=bspline(uMelt,vUv,0.), here=texture(uDry,vUv);
  vec2 us=vUv-vec2(0.,m.a/DOMAIN);                          // snow that slid down brings its own texture
  vec4 d=texture(uDry,us); float T0=d.r+TB, Ts=bspline(uDry,us,2.).r+TB;
  float left=m.r/max(Ts,.05), e=max(Ts-m.r,0.);
  float T=m.r+(T0-Ts)*mix(1.,.3,m.b)*smoothstep(0.,.5,left);
  float slush=texture(uBake,us).r-.30;                      // grains round off and stand out as the snow gets old and wet
  float grain=d.g*mix(1.,.42,m.b)*(1.-.40*smoothstep(.1,.7,m.g)) + slush*smoothstep(.05,.6,m.b)*.55;
  // The sheer side wall of the badge belongs to the same piece of snow: over it the two surfaces blend (w), or a thin fin stands up at the seam.
  vec2 p=toMm(vUv); float sd=sdPlate(p), b0=here.b, Tin=T, gin=grain, w=here.a>=.75&&sd<.6?smoothstep(-1.1,-.45,sd):0.;
  if((here.a<.75&&here.a>.25)||w>0.){                               // the overhang has no enamel behind it: it wears back from the outside
    // How far it still reaches follows from the snow left on the rim right beside it, so the edge recedes as one line.
    vec2 nn=normalize(vec2(sdPlate(p+vec2(.5,0))-sdPlate(p-vec2(.5,0)),sdPlate(p+vec2(0,.5))-sdPlate(p-vec2(0,.5)))+1e-5);
    float f=0.; for(int i=0;i<3;i++){ vec2 q=toUv(p-nn*(sd+.8+1.1*float(i))); f+=min(bspline(uMelt,q,0.).r/max(bspline(uDry,q,3.).r+TB,.05),1.)/3.; }
    float reach=mix(5.2*pow(f,2.2)-.5+1.6*(textureLod(uBake,vUv,4.6).r-.30)*sqrt(f),9.,smoothstep(.90,.985,f)); reach-=1.4*smoothstep(.36,.12,f); float lip=sat(1.-(reach-sd)/1.6); // once the rim is nearly bare nothing clings to the side wall
    // Its fine relief goes first, so that no loose slivers stand up along the outline.
    float gone=smoothstep(.01,.12,1.-f), top=mix(here.b+here.r+TB,bspline(uDry,vUv,3.).b+bspline(uDry,vUv,3.).r+TB-.4,gone);
    T=top-BACK-10.*(1.-f)-3.*(1.-sqrt(1.-lip*lip)); T*=smoothstep(0.,.55,reach-sd)*mix(1.,smoothstep(.25,.44,bspline(uDry,vUv,3.).a),gone); if(sd>reach||top<BACK+1.5*gone) T=0.; // tapered, or a sheer edge shows the steps of the grid
    here.b=BACK; grain*=1.-.8*gone;
  }
  float So=BACK+T; if(w>0.){ T=Tin; here.b=b0; grain=mix(gin,grain,w); }
  if(here.a<.25||(here.a>=.75&&m.r<.05)) T=0.;
  float base=mix(here.b,min(bspline(uDry,vUv,2.5).b,here.b+T*.9),smoothstep(.3,1.,T)*smoothstep(.2,1.4,e)*step(.99,here.a)); // settling snow bridges the steps of the enamel
  if(w>0.){ T=mix(T>0.?base+T:b0,max(So,b0),w)-b0; base=b0; }
  bool bare=T<=0.||T+grain<=.02;
  if(here.a<.75&&bare) o=vec4(BACK-6.-ZB,0.,0.,0.);
  else if(bare) o=vec4(here.b-ZB,0.,0.,m.g);
  else o=vec4(base+T-ZB,grain,T,m.g);
  o1=vec4(exp(-e*.32)*(1.-.6*m.b),m.b,sat(m.a/16.),here.a);
}`;

// Object-space irradiance: horizon search in many directions against a studio light rig.
// r: irradiance, g: its square, b: visibility towards the softbox, a: surface area (all premultiplied by it)
const FS_LIGHT = GLSL_COMMON + `
uniform sampler2D uH; uniform vec2 uTexel; uniform vec4 uKey; uniform vec2 uKeyEl; uniform float uFill; uniform float uFrame;
out vec4 o;
float H(vec2 uv,float l){ vec2 h=textureLod(uH,uv,l).rg; return max(h.r+ZB,BACK-2.)+h.g; }
void main(){
  vec4 c=textureLod(uH,vUv,1.); float h0=H(vUv,1.);
  if(c.r+ZB<BACK){ o=vec4(0.); return; }
  float e=.36/DOMAIN;
  vec3 n=normalize(vec3(H(vUv-vec2(e,0),1.6)-H(vUv+vec2(e,0),1.6), H(vUv-vec2(0,e),1.6)-H(vUv+vec2(0,e),1.6), .72));
  const int AZ=16, ST=8;
  float E=0., sky=0., vis=0., visW=0.;
  float j=hash12(gl_FragCoord.xy)*.6;
  for(int a=0;a<AZ;a++){
    float th=6.2831853*(float(a)+.5)/float(AZ); vec2 d=vec2(cos(th),sin(th));
    float tn=-9.;
    for(int k=0;k<ST;k++){
      float t=.34*pow(1.78,float(k)+j);                      // 0.3 .. 25 mm
      float hh=H(vUv+d*t/DOMAIN, clamp(log2(t*2.2),0.,5.));
      tn=max(tn,(hh-h0)/t);
    }
    float hz=atan(tn);                                       // horizon elevation
    // Cosine-weighted sky above the horizon.
    float sn=sat(sin(max(hz,0.))); float open=1.-sn*sn;
    sky+=open;
    // Softbox: gaussian in azimuth, a band in elevation.
    float az=dot(d,uKey.xy); float wa=exp((az-1.)*uKey.z);
    for(int k=0;k<5;k++){
      float el=mix(uKeyEl.x,uKeyEl.y,(float(k)+.5)/5.);
      vec3 l=vec3(d*cos(el),sin(el)); float v=smoothstep(-.10,.10,el-hz)*wa*cos(el);
      E+=v*max(dot(n,l),0.); vis+=v; visW+=wa*cos(el);
    }
  }
  sky/=float(AZ);
  sky/=1.-.85*(1.-sky);                                     // light bounced between white walls
  float key=E/visW;
  // Weight by true surface area, so light that enters a steep wall is counted when the result is diffused.
  float area=min(1./max(n.z,.05),6.);
  float I=key*uKey.w+sky*uFill*mix(.12,1.,n.z*n.z);
  o=vec4(I, I*I, vis/visW, 1.)*area;
}`;

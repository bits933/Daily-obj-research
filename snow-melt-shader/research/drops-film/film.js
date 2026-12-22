// film.js: inertial thin-film (shallow-water + capillarity + contact line) solver, WebGL2.
//
// Beads, pinning, runners, tails, coalescence, hanging bead and pinch-off are not scripted:
// they come out of one height field h(x,y) [mm] and one staggered velocity field [mm/s].
//
//   dh/dt + div(h u) = src
//   du/dt + u.grad u = f(h) [ -grad p + g ] - 3 nu u/(h^2+h0^2) + nuLat lap u - pinning
//   p = sigma [ W(x) H'(h~) - lap h~ ],  h~ = lightly filtered h,  H(h) = 1-(1-h/eps)^2
//   pinning = Coulomb yield force  sigma D(x) |grad (h/eps)^2|  that opposes the motion
//
//   W = 1 - cos(theta_e),  D = (cos(theta_r) - cos(theta_a)) / 2
//   sigma and g are BOTH scaled by `timeScale` so that every static result (contact angle,
//   Bond number, critical drop size) is unchanged and only the clock of the inertia slows down.
//
// Coordinates: metres are never used. mm, s. Texture row 0 is the TOP of the badge, y points DOWN,
// so gravity is +y. (Flip v when you sample from a y-up scene: v_tex = 1 - v_scene.)
//
// Lighter preset: { N: 384, substeps: 12, eps: 0.40 } moves the same water at about a third of the cost.
//
// Textures you can read:  film.state  RGBA = (h mm, u mm/s, v mm/s, wetness 0..1)

export const FILM_DEFAULTS = {
  size: 120,          // domain edge, mm
  N: 512,             // grid
  substeps: 20,       // per 1/60 s; each substep is 2 draws (velocity, height)
  timeScale: 0.022,   // scale on gravity and surface tension together
  g: 9810, sigma: 72000,        // mm/s^2, mm^3/s^2 (gamma/rho)
  eps: 0.35,          // mm, thickness over which the wetting energy switches on
  nu: 0.2,            // basal viscosity, mm^2/s
  h0: 0.1,            // mm, slip regularisation of basal friction
  nuLat: 4.0,         // in-plane viscosity, mm^2/s (damps grid modes)
  alpha: 0.88,        // binomial filter weight inside the capillary operator
  hcap: 1.0,          // mm, dispersion cap: thick water accelerates as if hcap/h
  nrm: 0.5,           // share of pinning that acts only on normal motion of the contact line
  cmax: 0.45,         // per-face Courant clamp
  hdry: 1e-3,         // mm
  W: 0.40, D: 0.33,   // wetting: cos(theta_a)=1-W-D -> 74 deg, cos(theta_r)=1-W+D -> 22 deg. Keep D > 0: D = 0 marks off-badge texels
  noiseW: 0.12, noiseD: 0.35,   // heterogeneity
  Wair: 1.3,          // wetting cost of water hanging outside the badge (2 = two free faces; lower = rounder on the grid)
  snowHold: 0.035,    // mm of water held per mm of snow
  snowHoldMax: 0.35,  // mm
  snowDrag: 16,       // 1/s, Darcy drag inside snow
  wetDecay: 0.9998,   // per substep
  dripTop: 80, dripBottom: 117,   // mm, rows watched for water that has left the badge / forced release below
  halfFloat: false,
};

const VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform int N;uniform float dx,dt;
`;

const NOISE = `
float h1(ivec2 p,int s){uint n=uint(p.x&1023)*1597334673u^uint(p.y&1023)*3812015801u^uint(s)*2798796415u;
  n=(n^(n>>15))*2246822519u;n=(n^(n>>13))*3266489917u;return float(n^(n>>16))/4294967295.;}
float vn(vec2 p,int s){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h1(i,s),h1(i+ivec2(1,0),s),f.x),mix(h1(i+ivec2(0,1),s),h1(i+ivec2(1,1),s),f.x),f.y)*2.-1.;}
`;

// Material map: (W, D, snow saturation mm (0 = bare), drag 1/s)
const F_MAT = HEAD + NOISE + `
uniform sampler2D iceT,maskT;uniform float W0,D0,nW,nD,Wair,hold,holdMax,sdrag,size;uniform vec4 iceUV,maskUV,iceCh,maskCh;out vec4 o;
void main(){vec2 uv=gl_FragCoord.xy/float(N),mm=uv*size;
  mat2 R=mat2(.8,.6,-.6,.8);vec2 q=R*mm;
  float m=dot(texture(maskT,uv*maskUV.xy+maskUV.zw),maskCh), ice=dot(texture(iceT,uv*iceUV.xy+iceUV.zw),iceCh);
  float a=vn(q/1.9,1)*1.35+vn(R*q/.85,2)*.95, b=vn(q/5.5,3)*1.6;
  float W=W0*(1.+nW*b), D=min(D0*clamp(1.+nD*a,.3,1.7),W*.97);
  float sat=ice>.02&&m>.5?min(holdMax,.06+hold*ice):0.;
  o=vec4(mix(Wair,W,m),D*m,sat,sat>0.?sdrag:0.);}`;

// Which 8x8 tiles can contain water during this frame (max then dilate)
const F_ACT = HEAD + `
uniform sampler2D S,srcT;uniform vec4 srcUV,srcCh;uniform float srcK;out vec4 o;
void main(){ivec2 t=ivec2(gl_FragCoord.xy)*8;float m=0.;
  for(int j=0;j<8;j+=1)for(int i=0;i<8;i+=1)m=max(m,texelFetch(S,min(t+ivec2(i,j),ivec2(N-1)),0).r);
  for(int j=0;j<2;j++)for(int i=0;i<2;i++)m=max(m,srcK*dot(texture(srcT,(vec2(t)+vec2(2+4*i,2+4*j))/float(N)*srcUV.xy+srcUV.zw),srcCh));
  o=vec4(m>0.?1.:0.);}`;
const F_DIL = HEAD + `
uniform sampler2D A;out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),s=textureSize(A,0)-1;float m=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++)m=max(m,texelFetch(A,clamp(p+ivec2(i,j),ivec2(0),s),0).r);o=vec4(m);}`;

// Substep pass 1: new face velocities. u lives on the right face, v on the lower face.
const F_VEL = HEAD + `
uniform sampler2D S,M,A;uniform float g,sig,eps,nu,h0,nuLat,al,hcap,nrm,cmax,hdry;out vec4 o;
#define T(i,j) texelFetch(S,p+ivec2(i,j),0)
vec4 s[49];                       // 7x7 window, only the needed texels are filled
#define X(i,j) s[(j+2)*7+(i+2)]
float hb(int k){return (1.-.75*al)*s[k].r+al*(.125*(s[k-1].r+s[k+1].r+s[k-7].r+s[k+7].r)+.0625*(s[k-8].r+s[k-6].r+s[k+6].r+s[k+8].r));}
float B[25];                      // filtered h on a 5x5 window starting at (-1,-1)
#define F(i,j) B[(j+1)*5+(i+1)]
float pres(int k,float h,vec4 m){
  float L=(2.*(B[k-1]+B[k+1]+B[k-5]+B[k+5])+B[k-6]+B[k-4]+B[k+4]+B[k+6]-12.*B[k])*.25/(dx*dx);
  float e=m.z>0.?min(.7/eps*(h/m.z-1.),.6/eps):m.x*2./eps*(1.-clamp(B[k]/eps,0.,1.));
  return sig*(e-L);}
float Hy(float h){float x=min(h/eps,1.);return x*x;}
float vel(int k,int d,int t,int c,float pa,float pb,vec4 ma,vec4 mb){
  #define H(i) s[i].r
  #define U(i) s[i][c]
  #define V(i) s[i][3-c]
  float hf=.5*(H(k)+H(k+d)),hl=.5*(H(k-d)+H(k)),hr=.5*(H(k+d)+H(k+2*d)),hd=.5*(H(k-t)+H(k-t+d)),hu=.5*(H(k+t)+H(k+t+d));
  float ws=hl+hr+hd+hu;
  if(hf<=hdry) return ws>4.*hdry?.9*(hl*U(k-d)+hr*U(k+d)+hd*U(k-t)+hu*U(k+t))/ws:0.;
  float U0=U(k),V0=.25*(V(k)+V(k+d)+V(k-t)+V(k-t+d));
  float ax=U0>0.?(hl>hdry?U0*(U0-U(k-d)):0.):(hr>hdry?U0*(U(k+d)-U0):0.);
  float ay=V0>0.?(hd>hdry?V0*(U0-U(k-t)):0.):(hu>hdry?V0*(U(k+t)-U0):0.);
  float den=1./hf;
  vec4 wt=min(vec4(hl,hr,hd,hu)*den,1.);
  float vis=dot(wt,vec4(U(k-d),U(k+d),U(k-t),U(k+t))-U0)*nuLat/(dx*dx);
  float acc=(-(pb-pa)/dx+(c==2?g:0.))*min(1.,hcap*den);
  float us=U0+dt*(acc+vis-(ax+ay)/dx);
  float be=(ma.y+mb.y<=0.?0.:3.*nu/(hf*hf+h0*h0))+.5*(ma.w+mb.w);
  us/=1.+dt*be;
  float gx=(Hy(H(k+d))-Hy(H(k)))/dx, gy=(Hy(H(k+t))+Hy(H(k+t+d))-Hy(H(k-t))-Hy(H(k-t+d)))*.25/dx;
  float gm=sqrt(gx*gx+gy*gy), wf=max(s[k].a,s[k+d].a);
  float dec=dt*sig*.5*(ma.y+mb.y)*(1.-.3*wf)*gm*den;
  float r1=us*max(0.,1.-dec/(length(vec2(us,V0))+1e-6));
  vec2 n=vec2(gx,gy)/(gm+1e-6);float q=us*n.x+V0*n.y;
  float r2=us-n.x*q*min(1.,dec/(abs(q)+1e-6));
  return clamp(mix(r1,r2,nrm),-cmax*dx/dt,cmax*dx/dt);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);
  if(texelFetch(A,p/8,0).r<.5){o=vec4(0.);return;}
  if(p.x<3||p.y<3||p.x>N-4||p.y>N-4){o=vec4(T(0,0).r,0.,0.,0.);return;}
  float mx=0.;
  for(int j=-2;j<=3;j++)for(int i=-2;i<=3;i++){
    if((i==3&&j==3)||(i==3&&j==-2&&false))continue;
    vec4 q=T(i,j);X(i,j)=q;mx=max(mx,q.r);}
  if(mx<=0.){o=vec4(0.,0.,0.,X(0,0).a);return;}
  // filtered h on (-1..2)x(-1..2) minus the (2,2) corner
  for(int j=-1;j<=2;j++)for(int i=-1;i<=2;i++){if(i==2&&j==2)continue;F(i,j)=hb((j+2)*7+(i+2));}
  vec4 mc=texelFetch(M,p,0),mr=texelFetch(M,p+ivec2(1,0),0),md=texelFetch(M,p+ivec2(0,1),0);
  int k0=1*5+1;
  float pc=pres(k0,X(0,0).r,mc),pr=pres(k0+1,X(1,0).r,mr),pd=pres(k0+5,X(0,1).r,md);
  int k=2*7+2;
  o=vec4(X(0,0).r,vel(k,1,7,1,pc,pr,mc,mr),vel(k,7,1,2,pc,pd,mc,md),X(0,0).a);}`;

// Substep pass 2: conservative height update (van Leer upwind flux with an outflow limiter)
const F_HGT = HEAD + `
uniform sampler2D S,A,M,srcT;uniform vec4 srcUV,srcCh;uniform float srcK,eps,wdec;uniform vec4 erase[4];out vec4 o;
#define T(i,j) texelFetch(S,p+ivec2(i,j),0)
float lim(float r,float l,float d,float u){float q=(max(r,0.)+max(-l,0.)+max(d,0.)+max(-u,0.))*dt/dx;return q>.9?.9/q:1.;}
float flux(float U,float hm,float h0,float h1,float h2,float l0,float l1){
  float up=U>0.?h0:h1,dn=U>0.?h1:h0,uu=U>0.?hm:h2,a=up-uu,b=dn-up;
  float sl=a*b>0.?2.*a*b/(a+b):0.;
  return U*(up+.5*(1.-abs(U)*dt/dx)*sl)*(U>0.?l0:l1);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);
  if(texelFetch(A,p/8,0).r<.5||p.x<3||p.y<3||p.x>N-4||p.y>N-4){o=vec4(0.);return;}
  vec4 C=T(0,0),L=T(-1,0),R=T(1,0),U=T(0,-1),D=T(0,1);
  vec4 LL=T(-2,0),RR=T(2,0),UU=T(0,-2),DD=T(0,2);
  float vUL=T(-1,-1).b,vUR=T(1,-1).b,uUL=T(-1,-1).g,uDL=T(-1,1).g;
  float lc=lim(C.g,L.g,C.b,U.b),ll=lim(L.g,LL.g,L.b,vUL),lr=lim(R.g,C.g,R.b,vUR),lu=lim(U.g,uUL,U.b,UU.b),ld=lim(D.g,uDL,D.b,C.b);
  float fr=flux(C.g,L.r,C.r,R.r,RR.r,lc,lr),fl=flux(L.g,LL.r,L.r,C.r,R.r,ll,lc);
  float fd=flux(C.b,U.r,C.r,D.r,DD.r,lc,ld),fu=flux(U.b,UU.r,U.r,C.r,D.r,lu,lc);
  float src=srcK*dot(texture(srcT,gl_FragCoord.xy/float(N)*srcUV.xy+srcUV.zw),srcCh);
  float h=C.r-dt/dx*(fr-fl+fd-fu)+dt*src;
  vec2 mm=gl_FragCoord.xy*dx;
  for(int i=0;i<4;i++){vec4 e=erase[i];if(mm.x>e.x&&mm.y>e.y&&mm.x<e.z&&mm.y<e.w&&texelFetch(M,p,0).y<=0.)h=0.;}
  o=vec4(h,C.g,C.b,max(C.a*wdec,min(1.,h/eps*2.)));}`;

// Drip reduce: per 4x4 block, volume (mm^3) and momentum of OFF-badge water, and whether on-badge water is present
const F_STRIP = HEAD + `
uniform sampler2D S,M;uniform int y0;out vec4 o;
void main(){ivec2 t=ivec2(gl_FragCoord.xy)*4+ivec2(0,y0);float m=0.,v=0.,on=0.;
  for(int j=0;j<4;j++)for(int i=0;i<4;i++){ivec2 q=min(t+ivec2(i,j),ivec2(N-1));vec4 s=texelFetch(S,q,0);
    if(texelFetch(M,q,0).y>0.){if(s.r>.03)on=1.;}else{m+=s.r;v+=s.r*s.b;}}
  o=vec4(m*dx*dx,v*dx*dx,on,0.);}`;

const F_SPLAT = HEAD + `
uniform sampler2D S;uniform vec4 d;out vec4 o;   // x,y,width mm, slope
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(S,p,0);
  vec2 q=(gl_FragCoord.xy*dx-d.xy)/(d.z*.5);s.r=max(s.r,max(0.,1.-dot(q,q))*d.z*.25*d.w);o=s;}`;

const F_SUM = HEAD + `
uniform sampler2D S;out vec4 o;
void main(){ivec2 t=ivec2(gl_FragCoord.xy)*32;float m=0.,x=0.;
  for(int j=0;j<32;j++)for(int i=0;i<32;i++){vec4 s=texelFetch(S,t+ivec2(i,j),0);m+=s.r;x=max(x,s.r);}o=vec4(m*dx*dx,x,0.,0.);}`;

export class Film {
  // opts: any of FILM_DEFAULTS. Set film.ice / film.mask / film.src to WebGLTextures (linear filter, clamp):
  //   ice  R = snow thickness, mm      mask R = badge coverage 0..1      src R = meltwater, mm/s
  // Each has a uv transform [sx, sy, ox, oy] applied to the 0..1 film uv (y down) and a channel selector vec4.
  constructor(gl, opts = {}) {
    this.gl = gl; this.o = Object.assign({}, FILM_DEFAULTS, opts);
    if (!gl.getExtension('EXT_color_buffer_float') && !(this.o.halfFloat && gl.getExtension('EXT_color_buffer_half_float')))
      throw new Error('film.js needs EXT_color_buffer_float');
    this.P = {};
    for (const [k, f] of Object.entries({ mat: F_MAT, act: F_ACT, dil: F_DIL, vel: F_VEL, hgt: F_HGT, strip: F_STRIP, splat: F_SPLAT, sum: F_SUM })) this.P[k] = this._prog(f);
    this.vao = gl.createVertexArray();
    const n = this.o.N, t = Math.ceil(n / 8), IF = this.o.halfFloat ? gl.RGBA16F : gl.RGBA32F;
    this.a = this._rt(n, n, IF); this.b = this._rt(n, n, IF);
    this.mat = this._rt(n, n, gl.RGBA16F);
    this.act = [this._rt(t, t, gl.RGBA8), this._rt(t, t, gl.RGBA8)];
    this.zero = this._const(0); this.one = this._const(255);
    this.ice = this.zero; this.mask = this.one; this.src = this.zero; this.srcGain = 1;
    this.iceUV = [1, 1, 0, 0]; this.maskUV = [1, 1, 0, 0]; this.srcUV = [1, 1, 0, 0];
    this.iceCh = [1, 0, 0, 0]; this.maskCh = [1, 0, 0, 0]; this.srcCh = [1, 0, 0, 0];   // which channel of each input holds the value
    this.erase = new Float32Array(16);
    const dx = this.o.size / n;
    this.y0 = Math.floor(this.o.dripTop / dx / 4) * 4;
    this.sw = n / 4; this.sh = Math.max(1, Math.floor((n - this.y0) / 4));
    this.strip = this._rt(this.sw, this.sh, gl.RGBA32F);
    this.pbo = []; this.drips = []; this.dripped = 0;
    this.passes = 0;
  }
  get state() { return this.a.t; }
  get dx() { return this.o.size / this.o.N; }

  _prog(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [ty, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const h = gl.createShader(ty); gl.shaderSource(h, s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h));
      gl.attachShader(p, h);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < c; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = { l: gl.getUniformLocation(p, a.name), t: a.type }; }
    return { p, u };
  }
  _rt(w, h, f) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, b, w, h };
  }
  _const(v) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t;
  }
  _draw(P, dst, set) {
    const gl = this.gl; gl.useProgram(P.p); gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.b); gl.viewport(0, 0, dst.w, dst.h);
    let unit = 0;
    for (const k in P.u) {
      const { l, t } = P.u[k]; let v = k in set ? set[k] : this._c[k];
      if (t === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); }
      else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v);
      else if (t === gl.INT) gl.uniform1i(l, v);
      else gl.uniform1f(l, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3); this.passes++;
  }
  _consts(dt) {
    const o = this.o;
    this._c = { N: o.N, dx: this.dx, dt, g: o.g * o.timeScale, sig: o.sigma * o.timeScale, eps: o.eps, nu: o.nu, h0: o.h0, nuLat: o.nuLat, al: o.alpha,
      hcap: o.hcap, nrm: o.nrm, cmax: o.cmax, hdry: o.hdry, wdec: o.wetDecay, srcK: this.srcGain, size: o.size,
      W0: o.W, D0: o.D, nW: o.noiseW, nD: o.noiseD, Wair: o.Wair, hold: o.snowHold, holdMax: o.snowHoldMax, sdrag: o.snowDrag,
      iceT: this.ice, maskT: this.mask, srcT: this.src, iceUV: this.iceUV, maskUV: this.maskUV, srcUV: this.srcUV, iceCh: this.iceCh, maskCh: this.maskCh, srcCh: this.srcCh, erase: this.erase };
  }
  splat(x, y, w, slope = 0.8) { this._consts(1); this._draw(this.P.splat, this.b, { S: this.a.t, d: [x, y, w, slope] });[this.a, this.b] = [this.b, this.a]; }

  // Advance one displayed frame. Always the same fixed dt (1/60 s); call twice to catch up, never stretch dt.
  step() {
    const o = this.o; this.passes = 0; const s = this.gl.getParameter(this.gl.VIEWPORT);
    this.gl.disable(this.gl.BLEND); this.gl.disable(this.gl.DEPTH_TEST);
    this._collect();
    this._consts(1 / 60 / o.substeps);
    this._draw(this.P.mat, this.mat, {});
    this._draw(this.P.act, this.act[0], { S: this.a.t });
    this._draw(this.P.dil, this.act[1], { A: this.act[0].t });
    const A = this.act[1].t, none = new Float32Array(16);
    for (let i = 0; i < o.substeps; i++) {
      this._draw(this.P.vel, this.b, { S: this.a.t, M: this.mat.t, A });
      this._draw(this.P.hgt, this.a, { S: this.b.t, A, M: this.mat.t, erase: i ? none : this.erase });
    }
    this.erase = new Float32Array(16);
    this._request();
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null); this.gl.viewport(s[0], s[1], s[2], s[3]);
  }

  // ---- drips: async PBO readback of a small strip, labelled on the CPU -------------------------
  _request() {
    const gl = this.gl; if (this.pbo.length > 3) return;
    this._draw(this.P.strip, this.strip, { S: this.a.t, M: this.mat.t, y0: this.y0 });
    const n = this.sw * this.sh * 16, b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ);
    gl.readPixels(0, 0, this.sw, this.sh, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pbo.push({ b, s: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), n }); gl.flush();
  }
  _collect() {
    const gl = this.gl; let got = null;
    while (this.pbo.length) {
      const q = this.pbo[0], r = gl.clientWaitSync(q.s, 0, 0);
      if (r !== gl.ALREADY_SIGNALED && r !== gl.CONDITION_SATISFIED) break;
      this.pbo.shift(); got = new Float32Array(q.n / 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, q.b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, got); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(q.b); gl.deleteSync(q.s);
    }
    if (got && !this._skip) this._label(got); else if (got) this._skip--;
  }
  // Off-badge blobs with no on-badge water in or next to them have pinched off:
  // erase them from the grid and hand them over as particles.
  _label(a) {
    const w = this.sw, h = this.sh, c = this.dx * 4, seen = new Uint8Array(w * h), out = [], th = 0.004;
    for (let i = 0; i < w * h; i++) {
      if (seen[i] || a[i * 4] < th) continue;
      const st = [i]; seen[i] = 1; let V = 0, X = 0, Y = 0, U = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, on = 0;
      while (st.length) {
        const k = st.pop(), x = k % w, y = (k / w) | 0, m = a[k * 4]; V += m; X += m * x; Y += m * y; U += a[k * 4 + 1]; on = Math.max(on, a[k * 4 + 2]);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let j = -1; j < 2; j++) for (let q = -1; q < 2; q++) { const nx = x + q, ny = y + j, nk = ny * w + nx; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; on = Math.max(on, a[nk * 4 + 2]); if (!seen[nk] && a[nk * 4] >= th) { seen[nk] = 1; st.push(nk); } }
      }
      const yb = (this.y0 / 4 + y1 + 1) * c;
      if ((!on && y0 > 0) || yb > this.o.dripBottom) out.push({ x: (X / V + .5) * c, y: (this.y0 / 4 + Y / V + .5) * c, volume: V, vy: U / V, r: Math.cbrt(V * 3 / 4 / Math.PI),
        box: [(x0 - 1) * c, (this.y0 / 4 + y0 - 1) * c, (x1 + 2) * c, (this.y0 / 4 + y1 + 2) * c + (yb > this.o.dripBottom ? 99 : 0)] });
    }
    out.slice(0, 4).forEach((d, i) => { this.erase.set(d.box, i * 4); this.drips.push(d); this.dripped += d.volume; });
    if (out.length) this._skip = this.pbo.length + 1;   // results already in flight still show these blobs
  }
  // Call after step(): returns and clears [{x,y (mm), volume (mm^3 = uL), vy (mm/s), r (mm)}]
  takeDrips() { const d = this.drips; this.drips = []; return d; }

  // Slow, blocking; for tests only.
  measure() {
    const gl = this.gl; this._consts(1); const n = Math.ceil(this.o.N / 32); this._m ||= this._rt(n, n, gl.RGBA32F);
    this._draw(this.P.sum, this._m, { S: this.a.t }); const a = new Float32Array(n * n * 4); gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, a);
    let v = 0, m = 0; for (let i = 0; i < a.length; i += 4) { v += a[i]; m = Math.max(m, a[i + 1]); } return { volume: v, hmax: m };
  }
  readState() { const gl = this.gl, n = this.o.N, a = new Float32Array(n * n * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, this.a.b); gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, a); return a; }
}

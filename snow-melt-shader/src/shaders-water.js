// Water: drops from drops.js are splatted as smooth caps, merged into one height field, and shaded with refraction.
const GLSL_WATER = `
const float ETA = 1./1.333;
const float WK = 3.6;        // sharpness of the smooth union between neighbouring drops, 1/mm
const float WZ = -3.0;       // plane in which drops hang from the lower edge, mm
const float WD = 132.0;      // the water layer is a larger square, reaching further down
const vec2 WO = vec2(0.,6.);
`;
const VS_SPLAT = `#version 300 es
precision highp float;
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec4 b; layout(location=3) in vec4 d;
out vec2 u; flat out vec4 S; flat out vec4 R; flat out float B;` + GLSL_WATER + `
void main(){
  float m=1.35+.12/(min(a.z,a.w)+.05), bd=abs(d.y)/a.w; u=q*vec2(m,m+bd);
  vec2 p=u*a.zw; float c=cos(b.x), s=sin(b.x); vec2 w=a.xy+vec2(c*p.x-s*p.y, s*p.x+c*p.y);
  S=b; R=vec4(a.zw,m,d.x); B=d.y/a.w;
  gl_Position=vec4((w-60.-WO)/(.5*WD),0.,1.); // rows run down
}`;
// One drop: teardrop outline with a pinned, slightly irregular contact line and a spherical-cap profile.
// Outside its outline the cap continues below the glass, so neighbours grow a neck before they merge.
const FS_SPLAT = `#version 300 es
precision highp float;
in vec2 u; flat in vec4 S; flat in vec4 R; flat in float B; out vec4 o;` + GLSL_WATER + `
vec2 cm(vec2 a,vec2 b){ return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x); }
void main(){
  float p=S.z, id=R.w; vec2 v=u; v.y-=B*(1.-min(v.x*v.x,1.));                 // bowed along the path it slid
  const float f=.13, g=(1.-f)*.5, c0=f+g; float us=(-c0+sqrt(c0*c0+4.*g*g*p*(1.+p)))/(2.*g*(1.+p)), N=1./(sqrt(1.-us*us)*pow(c0+g*us,p)), m=N*pow(clamp(c0+g*v.x,f*.8,1.2),p);
  vec2 e=vec2(v.x,v.y/m), z1=e*min(1.,1.25/max(length(e),1e-4)), z2=cm(z1,z1), z3=cm(z2,z1), z4=cm(z2,z2), z5=cm(z4,z1);
  float w=.075*dot(z2,vec2(cos(id*1.7),sin(id*1.7)))+.040*dot(z3,vec2(cos(id*2.9),sin(id*2.9)))+.017*dot(z4,vec2(cos(id*4.1),sin(id*4.1)))+.007*dot(z5,vec2(cos(id*5.3),sin(id*5.3)));
  float rho=length(e)*(1.-S.w*w); if(rho>R.z) discard;
  float h=min(S.y,2.6), r=sqrt(R.x*R.y), z;
  if(rho<1.){ if(h<r){ float c=(r*r+h*h)/(2.*h); z=sqrt(max(c*c-rho*rho*r*r,0.))-(c-h); } else z=h*sqrt(max(1.-rho*rho,0.)); z*=min(1.,m); }
  else z=-(rho-1.)*r*1.4;
  o=vec4(exp(WK*z)*(1.-smoothstep(1.,R.z,rho)),0.,0.,1.);
}`;
// r height (mm), gb slope
const FS_WATER = GLSL_COMMON + GLSL_WATER + `
uniform sampler2D uSplat; out vec4 o;
float H(ivec2 i){ return log(max(texelFetch(uSplat,clamp(i,ivec2(0),textureSize(uSplat,0)-1),0).r,1.))/WK; }
void main(){ ivec2 i=ivec2(gl_FragCoord.xy); float d=2.*WD/float(textureSize(uSplat,0).x);
  o=vec4(H(i),(H(i+ivec2(1,0))-H(i-ivec2(1,0)))/d,(H(i+ivec2(0,1))-H(i-ivec2(0,1)))/d,0.); }`;

// Studio and optics shared by enamel, wet snow and drops.
const GLSL_OPTICS = GLSL_WATER + `
// One softbox overhead, black everywhere else. rough widens its edges. Units: white snow facing the light = 1.
vec3 studio(vec3 d, float rough){
  float az=dot(normalize(d.xy+1e-5),uKey.xy), el=atan(d.z,length(d.xy));
  float s=.03+rough*.55, box=smoothstep(.70-s,.70+s,az)*smoothstep(uKeyEl.x-s,uKeyEl.x+s,el)*smoothstep(uKeyEl.y+s,uKeyEl.y-s,el);
  float strip=smoothstep(.93,.96,dot(normalize(d.xy+1e-5),vec2(-.97,.24)))*smoothstep(.05,.2,el)*smoothstep(1.0,.8,el); // a dim reflector at the left
  return vec3(1.,1.01,1.03)*(26.*box/(1.+9.*rough) + 1.1*strip) + vec3(.030,.034,.042)*(.5+.5*d.z);
}
vec2 toWater(vec2 p){ return (p-WO)/WD+.5; }
vec3 waterAt(vec2 p){ return texture(uWater,toWater(p)).xyz; }
// Where light that lands on the drop surface at slope h and comes from L meets the enamel, relative to straight below.
vec2 bent(vec3 h, vec3 L){ vec3 t=refract(-L,normalize(vec3(-h.yz,1.)),ETA); return h.x*t.xy/max(-t.z,.15); }
// Light reaching enamel point q from direction L: through a drop (Jacobian of the refracted map = caustic) or past it (contact shadow).
float throughWater(vec2 q, vec3 L){
  vec2 s=q; for(int k=0;k<3;k++) s=mix(s,q-bent(waterAt(s),L),.8);
  vec3 h0=waterAt(q), h=waterAt(s); float e=.10+.16*h0.x;
  vec2 d=bent(h,L), dx=bent(waterAt(s+vec2(e,0)),L)-d, dy=bent(waterAt(s+vec2(0,e)),L)-d;
  float det=(1.+dx.x/e)*(1.+dy.y/e)-dx.y/e*dy.x/e, miss=length(s+d-q);
  float E=1./sqrt(det*det*.86+.14)*exp(-miss*miss*3.);
  if(h0.x<.004){ float occ=0.; for(int k=1;k<=5;k++){ float z=.36*float(k); occ=max(occ,smoothstep(0.,.25,waterAt(q+L.xy/L.z*z).x-z+.1)); } E=mix(1.,.15,occ); }
  return E;
}
float caustics(vec2 q){
  if(textureLod(uWater,toWater(q),5.).x<1e-4) return 1.;
  float E=0.; const vec2 J[4]=vec2[4](vec2(-.22,.42),vec2(.20,.55),vec2(-.10,.70),vec2(.12,.82));
  for(int k=0;k<4;k++){ float a=J[k].x; vec2 d=vec2(uKey.x+uKey.y*-a, uKey.y+uKey.x*a); d=normalize(d); E+=throughWater(q,vec3(d*cos(J[k].y),sin(J[k].y))); }
  return E*.25;
}
`;
// Drops in free fall: a ball lens against black, drawn as sprites over the finished picture.
const VS_FALL = `#version 300 es
precision highp float;
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec4 b; uniform vec2 uRes; out vec2 u; flat out vec2 S;
void main(){ u=q; S=b.zw; vec2 ax=b.xy, p=a.xy+q.y*a.w*1.15*ax+q.x*a.z*1.15*vec2(-ax.y,ax.x); gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,0.,1.); }`;
const FS_FALL = `#version 300 es
precision highp float; in vec2 u; flat in vec2 S; out vec4 o; uniform float uExposure; uniform vec3 uGlow;
void main(){ vec2 e=u*1.15; float r=length(e); if(r>1.) discard; float z=sqrt(1.-r*r); vec3 n=vec3(e,z);
  // the same lens as a hanging drop: dark middle, the bright badge upside down in the lower half, lit rims, a glint at the top
  float F=.02+.98*pow(1.-z,5.), dn=e.y/max(r,1e-3);
  vec3 c=uGlow*(1.35*smoothstep(.55,.85,r)*mix(1.,.45,smoothstep(.86,1.,r))*smoothstep(.1,.75,dn)+.30*pow(r,6.)*(.4+.6*abs(e.x)/max(r,1e-3))+.012);
  c+=vec3(9.)*smoothstep(.17,.10,length((e-vec2(.10,-.52))*vec2(.62,1.5)));
  c*=uExposure*mix(1.,1.15,1.-S.x); c=mix(c,.6+.4*(1.-exp(-(c-.6)/.4)),step(.6,c));
  float a=smoothstep(1.,.93,r)*S.x; o=vec4(pow(c,vec3(1./2.2))*a,a*.85); }`;
// Smooths only strong edges (the silhouette against black); the grain of the snow is left alone.
const FS_EDGE = `#version 300 es
precision highp float; uniform sampler2D uPic; in vec2 vUv; out vec4 o;
float L(vec2 q){ return dot(textureLod(uPic,q,0.).rgb,vec3(.3,.59,.11)); }
void main(){ vec2 t=1./vec2(textureSize(uPic,0)); vec4 c=textureLod(uPic,vUv,0.); float m=L(vUv);
  float a=L(vUv+t*vec2(-1,-1)),b=L(vUv+t*vec2(1,-1)),d=L(vUv+t*vec2(-1,1)),e=L(vUv+t*vec2(1,1));
  float lo=min(m,min(min(a,b),min(d,e))), hi=max(m,max(max(a,b),max(d,e))); o=c;
  if(hi-lo<.16||lo>.22) return;
  vec2 g=vec2(-((a+b)-(d+e)),(a+d)-(b+e)); g=clamp(g/(min(abs(g.x),abs(g.y))+max((a+b+d+e)*.03,.008)),-8.,8.)*t;
  vec3 p=.5*(textureLod(uPic,vUv+g*(1./3.-.5),0.).rgb+textureLod(uPic,vUv+g*(2./3.-.5),0.).rgb);
  vec3 q=p*.5+.25*(textureLod(uPic,vUv-g*.5,0.).rgb+textureLod(uPic,vUv+g*.5,0.).rgb); float l=dot(q,vec3(.3,.59,.11));
  o=vec4(l<lo||l>hi?p:q,1.); }`;

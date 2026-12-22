// Final view: ray-marches the block, then shades snow, enamel and water.
const FS_VIEW = GLSL_COMMON + GLSL_SHAPES + `
uniform sampler2D uSdf,uSdf2,uH,uState,uLight,uBake,uTone,uWater;
uniform vec2 uRes; uniform vec4 uFrameFit; // reference pixels per canvas pixel, offset
uniform vec3 uPoseC; uniform mat3 uCam; // columns map camera space to badge space
uniform vec4 uKey; uniform vec2 uKeyEl; uniform vec4 uSss; uniform vec4 uMicro; uniform vec2 uLeak; uniform float uTexel, uExposure, uTime; uniform int uDebug; uniform vec3 uGlow; uniform vec4 uGun;
out vec4 o;

float surf(vec2 p){ vec2 h=textureLod(uH,toUv(p),0.).rg; return h.r+ZB+h.g; }
// Tint measured from the reference photograph: colour is a pure function of luminance.
vec3 snowTint(float l){ return clamp(vec3(
  l+l*(.0465+l*(-.2612+l*(.2907-.0835*l))),
  l+l*(-.004+l*(.0159+l*(-.0229+.0108*l))),
  l+l*(-.0971+l*(.6118+l*(-.6303+.1393*l)))),0.,1.); }

bool march(vec3 ro, vec3 rd, out vec3 hit){
  float t=(11.5-ro.z)/rd.z, t1=(BACK-ro.z)/rd.z, prev=t, k1=-1./rd.z;
  for(int i=0;i<110;i++){
    vec3 p=ro+rd*t; float gap=p.z-surf(p.xy);
    if(gap<0.){
      float a=prev,b=t; for(int k=0;k<6;k++){ float m=.5*(a+b); vec3 q=ro+rd*m; if(q.z<surf(q.xy)) b=m; else a=m; }
      hit=ro+rd*b; return hit.z>BACK+.1;
    }
    if(t>=t1) break;
    prev=t; t=min(t+clamp(gap*.6,.06,.47)*k1,t1);   // short steps close to the surface, or a ray would jump over a thin corner
  }
  return false;
}

` + GLSL_OPTICS + `
// Wet grains are little lenses: each has its own facet, and the few that face the softbox flash.
float glints(vec2 q, vec3 n, vec3 rd){
  float s=0.; vec3 H=normalize(vec3(uKey.xy*cos(.55),sin(.55))-rd);
  for(int k=0;k<2;k++){ float c=k==0?.42:.27; vec2 g=q/c+float(k)*17.3, id=floor(g), f=fract(g)-.5;
    vec2 a=vec2(hash12(id+3.1),hash12(id+47.7))-.5, b=vec2(hash12(id+91.3),hash12(id+12.9))-.5;
    vec3 m=normalize(n+vec3(a*1.5,0.)); s+=smoothstep(.955,.992,dot(m,H))*smoothstep(.30,.10,length(f-b*.4)); }
  return s;
}
float shadeSnow(vec3 p, vec4 h, vec4 st, out vec3 nd){
  vec2 uv=toUv(p.xy), us=uv-vec2(0.,st.b*16./DOMAIN); // us: where this snow used to be
  float e=1.25*uTexel;
  vec4 hx0=textureLod(uH,uv-vec2(e,0),0.),hx1=textureLod(uH,uv+vec2(e,0),0.),hy0=textureLod(uH,uv-vec2(0,e),0.),hy1=textureLod(uH,uv+vec2(0,e),0.);
  float d2=2.*e*DOMAIN;
  vec2 gm=vec2(hx0.r-hx1.r,hy0.r-hy1.r)/d2, gg=vec2(hx0.g-hx1.g,hy0.g-hy1.g)/d2;
  nd=normalize(vec3(gm+gg,1.));
  // Smooth normal at the scale light diffuses over.
  float es=.4/DOMAIN; vec2 gs=vec2(bspline(uH,uv-vec2(es,0),2.).r-bspline(uH,uv+vec2(es,0),2.).r,bspline(uH,uv-vec2(0,es),2.).r-bspline(uH,uv+vec2(0,es),2.).r)/.8;
  gs=clamp(gs,-6.,6.);
  vec3 ns=normalize(vec3(clamp(gs,-3.,3.),1.));
  vec4 l0=texture(uLight,uv), l1=bspline(uLight,uv,2.), l2=bspline(uLight,uv,3.), l3=bspline(uLight,uv,4.);
  float E0=l0.r/max(l0.a,.2), E1=l1.r/max(l1.a,.2), E2=l2.r/max(l2.a,.2), E3=l3.r/max(l3.a,.2);
  // Multiple scattering: most of the light leaves some way from where it entered.
  float E=dot(vec4(E0,E1,E2,E3),uSss);
  // Light that entered the top comes back out of the flanks: ridges glow through, creases do not.
  // Blurred E^2 over blurred E is a mean that leans towards the bright neighbours.
  vec4 li=bspline(uLight,uv,4.); float glow=li.g/max(li.r,.02);
  float below=max(bspline(uH,uv,5.).r-h.r,0.);
  E=mix(E,smax(E,glow,.15),uLeak.x*exp(-below*uLeak.y));
  float direct=l0.b/max(l0.a,.2);
  vec3 L=normalize(vec3(uKey.xy*cos(.62),sin(.62)));
  float wd=dot(nd,L)*.5+.5, ws=dot(ns,L)*.5+.5;
  float micro=mix(1.,wd/max(ws,.2),uMicro.x*(.3+.7*direct));
  micro*=1.+uMicro.y*texture(uBake,us).a*(.35+.65*direct)*(1.-.75*st.g);     // bright fibres and flecks
  // Tops of small lumps glow, gaps between them sink: light leaks through thin convex snow.
  vec4 bk=texture(uBake,us), bw=textureLod(uBake,us,3.2);
  micro*=exp(uMicro.z*clamp((bk.g+bk.b-bw.g-bw.b)*3.15,-1.5,1.5)*(1.-.7*st.g));
  // The same at the scale of the relief: rims and ridges carry light from both sides.
  micro*=exp(uMicro.w*clamp(h.r-textureLod(uH,uv,5.6).r,-1.,2.));
  return E*micro*exp(bspline(uTone,us,0.).r*st.r);           // packing tone, fitted to the reference; goes with the surface it belongs to
}

const float ENAMEL = 1.75; // the picture is exposed for white snow; the paint gets a little help
vec3 enamel(vec2 p){
  vec4 s=texture(uSdf,toUv(p)); s.yz=texture(uSdf2,toUv(p)).gb; float d=sdPlate(p); float w=.055;
  vec3 yellow=vec3(.972,.440,.010), white=vec3(.93,.92,.90), black=vec3(.0065,.006,.0065);
  vec3 c=yellow;
  c=mix(c,black,smoothstep(w,-w,-(d+4.4)));
  c=mix(c,black,smoothstep(w,-w,min(s.x,s.y)));
  c=mix(c,white,smoothstep(w,-w,s.z));
  vec2 q=p-uMark.xy; float r=length(q);
  if(r<uMark.z+.3){ c=black; c=mix(c,white,smoothstep(w,-w,abs(r-uMark.z+.62)-.3)); c=mix(c,white,smoothstep(w,-w,s.w)); }
  return c;
}

float shoulder1(float x){ return x<.6?x:.6+.4*(1.-exp(-(x-.6)/.4)); } // soft, nothing clips
vec3 tone(vec3 c){ return vec3(shoulder1(c.r),shoulder1(c.g),shoulder1(c.b)); }

// Enamel seen from direction rd, with whatever water lies on it. n0 = normal of the bare enamel.
vec3 shadeEnamel(vec2 p, vec3 rd, vec3 n0, vec4 li, float gain){
  vec3 w=waterAt(p); float wet=smoothstep(.004,.035,w.x);
  vec3 n=n0; vec2 q=p;
  if(wet>0.){ n=normalize(vec3(n0.xy/n0.z-w.yz*wet,1.)); vec3 t=refract(rd,n,ETA); q=p+w.x*t.xy/max(-t.z,.2); }
  // Bare enamel is lit by the same irradiance map as the snow; drops focus or block the part that comes from the softbox.
  float E=li.r*mix(1.,caustics(q),.8*sat(li.b*1.4));
  vec3 c=enamel(q)*E*gain;
  float cs=sat(dot(n,-rd)), F=mix(.04,.02,wet), k=pow(1.-max(cs,.2),5.)*smoothstep(.0,.3,n.z); F+=(1.-F)*k;
  c*=(1.-F)*mix(1.,mix(1.,.62,smoothstep(.14,.55,1.-n.z)),wet);
  float side=max(smoothstep(-.05,-.45,sdPlate(p)),step(length(p-uMark.xy),uMark.z+.5)); // the sheer side wall is one texel wide: keep it from flashing
  return c+studio(reflect(rd,n),mix(.10,.0,wet))*F*mix(.35,1.,li.b)*side;
}
// The lit badge as a drop's lens sees it: snow or enamel, shrunk and out of focus.
vec3 badgeAt(vec2 q,float l){
  vec4 h=textureLod(uH,toUv(q),l), i=textureLod(uLight,toUv(q),l); float in_=smoothstep(.5,-.8,sdPlate(q));
  return mix(enamel(q)*ENAMEL, vec3(.86,.89,.93), smoothstep(.02,.5,h.b))*i.r/max(i.a,.2)*in_;
}
// A drop hanging free of the plate is a strong lens in a black room: clear and dark in the middle, with a small upside-down
// picture of the bright badge above in its lower half, a lit rim, and the softbox as a crisp glint.
vec3 shadeHanging(vec2 p, vec3 w, vec3 rd, vec3 back){
  vec3 n=normalize(vec3(-w.yz,1.)); float s=length(n.xy), F=.02+.98*pow(1.-n.z,5.); vec2 dir=n.xy/max(s,1e-3);
  vec2 q=p-dir*vec2(12.,38.)*pow(s,2.1)-vec2(0.,1.5*s);
  vec3 c=back*.6*smoothstep(.4,.05,s);
  c+=badgeAt(q,4.5)*smoothstep(.25,.6,s)*mix(1.,.45,smoothstep(.86,1.,s))*(.25+.75*smoothstep(-.1,.5,dir.y));
  c+=uGlow*(.30*pow(s,6.)*(.4+.6*abs(dir.x))+.10*sat(n.y)+.012);
  return c+studio(reflect(rd,n),0.)*F*2.2;
}

void main(){
  vec2 frag=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 rp=(frag-uFrameFit.zw)*uFrameFit.x;                    // reference pixel
  vec3 rd=normalize(uCam*vec3((rp-uPoseC.xy)/uPoseC.z,-1.));  // uPoseC.z = focal length in reference pixels
  vec3 ro=uCam*vec3(0,0,520.);
  vec3 hit; vec3 col=vec3(0.); float front=-99.;
  bool ok=march(ro,rd,hit);
  if(ok && hit.z<-1.8 && length(hit.xy-uMark.xy)<uMark.z+.5 && sdSnow(hit.xy)>.3) ok=false; // the registered mark is a thin disc, not a post
  if(uDebug==3){ vec2 q=toUv(hit.xy)*255.999, hi=floor(q), lo=floor(fract(q)*15.999); o=ok?vec4(hi/255.,(lo.x*16.+lo.y)/255.,1.):vec4(0.,0.,0.,1.); return; }
  if(ok){
    front=hit.z;
    // Water lying on the ice bends the view of what is under it.
    vec3 wd=waterAt(hit.xy); float on=smoothstep(.02,.10,wd.x)*smoothstep(.02,.3,textureLod(uH,toUv(hit.xy),0.).b); 
    if(on>0.){ vec3 t=refract(rd,normalize(vec3(-wd.yz,1.)),ETA); hit.xy+=on*(wd.x+.3)*t.xy/max(-t.z,.2); }
    vec2 uv=toUv(hit.xy); float lod=max(0.,log2(uFrameFit.x/9.444/(uTexel*DOMAIN))); // fixed: at the outline an automatic level would pull in ice from far away
    vec4 h=textureLod(uH,uv,lod), st=textureLod(uState,uv,lod);
    vec4 li=textureLod(uLight,uv,max(0.,lod-1.)); li/=max(li.a,.2);
    vec2 e=vec2(uTexel*1.5*DOMAIN,0.);
    float S=h.a, wet=1.-(1.-.6*st.g)*(1.-smoothstep(.05,.6,S));
    float ice=h.b*mix(.33,.56,st.g), Tr=exp(-ice*mix(1.,.45+1.9*texture(uBake,uv-vec2(0.,st.b*16./DOMAIN)).r,.85*st.g)/mix(.12,.80,wet*wet))*step(.75,st.a);   // how much of the enamel shows through
    if(h.b<=.001) Tr=1.;
    vec3 below=vec3(0.);
    if(Tr>.01){
      vec3 n=vec3(0.,0.,1.);
      if(h.b<=.001){ float lo=hit.z-1.2; n=normalize(vec3(max(surf(hit.xy-e.xy),lo)-max(surf(hit.xy+e.xy),lo),max(surf(hit.xy-e.yx),lo)-max(surf(hit.xy+e.yx),lo),2.*e.x)); if(dot(n,-rd)<.05) n=normalize(n-rd*.3); }
      vec2 wob=vec2(0.); if(h.b>.001){ float a=.7/DOMAIN; wob=vec2(bspline(uH,uv+vec2(a,0),2.).r-bspline(uH,uv-vec2(a,0),2.).r,bspline(uH,uv+vec2(0,a),2.).r-bspline(uH,uv-vec2(0,a),2.).r)*min(h.b,2.)*.35; } // clear ice bends what is under it
      below=tone(shadeEnamel(hit.xy+wob,rd,n,li,ENAMEL)*uExposure);
    }
    if(h.b>.001){
      vec3 nd; float l=shadeSnow(hit,h,st,nd)*uExposure;
      vec3 c=pow(snowTint(pow(shoulder1(l),1./2.2)),vec3(2.2));
      c*=mix(vec3(1.),vec3(.83,.87,.90),wet);                       // water fills the pores: less scattering, darker and bluer
      float gl=wet*wet;                                            // and a glossy skin
      if(gl>.01){ vec3 n=normalize(vec3(nd.xy/nd.z*.75,1.)); float F=.02+.6*pow(1.-sat(dot(n,-rd)),5.); c+=(1.-c)*tone(studio(reflect(rd,n),mix(.9,.16,gl))*F*(.05+.75*gl)*uExposure*(.25+.75*li.b)); }
      c+=(1.-c)*.62*glints(hit.xy-vec2(0.,st.b*16.),nd,rd)*smoothstep(.04,.35,st.g+.5*S)*li.b*(1.-.85*smoothstep(.12,.6,st.g)); // a film of water puts the grains out
      col=mix(c,below*mix(vec3(1.),vec3(.80,.90,.96),.7),Tr);
      // The film of water: a smooth skin over the grains that mirrors the softbox, and turns the ice under it to glass.
      float film=smoothstep(.12,.75,st.g)*step(.3,st.a);
      if(film+on>.01){
        float a=.55/DOMAIN; vec2 g1=vec2(bspline(uH,uv-vec2(a,0),2.6).r-bspline(uH,uv+vec2(a,0),2.6).r,bspline(uH,uv-vec2(0,a),2.6).r-bspline(uH,uv+vec2(0,a),2.6).r)/1.1;
        float m=.32/DOMAIN; vec2 lump=vec2(bspline(uH,uv-vec2(m,0),1.6).g-bspline(uH,uv+vec2(m,0),1.6).g,bspline(uH,uv-vec2(0,m),1.6).g-bspline(uH,uv+vec2(0,m),1.6).g)/.64; vec3 nf=normalize(vec3(mix(clamp(g1,-2.,2.)+1.1*lump,-wd.yz,on),1.));
        float cs=sat(dot(nf,-rd)), F=mix(.045,.02,on)+.95*pow(1.-max(cs,.15),5.), vis=.15+.85*li.b;
        col=mix(col,col*mix(vec3(.62,.70,.76),vec3(1.04),smoothstep(.15,.75,dot(col,vec3(.333)))),film*.8); // glassy: deeper shadows, less milk
        col=mix(col,col*mix(.72,1.25,smoothstep(-.5,.7,nf.y))*mix(vec3(1.),vec3(.93,.98,1.02),.7),on);  // light gathers in the lower half of a drop
        col+=(1.-col)*tone(studio(reflect(rd,nf),mix(.17,.0,on))*F*uExposure*vis)*max(film*.9,on);
      }
      // Drops resting against a thin edge of snow stand in front of it.
      col=mix(below,col,smoothstep(0.,.10,h.b+.02));
    } else col=below;
    if(uDebug==1) col=vec3(li.r); if(uDebug==2) col=vec3((h.r+ZB+h.g)/12.);
  }
  // Drops that hang from the lower edge.
  vec3 pw=ro+rd*(WZ-ro.z)/rd.z;
  if(front<WZ+1.&&all(lessThan(abs(pw.xy-WO),vec2(65.)))&&sdPlate(pw.xy)>-1.5){
    vec3 w=waterAt(pw.xy); if(w.x>.03) col=mix(col,tone(shadeHanging(pw.xy,w,rd,col/uExposure)*uExposure),smoothstep(.03,.12,w.x)*smoothstep(-.1,.6,WZ+w.x-front));
  }
  if(uGun.w>0.&&ok){ vec2 g=(hit.xy-uGun.xy)/uGun.z; col+=uGun.w*vec3(.30,.10,.02)*exp(-dot(g,g))*(.25+dot(col,vec3(.33))); } // the heat gun's own glow
  col=pow(max(col,0.),vec3(1./2.2));
  col+=(hash12(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.;
  o=vec4(col,1.);
}`;

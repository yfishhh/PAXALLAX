import {pointColor,maxColors} from './color-run.mjs'
import {instanceVertex} from './repeater-draw.mjs'
import {boardFragment} from './board/shader.mjs'
import {surfaceLight} from './lighting-shader.mjs'
// FBO row zero is the top scanline. Only the final display pass flips vertically.
export const planeVertex=`#version 300 es
precision highp float;
uniform mat4 viewModel;
${instanceVertex}
uniform bool hasRepeater;
uniform vec2 resolution,size,outExpand;
uniform float focal,orthoDepth;
uniform mat4 gridModel;
uniform vec4 tileA,tileB,tileTurn;
uniform ivec3 tileRange;
uniform highp int tileActive;
out vec4 tileFence;
out vec2 uv;
out vec3 vView;
void main(){
  vec2 raw=hasRepeater?corner:vec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 expSize=max(vec2(.01),outExpand);
  uv=(raw-.5)*expSize+.5;
  vec2 point=(raw-.5)*size*expSize;
  copyOpacity=1.;
  if(hasRepeater)point=transformCopy(point);
  vec4 v=viewModel*vec4(point,0.,1.);
  tileFence=vec4(0.);
  if(tileActive==2){
    // Transform the grid once with the parent and camera. Rotate only
    // each card's offset from its own centre, before projecting it.
    int cols=max(tileRange.z,1);
    ivec2 cell=tileRange.xy+ivec2(gl_InstanceID%cols,gl_InstanceID/cols);
    vec2 odd=vec2(abs(cell)%2);
    vec2 shift=tileB.z>.5?vec2(odd.y,0.):vec2(0.,odd.x);
    vec2 centre=tileA.xy-.5+(vec2(cell)-shift*tileB.y)*tileA.zw;
    vec2 local=(raw-.5)*tileA.zw;
    vec2 offset=mat2(tileTurn.xy,tileTurn.zw)*local;
    tileFence=vec4(offset/tileA.zw,(centre+offset)/expSize);
    v=gridModel*vec4(centre*size,0.,1.)+viewModel*vec4(local*size,0.,0.);
    uv=tileB.x>.5?mix(raw,1.-raw,odd):raw;
  }
  vView=v.xyz;
  gl_Position=orthoDepth>0.?vec4(2.*focal*v.xy/resolution,0.,orthoDepth):vec4(2.*focal*v.xy/resolution,v.z-1.,v.z);
}`
export const planeFragment=`#version 300 es
precision highp float;
uniform mat4 viewModel;
uniform sampler2D source,matte;
uniform vec2 size;
uniform vec3 depthPlane;
uniform float orthoDepth;
flat in float copyOpacity;
uniform vec4 mask,tileA,tileB;
uniform vec3 maskStyle;
uniform float alpha;
uniform highp int tileActive;
in vec4 tileFence;
uniform vec2 mirrorAxes;
${boardFragment}
#ifndef NO_SCENE_LIGHTS
${surfaceLight}
#endif
in vec2 uv;
in vec3 vView;
out vec4 outColor;
vec2 applyTile(vec2 coord,vec4 ta,vec4 tb){
  vec2 q=(coord-ta.xy)/max(vec2(.02),ta.zw)+.5;
  if(abs(tb.y)>.0001){
    if(tb.z>.5){
      float row=floor(q.y);
      if(mod(abs(row),2.)>=1.)q.x+=tb.y;
    }else{
      float col=floor(q.x);
      if(mod(abs(col),2.)>=1.)q.y+=tb.y;
    }
  }
  q=tb.x>.5?1.-abs(mod(q,2.)-1.):q-floor(q);
  return clamp(q,vec2(.0005),vec2(.9995));
}
void main(){
  if(tileActive==2&&any(greaterThan(abs(tileFence),vec4(.5))))discard;
  vec2 sampleUv=tileActive==1?applyTile(uv,tileA,tileB):tileActive==2?clamp(uv,vec2(.0005),vec2(.9995)):uv;
  float a=alpha*copyOpacity;
  if(maskStyle.x!=0.){
    vec2 d=abs((sampleUv-.5)*size-mask.xy);
    vec2 halfSize=max(mask.zw,vec2(.01));
    float sd=maskStyle.x==1.?max(d.x-halfSize.x,d.y-halfSize.y):(length(d/halfSize)-1.)*min(halfSize.x,halfSize.y);
    float b=max(max(fwidth(sd),.7),maskStyle.y);
    float g=1.-smoothstep(-b,b,sd);
    a*=mix(g,1.-g,maskStyle.z);
  }
  outColor=withBoard(mix(sampleUv,1.-sampleUv,mirrorAxes))*(a*texture(matte,sampleUv).a);
  if(outColor.a<.0001)discard;
  // Coplanar cards of different sizes must use the very same depth for
  // each fragment. Vertex interpolation loses that guarantee on oblique shots.
  if(orthoDepth>0.&&vView.z<.5)discard;
  gl_FragDepth=orthoDepth>0.||tileActive==2?.5/vView.z:clamp(.5*dot(depthPlane,vec3(gl_FragCoord.xy,1.)),0.,1.);
#ifndef NO_SCENE_LIGHTS
  if(lightCount>0||shadowPlate.a>=0.){
    vec3 n=normalize(cross(viewModel[0].xyz,viewModel[1].xyz));
    if(shadowPlate.a>=0.){outColor=catchShadow(vView,n,outColor.a);return;}
    vec3 lit=shade(outColor.rgb/max(outColor.a,.0001),n,vView,surfaceParams.x,surfaceParams.y,1.,linearize(emissionColor)*surfaceParams.w,false);
    outColor.rgb=lit*outColor.a;
  }
#endif
}`
export const screenVertex=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`
// The two stage attachments and the resolved track matte are aligned
// texel-for-texel. Leave quantization to the same RGBA8 destination as
// the general blend. In particular, do not round the product of two
// coverages by hand on partially covered glyphs.
export const normalFragment=`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D source,base,trackMatte;
uniform int lane;
uniform bool tracked;
out vec4 outColor;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 s=texelFetch(source,p,0),b=texelFetch(base,p,0);
  if(lane>=0)s=vec4(s[lane]);
  if(all(equal(s,vec4(0.)))){outColor=b;return;}
  if(tracked)s*=texelFetch(trackMatte,p,0).a;
  vec3 c=s.rgb/max(s.a,.00001);
  outColor=vec4(b.rgb*(1.-s.a)+s.rgb*(1.-b.a)+b.a*s.a*c,s.a+b.a*(1.-s.a));
}`

export const blendFragment=`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source,base,matte,trackMatte;
uniform int mode,trackMatteMode;
#ifdef SHUTTER_LANE
uniform int glowLane;
#endif
uniform float amount,trackMatteAlpha;
uniform bool adjust;
out vec4 outColor;
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 clipColor(vec3 c){
  float l=lum(c),n=min(min(c.r,c.g),c.b),x=max(max(c.r,c.g),c.b);
  if(n<0.)c=l+(c-l)*l/max(l-n,.00001);
  if(x>1.)c=l+(c-l)*(1.-l)/max(x-l,.00001);
  return clamp(c,0.,1.);
}
vec3 setLum(vec3 c,float l){return clipColor(c+(l-lum(c)));}
float sat(vec3 c){return max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);}
vec3 setSat(vec3 c,float s){
  float cmin=min(min(c.r,c.g),c.b),cmax=max(max(c.r,c.g),c.b);
  if(cmax<=cmin+.00001)return vec3(0.);
  return (c-cmin)*s/(cmax-cmin);
}
float softCh(float b,float s){
  if(s<=.5)return b-(1.-2.*s)*b*(1.-b);
  float d=b<=.25?((16.*b-12.)*b+4.)*b:sqrt(max(b,0.));
  return b+(2.*s-1.)*(d-b);
}
float vividCh(float b,float s){
  return s<.5?1.-min(1.,(1.-b)/max(2.*s,.0001)):min(1.,b/max(2.*(1.-s),.0001));
}
vec3 blend(vec3 b,vec3 s){
  if(mode==1)return min(b,s);
  if(mode==2)return b*s;
  if(mode==3)return 1.-min(vec3(1.),(1.-b)/max(s,vec3(.0001)));
  if(mode==4)return max(b+s-1.,vec3(0.));
  if(mode==5)return max(b,s);
  if(mode==6)return 1.-(1.-b)*(1.-s);
  if(mode==7)return min(vec3(1.),b/max(1.-s,vec3(.0001)));
  if(mode==8)return min(b+s,vec3(1.));
  if(mode==9)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));
  if(mode==10)return vec3(softCh(b.r,s.r),softCh(b.g,s.g),softCh(b.b,s.b));
  if(mode==11)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
  if(mode==12)return vec3(vividCh(b.r,s.r),vividCh(b.g,s.g),vividCh(b.b,s.b));
  if(mode==13)return clamp(b+2.*s-1.,0.,1.);
  if(mode==14)return mix(min(b,2.*s),max(b,2.*s-1.),step(.5,s));
  if(mode==15)return step(vec3(1.),b+s);
  if(mode==16)return abs(b-s);
  if(mode==17)return b+s-2.*b*s;
  if(mode==18)return max(b-s,vec3(0.));
  if(mode==19)return clamp(b/max(s,vec3(.0001)),0.,1.);
  if(mode==20)return setLum(setSat(s,sat(b)),lum(b));
  if(mode==21)return setLum(setSat(b,sat(s)),lum(b));
  if(mode==22)return setLum(s,lum(b));
  if(mode==23)return setLum(b,lum(s));
  return s;
}
void main(){
  vec4 b=texture(base,uv),s=texture(source,uv);
#ifdef SHUTTER_LANE
  s=vec4(s[glowLane]);
#endif
  float opacity=amount*texture(matte,uv).a;
  if(trackMatteMode>0){
    vec4 tm=texture(trackMatte,uv)*trackMatteAlpha;
    float m=(trackMatteMode==1||trackMatteMode==2)?tm.a:clamp(dot(tm.rgb,vec3(.2126,.7152,.0722)),0.,1.);
    if(trackMatteMode==2||trackMatteMode==4)m=1.-m;
    opacity*=clamp(m,0.,1.);
  }
  if(adjust&&mode==0){outColor=mix(b,s,opacity);return;}
  s*=opacity;
  vec3 c=blend(b.rgb/max(b.a,.00001),s.rgb/max(s.a,.00001));
  outColor=vec4(b.rgb*(1.-s.a)+s.rgb*(1.-b.a)+b.a*s.a*c,s.a+b.a*(1.-s.a));
}`

// 0: copy, 1..25: core, 26: defocus, 27..113: expanded shake/twitch, motion tile, warps, optics & 62 stylize effects (114 total = 112 specs + 2)
import {screenKeyShader} from './screen-key.mjs'
import {compileAtlas,v3Types} from './fx3/index.mjs'
const coreTypes=[
  // 0..9
  'copy','color','tint','mono','invert','fill','threshold','edge','radial','glitch',
  // 10..19
  'rgb','shake','zoom','blur','glow','shadow','vignette','grain','scan','pixel',
  // 20..29
  'halftone','mirror','chroma','streak','poster','lens','defocus','curves','exposure','hsl',
  // 30..39
  'splitTone','prism','bloom','spinBlur','sharpen','tile','turbulence','waveWarp','twirl','bulge',
  // 40..49
  'crt','vhs','kaleido','findEdges','sShake','sShakeImpact','sShakeTilt','sShakeZoom','twitch','twitchSlide',
  // 50..59
  'twitchLight','twitchColor','twitchScale','quakeX','quakeY','ripple','pinch','shear','polar','tritone',
  // 60..69
  'anamorphic','godRays','frosted','neonRim','inkOutline','sketch','blueprint','chalk','emboss','oilPaint',
  // 70..79
  'watercolor','woodcut','stainedGlass','crystallize','mosaicHex','cmykDots','lineScreen','crossScreen','dither','retro1bit',
  // 80..89
  'duotonePop','solarize','thermal','xray','nightVision','ledMatrix','lcdGrid','asciiDot','rgbScan','interlace',
  // 90..99
  'glitchBlock','pixelSort','signalTear','chromaDrift','cyberHud','speedLines','starburst','lightLeak','filmBurn','strobe',
  // 100..109
  'softFrame','cinemaBar','filmStrip','oldFilm','sepiaFilm','bleachBypass','dayForNight','mirrorQuad','mirrorDiag','sliceGrid',
  // 110..119
  'stripOffset','checkerFlip','splitScreen','rgbGrid','glowSource','glowAdd','jaws','venetian','clockWipe','irisWipe',
  // 120..129
  'levels','vibrance','liftGain','colorBalance','channelShift','filmic','falseColor','posterizeChannel','whiteBalance','opticalComp',
  // 130..139
  'bokeh','tiltShift','boxBlur','variableBlur','lensFlare','softFocus','colorFringe','ghostEcho','dropShadow','longShadow',
  // 140..149
  'innerShadow','glowEdge','blinds','lightShafts','lensDirt','spotlight','noiseWarp','flagWave','keystone','shockwave',
  // 150..159
  'squeeze','meshWarp','displaceMap','liquid','mirrorTunnel','bend','paper','ice','brushedMetal','crossHatch',
  // 160..171
  'neonGrid','hologram','tileCrack','riso','filmGate','projectorFlicker','dissolve','tileReveal','staticNoise','digitalRain',
  'stabilizer','screenKey'
]
export const fxTypes=[...coreTypes,...v3Types]

export const effectsFragment=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D source;
uniform int mode;
uniform float time;
uniform vec4 p,p2;
uniform vec2 p3,res;
uniform int useMotionField;
uniform mat3 stabH;
uniform vec2 stabFlow[35];
uniform vec3 colorA,colorB;

vec4 at(vec2 loc){return texture(source,clamp(loc,vec2(.0002),vec2(.9998)));}
vec2 wrapMirror(vec2 q,float m){return m>.5?1.-abs(mod(q,2.)-1.):clamp(q,vec2(.0002),vec2(.9998));}
vec4 atMirror(vec2 q,float m){return texture(source,clamp(wrapMirror(q,m),vec2(.0002),vec2(.9998)));}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float noise(vec2 q){
  vec3 q3=fract(vec3(q.xyx)*.1031);
  q3+=dot(q3,q3.yzx+33.33);
  return fract((q3.x+q3.y)*q3.z);
}
float n1(float x,float s){
  float i=floor(x),f=fract(x);
  f=f*f*(3.-2.*f);
  return mix(noise(vec2(i,s)),noise(vec2(i+1.,s)),f)*2.-1.;
}
float fbm1(float x,float s){
  return n1(x,s)*.6+n1(x*2.13+5.7,s+13.)*.28+n1(x*4.31+11.3,s+29.)*.12;
}
float vnoise(vec2 q){
  vec2 i=floor(q),f=fract(q);
  f=f*f*(3.-2.*f);
  return mix(mix(noise(i),noise(i+vec2(1.,0.)),f.x),mix(noise(i+vec2(0.,1.)),noise(i+vec2(1.,1.)),f.x),f.y);
}
vec2 direction(float a){return vec2(cos(radians(a)),sin(radians(a)));}
vec3 hueShift(vec3 c,float deg){
  float a=radians(deg),cs=cos(a),sn=sin(a);
  vec3 k=vec3(.57735027);
  return c*cs+cross(k,c)*sn+k*dot(k,c)*(1.-cs);
}
vec2 rotUv(vec2 q,float deg,vec2 aspect){
  float a=radians(deg),cs=cos(a),sn=sin(a);
  vec2 r=(q-.5)*aspect;
  return vec2(r.x*cs-r.y*sn,r.x*sn+r.y*cs)/aspect+.5;
}
// Shared 18-tap golden-angle disk sampler (compiles once in HLSL)
vec4 diskSample(vec2 org,float radPx,float thresh){
  vec4 b=vec4(0.);
  for(int i=0;i<18;i++){
    float f=float(i)+.5;
    vec2 d=direction(f*137.508)*sqrt(f/18.)*radPx/res;
    vec4 s=at(org+d);
    b+=thresh>0.?s*smoothstep(thresh-.13,thresh+.13,luma(s.rgb)):s;
  }
  return b/18.;
}
// Shared 15-tap linear/radial blur sampler
vec4 lineSample(vec2 org,vec2 delta,bool centered,float thresh){
  vec4 b=vec4(0.);
  for(int i=0;i<15;i++){
    float u=float(i)/14.-(centered?.5:0.);
    vec4 s=at(org-delta*u);
    b+=thresh>0.?s*smoothstep(thresh-.12,thresh+.12,luma(s.rgb)):s;
  }
  return b/15.;
}
float edgeMag(vec2 q,float w){
  vec2 d=w/res;
  vec3 gx=at(q+vec2(d.x,0)).rgb-at(q-vec2(d.x,0)).rgb;
  vec3 gy=at(q+vec2(0,d.y)).rgb-at(q-vec2(0,d.y)).rgb;
  return length(gx)+length(gy);
}
float bayer4(vec2 px){
  ivec2 q=ivec2(mod(floor(px),4.));
  int idx=q.y*4+q.x;
  int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  return (float(m[idx])+.5)/16.;
}

${screenKeyShader}
void main(){
  vec4 src=at(uv);
  vec3 c=src.rgb/max(src.a,.00001);
  float a=src.a;
  vec2 loc=uv*res,center=uv-.5,aspect=vec2(res.x/max(1.,res.y),1.);

  if(mode==171){outColor=keyScreen(src,uv);return;}
  // 26: Camera Depth of Field disk kernel
  if(mode==26){
    float radius=min(96.,abs(dot(vec3(center,1.),p.xyz)));
    if(radius<.42){outColor=src;return;}
    int n=radius>18.?56:28;
    float seed=noise(gl_FragCoord.xy)*6.283185;
    vec2 r=vec2(cos(seed),sin(seed));
    mat2 spin=mat2(-.73736888,.67549029,-.67549029,-.73736888);
    vec4 sum=vec4(0.);
    for(int i=0;i<56;i++){
      if(i>=n)break;
      sum+=at(uv+r*(radius*sqrt((float(i)+.5)/float(n)))/res);
      r=spin*r;
    }
    outColor=sum/float(n);return;
  }

  // === 44..54: Camera impulses and signal cuts ===
  if(mode==44){ // sShake: amp, freq, rotDeg, zoomPct, wx, wy, mirror, rgbSplit
    float t=time*p.y;
    vec2 shift=vec2(fbm1(t,3.)*(p2.x*.01),fbm1(t+17.3,9.)*(p2.y*.01))*p.x/res;
    float ang=fbm1(t*.85+41.,21.)*p.z;
    float zm=1.-fbm1(t*1.15+73.,37.)*(p.w*.005);
    vec2 q=rotUv((uv-.5)*zm+.5-shift,ang,aspect);
    float mir=p2.z;
    if(p2.w>.2){
      float peak=clamp(length(shift*res)/max(1.,p.x),0.,1.5);
      vec2 cd=vec2(p2.w*peak/res.x,0.);
      vec4 sL=atMirror(q-cd,mir),sC=atMirror(q,mir),sR=atMirror(q+cd,mir);
      outColor=vec4(sL.r,sC.g,sR.b,max(sC.a,max(sL.a,sR.a)));return;
    }
    outColor=atMirror(q,mir);return;
  }
  if(mode==45){ // sShakeImpact: amp, decay, freq, rot, period, mirror
    float cyc=mod(time,max(.1,p2.x));
    float env=exp(-cyc*max(.2,p.y));
    float t=time*p.z;
    vec2 shift=vec2(fbm1(t,5.),fbm1(t+11.,15.))*(p.x*env)/res;
    vec2 q=rotUv((uv-.5)*(1.-env*.08)+.5-shift,fbm1(t,27.)*p.w*env,aspect);
    outColor=atMirror(q,p2.y);return;
  }
  if(mode==46){ // sShakeTilt: deg, shiftPx, freq, mirror
    float t=time*p.z;
    vec2 q=rotUv(uv-vec2(fbm1(t,4.),fbm1(t,12.))*p.y/res,fbm1(t,33.)*p.x,aspect);
    outColor=atMirror(q,p.w);return;
  }
  if(mode==47){ // sShakeZoom: zoomPct, freq, rgbPx, mirror
    float t=time*p.y,w=fbm1(t,8.);
    vec2 q=(uv-.5)/(1.+abs(w)*p.x*.01)+.5;
    vec2 cd=(q-.5)*(p.z*abs(w)/res.x)*3.;
    vec4 sL=atMirror(q-cd,p.w),sC=atMirror(q,p.w),sR=atMirror(q+cd,p.w);
    outColor=vec4(sL.r,sC.g,sR.b,sC.a);return;
  }
  if(mode==48){ // combined slide, light, channels, scale
    float slot=floor(time*p.w),trig=step(1.-p2.x*.01,noise(vec2(slot,7.3)));
    if(trig<.5){outColor=src;return;}
    float sub=noise(vec2(slot,19.1))*2.-1.;
    float band=floor(uv.y*(8.+noise(vec2(slot,3.))*16.));
    float rowOff=(noise(vec2(band,slot))-.5)*2.*step(.45,noise(vec2(band+9.,slot)));
    float zm=1.-noise(vec2(slot,51.))*.14;
    vec2 q=(uv-.5)*zm+.5+vec2((sub*.65+rowOff*.65)*p.x/res.x,(noise(vec2(slot,31.))-.5)*p.x*.35/res.y);
    vec2 cd=vec2(p.z*(.4+abs(sub))/res.x,0.);
    vec4 sL=atMirror(q-cd,p2.y),sC=atMirror(q,p2.y),sR=atMirror(q+cd,p2.y);
    vec3 col=vec3(sL.r,sC.g,sR.b)*(1.+p.y*.01*noise(vec2(slot,83.))*1.6);
    outColor=vec4(clamp(col,0.,1.),max(sC.a,sL.a));return;
  }
  if(mode==49){ // twitchSlide: dist, slices, prob, rate, mirror
    float slot=floor(time*p.w),trig=step(1.-p.z*.01,noise(vec2(slot,4.1)));
    if(trig<.5){outColor=src;return;}
    float b=floor(uv.y*max(1.,p.y));
    float dx=(noise(vec2(b,slot))*2.-1.)*step(.35,noise(vec2(b+13.,slot)))*p.x/res.x;
    outColor=atMirror(uv+vec2(dx,0.),p2.x);return;
  }
  if(mode==50){ // twitchLight: flashPct, warmth, rate, prob
    float slot=floor(time*p.z),trig=step(1.-p.w*.01,noise(vec2(slot,9.7)));
    float burst=trig*(.35+.65*noise(vec2(slot,21.4)));
    c=c*exp2(burst*p.x*.022)+vec3(.18,.04,-.14)*(p.y*.01*burst);
  }else if(mode==51){ // twitchColor: splitPx, hueDeg, rate, prob
    float slot=floor(time*p.z),trig=step(1.-p.w*.01,noise(vec2(slot,14.2)));
    if(trig<.5){outColor=src;return;}
    vec2 cd=direction(noise(vec2(slot,5.))*360.)*(p.x/res);
    vec4 u=atMirror(uv-cd,1.),v=atMirror(uv+cd,1.);
    vec3 col=hueShift(vec3(u.r,src.g,v.b),(noise(vec2(slot,33.))*2.-1.)*p.y);
    outColor=vec4(clamp(col,0.,1.),max(a,u.a));return;
  }else if(mode==52){ // twitchScale: jumpPct, rate, prob, mirror
    float slot=floor(time*p.y),trig=step(1.-p.z*.01,noise(vec2(slot,27.)));
    if(trig<.5){outColor=src;return;}
    float s=1.+(noise(vec2(slot,63.))>.35?1.:-.45)*p.x*.01*noise(vec2(slot,41.));
    outColor=atMirror((uv-.5)/max(.15,s)+.5,p.w);return;
  }else if(mode==53){ // quakeX
    outColor=atMirror(uv+vec2(sin(time*p.y*6.283)*fbm1(time*p.y*.5,3.)*p.x/res.x,0.),p.z);return;
  }else if(mode==54){ // quakeY
    outColor=atMirror(uv+vec2(0.,abs(sin(time*p.y*3.1416))*p.x/res.y-.35*p.x/res.y),p.z);return;
  }

  // === 1..43: Core & Optical / Distort (tiling at mode 35) ===
  else if(mode==1){
    c=(c-.5)*(1.+p.y*.01)+.5+p.x*.01;
    c=mix(vec3(luma(c)),c,1.+p.z*.01)+vec3(.23,.045,-.26)*p.w*.01;
  }else if(mode==2){c=mix(c,mix(colorA,colorB,luma(c)),p.x*.01);}
  else if(mode==3){c=mix(c,vec3(luma(c)),p.x*.01);}
  else if(mode==4){c=mix(c,1.-c,p.x*.01);}
  else if(mode==5){c=mix(c,colorA,p.x*.01);}
  else if(mode==6){
    float q=max(.0001,p.y*.01);
    c=mix(colorA,colorB,smoothstep(.01*p.x-q,.01*p.x+q,luma(c)));
  }else if(mode==7){
    c=mix(colorA,colorB,clamp(edgeMag(uv,p.x)*p.y,0.,1.));
  }else if(mode==8){
    float t=atan(center.y,center.x)*.159155+.5;
    float seed=noise(vec2(floor(t*p.y),floor(time*18.)));
    float beam=smoothstep(.26,.94,seed)*smoothstep(.12,.5,abs(fract(t*p.y)-.5));
    beam*=smoothstep(.004*p.z,.48+seed*.13,length(center));
    c=mix(c,colorA,beam*p.x*.01);
  }else if(mode==9){
    float seed=noise(vec2(floor(uv.y*p.y),floor(time*p.z)));
    outColor=at(uv+vec2((seed*2.-1.)*p.x*step(.54,seed)/res.x,0.));return;
  }else if(mode==10){
    vec2 d=direction(p.y)*p.x/res;
    vec4 u=at(uv-d),v=at(uv+d);
    outColor=vec4(u.r,src.g,v.b,max(a,max(u.a,v.a)));return;
  }else if(mode==11){
    vec2 d=vec2(sin(time*6.81*p.y+.2),cos(time*5.38*p.y+4.))*p.x/res;
    outColor=atMirror(center*(1.-2.*p.x/min(res.x,res.y))+.5+d,1.);return;
  }else if(mode==12||mode==23){
    vec2 delta=mode==12?(uv-p.yz*.01)*p.x*.01:direction(p.y)*p.x/res;
    outColor=lineSample(uv,delta,mode==23,-1.);return;
  }else if(mode==13){
    vec2 delta=p.xy/res;
    vec4 b=src*.199676;
    for(int i=1;i<7;i++){
      float f=float(i);
      vec2 d=delta*f/3.;
      b+=(at(uv+d)+at(uv-d))*exp(-f*f*.125)*.199676;
    }
    outColor=b;return;
  }else if(mode==14){
    vec4 b=diskSample(uv,p.y,p.z*.01)*(p.x*.01);
    outColor=vec4(min(vec3(1.),src.rgb+b.rgb),min(1.,a+b.a));return;
  }else if(mode==15){
    vec4 b=diskSample(uv-p.xy/res,p.z,-1.);
    vec4 sh=vec4(colorA,1.)*b.a*p.w*.01;
    outColor=src+(1.-a)*sh;return;
  }else if(mode==16){
    c*=1.-p.x*.01*smoothstep(.004*p.y,.73,length(center));
  }else if(mode==17){
    c+=vec3((noise(floor(loc)+floor(48.*time)*28.39)-.5)*p.x*.01);
  }else if(mode==18){
    c*=1.-p.x*.01*step(.55,fract(loc.y/max(1.,p.y)));
  }else if(mode==19){
    outColor=at((floor(loc/max(1.,p.x))+.5)*max(1.,p.x)/res);return;
  }else if(mode==20){
    float d=length(fract(loc/p.x)-.5);
    float r=sqrt(max(0.,1.-luma(c)))*.66;
    c=mix(c,mix(colorA,colorB,smoothstep(r-.045,r+.045,d)),p.y*.01);
  }else if(mode==21){
    outColor=at(p.x<.5?vec2(1.-uv.x,uv.y):vec2(uv.x,1.-uv.y));return;
  }else if(mode==22){
    a*=smoothstep(p.x*.01,(p.x+p.y)*.01,distance(c,colorA));
  }else if(mode==24){c=floor(c*p.x+.5)/p.x;}
  else if(mode==25){
    outColor=at(.5+center*(1.+p.x*.02*(dot(center,center)-.25)));return;
  }else if(mode==27){
    vec3 x=clamp(c,0.,1.);
    c=mix(x,x*x*(3.-2.*x),(p.x+p.y)*.005);
    c=pow(max(c,vec3(0.)),vec3(exp((p.x-p.y)*.006-p.z*.008)));
  }else if(mode==28){
    c=pow(max(vec3(0.),c*exp2(p.x)+p.z*.01),vec3(1./max(.15,p.y)));
  }else if(mode==29){
    c=hueShift(c,p.x);
    float l=luma(c),sc=max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);
    c=mix(vec3(l),c,1.+(p.y>=0.?p.y*.01*(1.-sc*.65):p.y*.01))+p.z*.01;
  }else if(mode==30){
    float l=clamp(luma(c)-p.x*.005,0.,1.);
    vec3 tone=mix(colorA,colorB,smoothstep(.15,.85,l));
    c=mix(c,clamp(c+tone-.5,0.,1.),p.y*.01);
    c=mix(c,tone*l*1.45,p.y*.0045);
  }else if(mode==31){
    vec2 dir=(uv-p.yz*.01)*p.x*.0022;
    vec3 acc=vec3(0.),wsum=vec3(0.);float aa=0.;
    for(int i=-3;i<=3;i++){
      float t=float(i)/3.;vec4 s=at(uv+dir*t);
      vec3 w=clamp(vec3(1.-abs(t+.75)*1.4,1.-abs(t)*1.5,1.-abs(t-.75)*1.4),0.,1.)+.05;
      acc+=s.rgb*w;wsum+=w;aa=max(aa,s.a);
    }
    outColor=vec4(clamp(acc/wsum,0.,1.),aa);return;
  }else if(mode==32){
    vec4 b=diskSample(uv,p.y,.55);
    vec3 glowRgb=b.rgb*mix(vec3(1.),vec3(1.,.42,.24),p.z*.01)*(p.x*.012);
    outColor=vec4(1.-(1.-src.rgb)*(1.-clamp(glowRgb,0.,1.)),min(1.,a+b.a*p.x*.006));return;
  }else if(mode==33){
    vec2 piv=p.yz*.01,rel=(uv-piv)*aspect;
    vec4 sum=vec4(0.);
    for(int i=-7;i<=7;i++){
      float ang=radians(p.x)*float(i)/14.,cs=cos(ang),sn=sin(ang);
      sum+=at(vec2(rel.x*cs-rel.y*sn,rel.x*sn+rel.y*cs)/aspect+piv);
    }
    outColor=sum/15.;return;
  }else if(mode==34){
    vec2 d=p.y/res;
    vec4 blur4=(at(uv+vec2(d.x,0))+at(uv-vec2(d.x,0))+at(uv+vec2(0,d.y))+at(uv-vec2(0,d.y)))*.25;
    outColor=clamp(src+(src-blur4)*(p.x*.018),0.,1.);return;
  }else if(mode==35){ // Animated mirror tiling (screen/adjustment pass)
    vec2 outHalf=max(vec2(.001),p2.xy*.005);
    if(abs(center.x)>outHalf.x||abs(center.y)>outHalf.y){outColor=vec4(0.);return;}
    vec2 q=(uv-p.xy*.01)/max(vec2(.02),p.zw*.01)+.5;
    float ph=p2.w/360.;
    if(abs(ph)>.0001){
      if(p3.x>.5){float r=floor(q.y);if(mod(abs(r),2.)>=1.)q.x+=ph;}
      else{float cl=floor(q.x);if(mod(abs(cl),2.)>=1.)q.y+=ph;}
    }
    q=p2.z>.5?1.-abs(mod(q,2.)-1.):q-floor(q);
    outColor=at(q);return;
  }else if(mode==36){
    vec2 q=uv*p.y+vec2(time*p.z*.7,-time*p.z*.55);
    float nx=vnoise(q)*2.-1.+(vnoise(q*2.13+7.1)-.5);
    float ny=vnoise(q+vec2(19.3,41.7))*2.-1.+(vnoise(q*2.13+23.4)-.5);
    outColor=atMirror(uv+vec2(nx,ny)*p.x/res,1.);return;
  }else if(mode==37){
    vec2 dir=direction(p.w),perp=vec2(-dir.y,dir.x);
    float phase=dot(loc,dir)*6.283185/max(8.,p.y)-time*p.z*3.14159;
    outColor=atMirror(uv+perp*(sin(phase)*p.x)/res,1.);return;
  }else if(mode==38){
    vec2 piv=p.zw*.01,rel=(uv-piv)*aspect;
    float r=max(.01,p.y*.01*aspect.x),dist=length(rel);
    if(dist<r){
      float pct=(r-dist)/r,ang=pct*pct*radians(p.x),cs=cos(ang),sn=sin(ang);
      rel=vec2(rel.x*cs-rel.y*sn,rel.x*sn+rel.y*cs);
    }
    outColor=at(rel/aspect+piv);return;
  }else if(mode==39){
    vec2 piv=p.zw*.01,rel=(uv-piv)*aspect;
    float r=max(.01,p.y*.01*aspect.x),dist=length(rel);
    if(dist<r&&dist>.0001){
      float u=dist/r,k=p.x*.01;
      rel*=(k>=0.?pow(u,1.+k*1.4):pow(u,1./(1.-k*1.4)))/u;
    }
    outColor=at(rel/aspect+piv);return;
  }else if(mode==40){
    vec2 q=center*(1.+dot(center,center)*p.x*.008)+.5;
    if(q.x<0.||q.x>1.||q.y<0.||q.y>1.){outColor=vec4(0.,0.,0.,a);return;}
    vec4 s=at(q);vec3 col=s.rgb/max(s.a,.00001);
    float sl=.78+.22*sin(q.y*res.y*3.14159);
    int sub=int(mod(q.x*res.x,3.));
    vec3 m3=sub==0?vec3(1.12,.88,.88):sub==1?vec3(.88,1.12,.88):vec3(.88,.88,1.12);
    col*=mix(vec3(1.),m3*sl,p.y*.01)*(1.-p.z*.01*smoothstep(.72,1.03,max(abs(q.x-.5),abs(q.y-.5))*2.));
    outColor=vec4(clamp(col,0.,1.)*s.a,s.a);return;
  }else if(mode==41){
    float t=floor(time*24.),band=smoothstep(.92,1.,sin(uv.y*9.-time*3.4+noise(vec2(t,1.))*6.));
    float tear=(noise(vec2(floor(uv.y*95.),t))-.5)*p.x*.04*(.25+band*2.2);
    vec2 q=vec2(uv.x+tear,uv.y),bleed=vec2(p.y/res.x,0.);
    vec4 yS=at(q),cL=at(q-bleed),cR=at(q+bleed);
    vec3 ch=(cL.rgb+cR.rgb)*.5,col=clamp(ch+(luma(yS.rgb)-luma(ch)),0.,1.);
    col+=vec3(step(.986,noise(vec2(floor(uv.y*res.y*.5),t*3.7)))*noise(vec2(uv.x*40.,t))*p.z*.008);
    outColor=vec4(clamp(col,0.,1.)*max(yS.a,cL.a),max(yS.a,cL.a));return;
  }else if(mode==42){
    vec2 rel=center*aspect;float r=length(rel),ang=atan(rel.y,rel.x)+radians(p.y);
    float sec=6.2831853/max(2.,floor(p.x+.5));
    ang=mod(ang,sec);if(ang>sec*.5)ang=sec-ang;
    outColor=at(vec2(cos(ang),sin(ang))*r/aspect+.5);return;
  }else if(mode==43){
    c=c*(p.y*.01)+colorA*clamp(edgeMag(uv,1.5)*p.x*.022,0.,1.5);
  }

  // === 55..62: Extra Warps, Grading & Optics ===
  else if(mode==55){ // ripple
    vec2 piv=vec2(p.w,p2.x)*.01,rel=(uv-piv)*aspect;
    float d=length(rel),w=sin(d*p.y*3.1416-time*p.z*4.)*exp(-d*1.8);
    outColor=atMirror(uv+(rel/max(.001,d))*(w*p.x/res.x),1.);return;
  }else if(mode==56){ // pinch
    vec2 rel=center*aspect;float d=length(rel),r=max(.05,p.y*.01);
    if(d<r){float u=d/r;rel*=mix(1.,u*u,p.x*.01);}
    outColor=atMirror(rel/aspect+.5,1.);return;
  }else if(mode==57){ // shear
    outColor=atMirror(uv+vec2(center.y*p.x*.01,center.x*p.y*.01),p.z);return;
  }else if(mode==58){ // polar
    vec2 rel=center*aspect;
    vec2 pol=vec2(fract(atan(rel.y,rel.x)/6.2831853+.5+p.y/360.),clamp(length(rel)*1.42,0.,1.));
    outColor=at(mix(uv,pol,p.x*.01));return;
  }else if(mode==59){ // tritone
    float l=luma(c),mid=clamp(p.x*.01,.05,.95);
    vec3 tri=l<mid?mix(colorA,colorB,l/mid):mix(colorB,vec3(1.,.98,.94),(l-mid)/(1.-mid));
    c=mix(c,tri,p.y*.01);
  }else if(mode==60){ // anamorphic horizontal streak flare
    vec4 fl=lineSample(uv,vec2(p.x*2./res.x,0.),true,p.z*.01);
    vec3 flare=fl.rgb*colorA*(p.y*.018);
    outColor=vec4(1.-(1.-src.rgb)*(1.-clamp(flare,0.,1.)),min(1.,a+fl.a*.25));return;
  }else if(mode==61){ // godRays
    vec2 delta=(uv-p.zw*.01)*(p.y*.01);
    vec4 rays=lineSample(uv,delta,false,.48);
    vec3 col=src.rgb+rays.rgb*colorA*(p.x*.014);
    outColor=vec4(clamp(col,0.,1.),min(1.,a+rays.a*.2));return;
  }else if(mode==62){ // frosted glass
    vec2 jit=vec2(noise(loc*.7)-.5,noise(loc*.7+31.)-.5)*p.x/res;
    vec4 s1=at(uv+jit),s2=diskSample(uv+jit*.4,p.x*.35,-1.);
    outColor=mix(s1,s2,p.y*.01);return;
  }

  // === 63..113: Massive Stylize Collection ===
  else if(mode==63){ // neonRim (dual cyber neon edge)
    vec2 d=p.x/res;
    float gx=luma(at(uv+vec2(d.x,0)).rgb)-luma(at(uv-vec2(d.x,0)).rgb);
    float gy=luma(at(uv+vec2(0,d.y)).rgb)-luma(at(uv-vec2(0,d.y)).rgb);
    float mag=clamp(length(vec2(gx,gy))*p.y*.03,0.,1.5);
    vec3 rim=mix(colorA,colorB, clamp(gx*2.+.5,0.,1.))*mag;
    c=c*(p.z*.01)+rim;
  }else if(mode==64){ // inkOutline (manga ink over brightened paper)
    float e=smoothstep(.12,.48,edgeMag(uv,p.x)*1.8);
    c=mix(clamp(c+p.z*.01,0.,1.),colorA,e*p.y*.01);
  }else if(mode==65){ // sketch (crosshatch pencil)
    float l=luma(c),sc=max(4.,p.x);
    float h1=abs(fract((loc.x+loc.y)/sc)-.5),h2=abs(fract((loc.x-loc.y)/sc)-.5),h3=abs(fract(loc.y/(sc*.7))-.5);
    float ink=0.;
    if(l<.72)ink=max(ink,1.-smoothstep(.08,.2,h1));
    if(l<.46)ink=max(ink,1.-smoothstep(.08,.22,h2));
    if(l<.24)ink=max(ink,1.-smoothstep(.1,.25,h3));
    ink=clamp(ink+edgeMag(uv,1.5)*(p.z*.015),0.,1.)*(p.y*.01);
    c=mix(colorA,colorB,ink);
  }else if(mode==66){ // blueprint
    float g1=1.-smoothstep(0.,1.2,min(mod(loc.x,p.y),mod(loc.y,p.y)));
    float g2=1.-smoothstep(0.,1.5,min(mod(loc.x,p.y*5.),mod(loc.y,p.y*5.)));
    float line=clamp(edgeMag(uv,p.x)*2.4+(g1*.35+g2*.75)*(p.z*.01),0.,1.);
    c=mix(colorA,colorB,line);
  }else if(mode==67){ // chalk
    float gran=.45+.75*vnoise(loc*.45);
    float line=clamp(edgeMag(uv,p.x)*2.3*mix(1.,gran,p.y*.01),0.,1.);
    c=mix(colorA,colorB,line);
  }else if(mode==68){ // emboss
    vec2 d=direction(p.y)*p.x/res;
    vec3 diff=at(uv+d).rgb-at(uv-d).rgb;
    vec3 relief=vec3(.5+dot(diff,vec3(.55)));
    c=mix(relief,c*relief*1.8,p.z*.01);
  }else if(mode==69){ // oilPaint (stylized bilateral / quantized brush)
    vec4 b=diskSample(uv,p.x*1.4,-1.);
    vec3 bc=b.rgb/max(b.a,.0001);
    float lv=max(2.,p.y);
    c=floor(bc*lv+.5)/lv;
  }else if(mode==70){ // watercolor
    vec2 warp=vec2(vnoise(loc*.035)-.5,vnoise(loc*.035+19.)-.5)*p.x/res;
    vec4 b=diskSample(uv+warp,p.x*.8,-1.);
    vec3 wc=b.rgb/max(b.a,.0001);
    wc-=vec3(edgeMag(uv+warp,2.)*p.y*.006);
    wc+=(vnoise(loc*.35)-.5)*(p.z*.0015);
    c=wc;
  }else if(mode==71){ // woodcut
    float wave=sin((loc.x*.7+loc.y+vnoise(loc*.04)*p.z*.8)*3.1416/max(2.,36.-p.x*.6))*.16;
    float cut=step(p.y*.01,luma(c)+wave);
    c=mix(colorA,colorB,cut);
  }else if(mode==72){ // stainedGlass (Voronoi cellular lead lines)
    float sz=max(6.,p.x);vec2 g=floor(loc/sz),f=fract(loc/sz);
    float d1=8.,d2=8.;vec2 best=vec2(0.);
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 nb=vec2(float(x),float(y));
      vec2 pt=nb+vec2(noise(g+nb),noise(g+nb+37.))*.85;
      float d=length(pt-f);
      if(d<d1){d2=d1;d1=d;best=g+pt;}else if(d<d2)d2=d;
    }
    vec4 cell=at(best*sz/res);
    float lead=smoothstep(p.y*.004,p.y*.004+.04,d2-d1);
    c=mix(colorA,cell.rgb/max(cell.a,.0001),lead);
  }else if(mode==73){ // crystallize
    float sz=max(5.,p.x);vec2 g=floor(loc/sz),f=fract(loc/sz);
    float d1=8.;vec2 best=vec2(0.);float shade=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 nb=vec2(float(x),float(y));
      vec2 pt=nb+vec2(noise(g+nb),noise(g+nb+53.))*.9;
      float d=length(pt-f);
      if(d<d1){d1=d;best=g+pt;shade=noise(g+nb+91.)-.5;}
    }
    vec4 cell=at(best*sz/res);
    c=cell.rgb/max(cell.a,.0001)*(1.+shade*p.y*.008);
  }else if(mode==74){ // mosaicHex
    float sz=max(5.,p.x);
    vec2 s=vec2(1.,1.7320508)*sz;
    vec2 aC=mod(loc,s)-s*.5,bC=mod(loc-s*.5,s)-s*.5;
    vec2 gv=dot(aC,aC)<dot(bC,bC)?aC:bC;
    vec2 cnt=loc-gv;
    vec4 cell=at(cnt/res);
    float hexD=max(abs(gv.x),abs(gv.x)*.5+abs(gv.y)*.8660254)/(sz*.5);
    float border=1.-smoothstep(1.-p.y*.01-.06,1.-p.y*.01,hexD);
    c=cell.rgb/max(cell.a,.0001)*(.25+.75*border);
  }else if(mode==75){ // cmykDots
    float sp=max(3.,p.x);vec2 off=vec2(p.y)/res;
    vec3 colC=at(uv+off).rgb,colM=at(uv-off).rgb,colY=src.rgb;
    float dC=step(length(fract(rotUv(uv,15.,vec2(1.))*res/sp)-.5),(1.-colC.r)*.62);
    float dM=step(length(fract(rotUv(uv,75.,vec2(1.))*res/sp)-.5),(1.-colM.g)*.62);
    float dY=step(length(fract(uv*res/sp)-.5),(1.-colY.b)*.62);
    float dK=step(length(fract(rotUv(uv,45.,vec2(1.))*res/sp)-.5),(1.-luma(c))*.52);
    vec3 paper=mix(vec3(1.),vec3(.97,.94,.87),p.z*.01);
    c=paper*vec3(1.-dC*.85,1.-dM*.85,1.-dY*.85)*(1.-dK*.88);
  }else if(mode==76){ // lineScreen
    vec2 dir=direction(p.y);
    float wave=.5+.5*sin(dot(loc,dir)*6.283185/max(2.,p.x));
    float ink=smoothstep(wave-.12,wave+.12,luma(c));
    c=mix(c,mix(colorA,colorB,ink),p.z*.01);
  }else if(mode==77){ // crossScreen
    float sp=max(3.,p.x);
    float gx=abs(fract(loc.x/sp)-.5),gy=abs(fract(loc.y/sp)-.5);
    float w=(1.-luma(c))*(p.y*.0075);
    float ink=1.-smoothstep(w-.05,w+.05,min(gx,gy));
    c=mix(colorB,colorA,ink);
  }else if(mode==78){ // dither (Bayer 4x4)
    float px=max(1.,floor(p.x));
    vec4 s=at((floor(loc/px)+.5)*px/res);
    vec3 sc=s.rgb/max(s.a,.0001);
    float lv=max(2.,p.y),thr=(bayer4(floor(loc/px))-.5)/lv;
    c=floor(clamp(sc+thr,0.,1.)*(lv-1.)+.5)/(lv-1.);
  }else if(mode==79){ // retro1bit
    float px=max(1.,floor(p.x));
    vec4 s=at((floor(loc/px)+.5)*px/res);
    float l=luma(s.rgb/max(s.a,.0001))+p.y*.01;
    c=mix(colorA,colorB,step(bayer4(floor(loc/px)),l));
  }else if(mode==80){ // duotonePop
    float l=luma(c);
    float cut=smoothstep(.5-(1.-p.x*.01)*.45,.5+(1.-p.x*.01)*.45,l);
    float dots=step(length(fract(loc/8.)-.5),l*.65)*(p.y*.01);
    c=mix(colorA,colorB,clamp(cut+dots*.4,0.,1.));
  }else if(mode==81){ // solarize
    float thr=p.x*.01;
    vec3 sol=mix(c,1.-c,step(thr,c));
    c=mix(c,sol,p.y*.01);
  }else if(mode==82){ // thermal
    float l=fract(clamp(luma(c)+p.x*.01,0.,1.));
    vec3 th=l<.25?mix(vec3(.03,.02,.18),vec3(.38,.05,.55),l*4.):
            l<.5?mix(vec3(.38,.05,.55),vec3(.92,.18,.12),(l-.25)*4.):
            l<.75?mix(vec3(.92,.18,.12),vec3(1.,.74,.08),(l-.5)*4.):
            mix(vec3(1.,.74,.08),vec3(1.,.99,.92),(l-.75)*4.);
    th*=(1.-p.y*.004*abs(sin(l*38.)));
    c=th;
  }else if(mode==83){ // xray
    float inv=pow(1.-luma(c),max(.2,1.+p.x*.008));
    float rim=edgeMag(uv,1.8)*(p.y*.012);
    c=mix(colorA,colorB,clamp(inv*.85+rim,0.,1.));
  }else if(mode==84){ // nightVision
    float l=pow(max(0.,luma(c)),.75);
    l+=(noise(floor(loc)+floor(time*30.)*17.)-.5)*(p.x*.006);
    l*=1.-(p.y*.005)*step(.5,fract(loc.y/4.));
    l*=1.-(p.z*.01)*smoothstep(.28,.75,length(center*aspect*.85));
    c=mix(colorA,colorB,clamp(l*1.25,0.,1.));
  }else if(mode==85){ // ledMatrix
    float sp=max(3.,p.x);
    vec2 cell=(floor(loc/sp)+.5)*sp;
    vec4 s=at(cell/res);
    float d=length((loc-cell)/sp)*2.;
    float r=p.y*.01;
    float bulb=1.-smoothstep(r*.75,r*1.05,d);
    c=(s.rgb/max(s.a,.0001))*bulb*(1.+p.z*.008*(1.-d));
  }else if(mode==86){ // lcdGrid
    float sp=max(2.,p.x);
    vec4 s=at((floor(loc/sp)+.5)*sp/res);
    vec2 f=fract(loc/sp);
    float grid=smoothstep(0.,.18,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
    c=(s.rgb/max(s.a,.0001))*mix(1.,grid,p.y*.01);
  }else if(mode==87){ // asciiDot (procedural glyph bitmasks by luminance)
    float sp=max(4.,floor(p.x));
    vec2 cell=(floor(loc/sp)+.5)*sp,f=fract(loc/sp)-.5;
    vec4 s=at(cell/res);
    float l=luma(s.rgb/max(s.a,.0001));
    float d1=abs(f.x),d2=abs(f.y), ring=abs(length(f)-.3);
    float glyph=l<.16?0.:l<.34?step(length(f),.16):l<.52?1.-smoothstep(.05,.12,min(d1,d2)):
                l<.72?1.-smoothstep(.05,.12,ring):1.-smoothstep(.06,.13,min(min(d1,d2),ring));
    vec3 tint=mix(colorB,s.rgb/max(s.a,.0001),.45)*(1.+p.y*.006);
    c=mix(colorA,tint,glyph);
  }else if(mode==88){ // rgbScan
    float row=mod(floor(loc.y/max(1.,p.x*.333)),3.);
    vec3 mask3=row<.5?vec3(1.35,.2,.2):row<1.5?vec3(.2,1.35,.2):vec3(.2,.2,1.35);
    c*=mix(vec3(1.),mask3,p.y*.01);
  }else if(mode==89){ // interlace
    float odd=step(.5,fract(loc.y/(max(1.,p.y)*2.)));
    outColor=at(uv+vec2((odd*2.-1.)*p.x*.5/res.x,0.));return;
  }else if(mode==90){ // glitchBlock
    float t=floor(time*p.z);
    vec2 blk=floor(loc/vec2(44.,22.));
    float hit=step(1.-p.x*.006,noise(blk+t*7.1));
    if(hit<.5){outColor=src;return;}
    vec2 shift=vec2(noise(blk+t*13.)-.5,noise(blk+t*29.)-.5)*vec2(.16,.06);
    vec4 s=atMirror(uv+shift,1.);
    vec3 col=hueShift(s.rgb/max(s.a,.0001),(noise(blk+t*41.)-.5)*180.*(p.y*.01));
    outColor=vec4(clamp(col,0.,1.)*s.a,s.a);return;
  }else if(mode==91){ // pixelSort (directional bright-span smear)
    vec2 dir=p.z<.5?vec2(1.,0.):vec2(0.,1.);
    float len=p.x/max(res.x,res.y),thr=p.y*.01;
    vec4 best=src;float maxL=luma(c);
    for(int i=1;i<=10;i++){
      vec4 s=at(uv-dir*(len*float(i)/10.));
      float sl=luma(s.rgb);
      if(sl>thr&&sl>maxL){maxL=sl;best=s;}
    }
    outColor=best;return;
  }else if(mode==92){ // signalTear
    float y=fract(uv.y+time*p.x*.25);
    float band=smoothstep(.5-.005*p.y,.5,y)*(1.-smoothstep(.5,.5+.005*p.y,y));
    vec4 s=at(vec2(fract(uv.x+band*.14),y));
    vec3 col=s.rgb/max(s.a,.0001)+vec3((noise(loc+time*90.)-.5)*(p.z*.006+band*.35));
    outColor=vec4(clamp(col,0.,1.)*s.a,s.a);return;
  }else if(mode==93){ // chromaDrift
    float w=.65+.35*sin(uv.y*12.+time*p.z*4.);
    vec4 rS=at(uv+vec2(p.x*w/res.x,0.)),bS=at(uv+vec2(p.y*w/res.x,0.));
    outColor=vec4(rS.r,src.g,bS.b,max(a,max(rS.a,bS.a)));return;
  }else if(mode==94){ // cyberHud
    vec2 b=abs(center)*2.;
    float corner=step(.82,max(b.x,b.y))*step(max(b.x,b.y),.88)*step(.74,min(b.x,b.y)+.18);
    float cross=(1.-smoothstep(0.,1.5,abs(loc.x-res.x*.5)))*step(abs(loc.y-res.y*.5),26.)+
                (1.-smoothstep(0.,1.5,abs(loc.y-res.y*.5)))*step(abs(loc.x-res.x*.5),26.);
    float ticks=step(.96,max(b.x,b.y))*(1.-smoothstep(0.,1.2,mod(loc.x+loc.y,24.)));
    float hud=clamp(corner*(p.x*.01)+cross*(p.y*.01)+ticks*(p.x*.006),0.,1.);
    c=mix(c,colorA,hud);
  }else if(mode==95){ // speedLines
    vec2 dir=direction(p.z),perp=vec2(-dir.y,dir.x);
    float lane=floor(dot(uv,perp)*p.y);
    float seed=noise(vec2(lane,floor(time*22.)));
    float str=smoothstep(.58,.96,seed)*smoothstep(.15,.5,abs(fract(dot(uv,perp)*p.y)-.5));
    str*=smoothstep(.12,.48,abs(dot(center,dir)));
    c=mix(c,colorA,str*p.x*.01);
  }else if(mode==96){ // starburst
    vec2 d1=direction(p.z)*(p.x/res),d2=direction(p.z+90.)*(p.x/res);
    vec4 s1=lineSample(uv,d1*2.,true,p.y*.01),s2=lineSample(uv,d2*2.,true,p.y*.01);
    vec3 star=(s1.rgb+s2.rgb)*colorA*.95;
    outColor=vec4(1.-(1.-src.rgb)*(1.-clamp(star,0.,1.)),min(1.,a+(s1.a+s2.a)*.2));return;
  }else if(mode==97){ // lightLeak
    float ph=p.y*.0628+time*.45;
    float w1=exp(-length(uv-vec2(.12+.2*sin(ph),.25+.2*cos(ph)))*max(.8,3.2-p.z*.024));
    float w2=exp(-length(uv-vec2(.88-.18*cos(ph),.72+.15*sin(ph)))*max(.8,3.4-p.z*.024));
    vec3 leak=(colorA*w1+colorB*w2)*(p.x*.011);
    c=1.-(1.-c)*(1.-clamp(leak,0.,1.));
  }else if(mode==98){ // filmBurn
    float n=vnoise(uv*4.5+time*.3)*.55+vnoise(uv*11.-time*.5)*.28+(1.-length(center))*.25;
    float thr=1.15-p.x*.012,bw=max(.02,p.y*.005);
    float core=smoothstep(thr,thr+bw*.4,n),rim=smoothstep(thr-bw,thr,n)-core;
    c=mix(c,colorA,clamp(rim*1.4,0.,1.));
    c=mix(c,colorB,core);
  }else if(mode==99){ // strobe
    float on=step(p.y*.01,fract(time*p.x));
    c=mix(p.z>.5?vec3(1.):vec3(0.),c,on);
  }else if(mode==100){ // softFrame
    vec2 edge=smoothstep(vec2(.5-p.x*.005),vec2(.5),abs(center));
    c=mix(c,colorA,max(edge.x,edge.y)*(p.y*.01));
  }else if(mode==101){ // cinemaBar
    float bar=p.x*.005,feather=max(.0005,(1.-p.y*.01)*.04);
    float m=smoothstep(.5-bar-feather,.5-bar,abs(center.y));
    c=mix(c,colorA,m);a=max(a,m);
  }else if(mode==102){ // filmStrip
    float bw=p.x*.01,ax=abs(center.x);
    if(ax>.5-bw){
      float inHole=step(abs(ax-(.5-bw*.5)),bw*.24)*step(.22,fract(uv.y*12.+time*p.y))*step(fract(uv.y*12.+time*p.y),.72);
      c=inHole>.5?vec3(.94,.93,.9):vec3(.04,.04,.05);a=1.;
    }
  }else if(mode==103){ // oldFilm
    float t=floor(time*18.);
    float flk=1.+(noise(vec2(t,3.))-.5)*(p.y*.006);
    float sx=noise(vec2(floor(uv.x*220.),t));
    float scratch=step(1.-p.x*.0008,sx)*(.5+.5*sin(uv.y*40.+t));
    c=c*flk+vec3(scratch*.65);
    c*=1.-(p.z*.01)*smoothstep(.25,.75,length(center));
  }else if(mode==104){ // sepiaFilm
    float l=luma(c);
    vec3 sep=vec3(l*1.12,l*.93,l*.72)+vec3(.04,.02,0.)*(p.y*.01);
    c=mix(c,clamp(sep,0.,1.),p.x*.01);
  }else if(mode==105){ // bleachBypass
    float l=luma(c);
    vec3 desat=mix(c,vec3(l),p.y*.01);
    vec3 ov=mix(2.*desat*l,1.-2.*(1.-desat)*(1.-l),step(.5,desat));
    c=mix(desat,ov,p.x*.01);
  }else if(mode==106){ // dayForNight
    float l=luma(c);
    vec3 night=mix(c,vec3(l*.55,l*.78,l*1.18),p.y*.01)*(1.-p.x*.0085);
    c=pow(max(night,vec3(0.)),vec3(1.18));
  }else if(mode==107){ // mirrorQuad
    vec2 piv=p.xy*.01;
    outColor=at(piv+abs(uv-piv));return;
  }else if(mode==108){ // mirrorDiag
    vec2 q=p.x<.5?(uv.x+uv.y>1.?vec2(1.-uv.y,1.-uv.x):uv):(uv.x>uv.y?vec2(uv.y,uv.x):uv);
    outColor=at(q);return;
  }else if(mode==109){ // sliceGrid
    vec2 grid=max(vec2(2.),floor(p.xy+.5));
    vec2 cell=floor(uv*grid);
    vec2 off=(vec2(noise(cell+3.1),noise(cell+17.7))-.5)*(p.z*.004);
    outColor=atMirror(uv+off,1.);return;
  }else if(mode==110){ // stripOffset
    float n=max(2.,floor(p.x+.5));
    if(p.z<.5){
      float idx=floor(uv.y*n),dir=mod(idx,2.)*2.-1.;
      outColor=atMirror(uv+vec2(dir*p.y/res.x,0.),1.);return;
    }
    float idx=floor(uv.x*n),dir=mod(idx,2.)*2.-1.;
    outColor=atMirror(uv+vec2(0.,dir*p.y/res.y),1.);return;
  }else if(mode==111){ // checkerFlip
    vec2 cell=floor(loc/max(8.,p.x));
    float odd=mod(cell.x+cell.y,2.);
    c=mix(c,1.-c,odd*(p.y*.01));
  }else if(mode==112){ // splitScreen
    float n=max(2.,floor(p.x+.5));
    bool horiz=p.z>.5;
    float coord=horiz?uv.y:uv.x;
    float f=fract(coord*n);
    vec2 q=horiz?vec2(uv.x,(f-.5)/n+.5):vec2((f-.5)/n+.5,uv.y);
    vec4 s=at(q);
    float pxSpan=(horiz?res.y:res.x)/n;
    float line=1.-smoothstep(p.y*.5,p.y*.5+1.,min(f,1.-f)*pxSpan);
    if(coord*n<.5||coord*n>n-.5)line*=step(.5,abs(f-.5)+.5);
    float sep=(coord>.01&&coord<.99)?line:0.;
    outColor=vec4(mix(s.rgb,colorA*s.a,sep),max(s.a,sep));return;
  }else if(mode==113){ // rgbGrid
    if(p.x<.5){
      float seg=floor(uv.x*3.),fx=fract(uv.x*3.);
      vec4 s=at(vec2((fx-.5)/3.+.5,uv.y));
      vec3 ch=seg<.5?vec3(s.r,0.,0.):seg<1.5?vec3(0.,s.g,0.):vec3(0.,0.,s.b);
      outColor=vec4(mix(s.rgb,ch*1.25,p.y*.01),s.a);return;
    }
    vec2 g=floor(uv*2.),f=fract(uv*2.);
    vec4 s=at(f);
    float idx=g.y*2.+g.x;
    vec3 ch=idx<.5?vec3(s.r,0.,0.):idx<1.5?vec3(0.,s.g,0.):idx<2.5?vec3(0.,0.,s.b):s.rgb;
    outColor=vec4(mix(s.rgb,ch*1.2,p.y*.01),s.a);return;
  }else if(mode==114){ // glowSource (deepGlow threshold pass)
    float t=p.x*.01;
    float w=smoothstep(t-.1,t+.1,luma(c));
    outColor=vec4(c*mix(vec3(1.),colorA,p.z*.01)*w*a,a*w);return;
  }else if(mode==115){ // glowAdd (deepGlow accumulation pass)
    vec2 d=uv-.5;
    if(p.y==0.){outColor=at(uv)*p.x;return;}
    outColor=vec4(at(.5+d*(1.+p.y)).r,at(uv).g,at(.5+d*(1.-p.y)).b,at(uv).a)*p.x;return;
  }else if(mode==116){ // jaws (CC Jaws transition wipe)
    float prog=clamp(p.x*.01,0.,1.);
    vec2 axis=direction(p.w),wipe=vec2(-axis.y,axis.x),ctr=p.yz*.01,org=(uv-ctr)*res;
    float along=dot(org,wipe),across=dot(org,axis);
    float depth=abs(res.x*wipe.x)+abs(res.y*wipe.y),span=abs(res.x*axis.x)+abs(res.y*axis.y);
    float reach=max(max(abs(dot((vec2(0.,0.)-ctr)*res,wipe)),abs(dot((vec2(1.,0.)-ctr)*res,wipe))),max(abs(dot((vec2(0.,1.)-ctr)*res,wipe)),abs(dot((vec2(1.,1.)-ctr)*res,wipe))));
    float period=span/max(1.,p2.y),halfP=period*.5;
    float tx=(mod(across+halfP,period)-halfP)/halfP,tooth,shape=floor(p2.z+.5);
    if(shape<.5)tooth=1.-abs(tx);
    else if(shape<1.5)tooth=min(1.,(1.-abs(tx))/.42);
    else if(shape<2.5)tooth=1.-smoothstep(-1.,1.,(abs(tx)-.92)*halfP);
    else tooth=.5+.5*cos(tx*3.14159265);
    float tall=p2.x*.01*depth;
    float front=prog*(reach+tall+8.)-tall-4.+tall*tooth;
    float keep=smoothstep(front-1.5,front+1.5,abs(along));
    outColor=vec4(c*a*keep,a*keep);return;
  }else if(mode==117){ // venetian wipe
    vec2 dir=direction(p.z);
    float u=fract(dot(uv,dir)*max(2.,p.y));
    float fw=max(.005,p.w*.004);
    float keep=smoothstep(p.x*.01-fw,p.x*.01+fw,u);
    outColor=vec4(c*a*keep,a*keep);return;
  }else if(mode==118){ // clockWipe
    vec2 rel=center*aspect;
    float ang=fract((atan(rel.y,rel.x)-radians(p.y))/6.2831853);
    float fw=max(.003,p.z*.003);
    float keep=p.x<=.01?1.:p.x>=99.99?0.:smoothstep(p.x*.01-fw,p.x*.01+fw,ang);
    outColor=vec4(c*a*keep,a*keep);return;
  }else if(mode==119){ // irisWipe
    vec2 rel=(uv-p.yz*.01)*aspect;
    float d=(abs(rel.x)+abs(rel.y));
    float rad=p.x*.01*1.6,fw=max(.005,p.w*.004);
    float keep=smoothstep(rad-fw,rad+fw,d);
    outColor=vec4(c*a*keep,a*keep);return;
  }
  if(mode==120){ // levels
    vec3 x=clamp((c-p.x*.01)/max(.001,p.y*.01-p.x*.01),0.,1.);
    x=pow(max(x,vec3(0.)),vec3(1./max(.05,p.z)));
    x=(p.w*.01)+(p2.x*.01-p.w*.01)*x;
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==121){ // vibrance
    float l=luma(c),sat=max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);
    float skin=clamp((c.r-c.b)*2.2,0.,1.)*clamp(1.-abs(c.r-c.g)*2.4,0.,1.);
    float amt=1.+p.x*.01*(1.-clamp(sat*1.3,0.,1.))*(1.-p.z*.01*skin);
    c=mix(vec3(l),c,max(0.,amt));
    c=mix(vec3(luma(c)),c,max(0.,1.+p.y*.01));
    outColor=vec4(clamp(c,0.,1.)*a,a);return;
  }
  if(mode==122){ // liftGain
    vec3 x=max(c,vec3(0.));
    x+=p.x*.01*(1.-clamp(x,0.,1.));
    x=pow(x,vec3(1./max(.05,p.y)));
    x*=max(0.,1.+p.z*.01);
    x=(x-.5)*(1.+p.w*.01)+.5;
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==123){ // colorBalance
    float l=clamp(luma(c),0.,1.);
    float bal=clamp(l+p.z*.0025,0.,1.);
    float sh=pow(1.-bal,1.7)*p.x*.007;
    float hi=pow(bal,1.7)*p.y*.007;
    vec3 x=c+(colorA-.5)*sh+(colorB-.5)*hi;
    float lx=max(.001,luma(x));
    x=mix(x,x*(l/lx),p.w*.01);
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==124){ // channelShift
    vec3 x=c*vec3(p.x,p.y,p.z)*.01+p.w*.01;
    x=mix(x,vec3(luma(x)),p2.x*.01);
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==125){ // filmic
    vec3 x=clamp(c,0.,1.);
    float k=p.x*.01;
    vec3 s=x*x*(3.-2.*x);
    x=mix(x,s,k*.55);
    x=1.-pow(max(1.-x,vec3(0.)),vec3(1.+p.z*.01*k));
    x=max(x-p.y*.0018*(1.-x),0.);
    x=mix(x,x*vec3(1.045,.995,.925),p.w*.01*.5);
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==126){ // falseColor
    float l=clamp(luma(c)*exp2(p.x),0.,1.25);
    float f0=max(.002,p.y*.005);
    vec3 col=vec3(.12,.05,.32);
    col=mix(col,vec3(.2,.25,.9),smoothstep(.08-f0,.08+f0,l));
    col=mix(col,vec3(.15,.62,.95),smoothstep(.22-f0,.22+f0,l));
    col=mix(col,vec3(.25,.78,.35),smoothstep(.48-f0,.48+f0,l));
    col=mix(col,vec3(.85,.85,.2),smoothstep(.72-f0,.72+f0,l));
    col=mix(col,vec3(1.,.55,.1),smoothstep(.86-f0,.86+f0,l));
    col=mix(col,vec3(1.,.08,.08),smoothstep(p.w*.01-f0,p.w*.01+f0,l));
    c=mix(col,c,p.z*.01);
    outColor=vec4(clamp(c,0.,1.)*a,a);return;
  }
  if(mode==127){ // posterizeChannel
    vec3 n=max(vec3(2.),vec3(floor(p.x+.5),floor(p.y+.5),floor(p.z+.5)));
    vec3 d=vec3(bayer4(loc))-.5;
    vec3 x=clamp(c,0.,1.)*(n-1.)+.5+d*p.w*.01;
    x=floor(x)/(n-1.);
    outColor=vec4(clamp(x,0.,1.)*a,a);return;
  }
  if(mode==128){ // whiteBalance
    float t=p.x*.01,g=p.y*.01;
    vec3 target=vec3(1.+t*.35+g*.08,1.-g*.35,1.-t*.35+g*.08);
    vec3 x=c*target*exp2(p.z);
    c=mix(c,x,p.w*.01);
    outColor=vec4(clamp(c,0.,1.)*a,a);return;
  }
  if(mode==129){ // opticalComp
    vec2 rel=center*(1.+p.w*.01);
    float r2=dot(rel,rel);
    float k=p.x*.01*.9;
    float rad=1.+k*r2;
    vec4 sm=at(.5+rel*rad);
    vec3 col=sm.rgb/max(sm.a,.0001);
    float ca=p.y*.01;
    if(abs(ca)>.001){
      vec4 sr=at(.5+rel*rad*(1.+ca*.012*r2));
      vec4 sb=at(.5+rel*rad*(1.-ca*.012*r2));
      col=vec3(sr.r/max(sr.a,.0001),col.g,sb.b/max(sb.a,.0001));
    }
    float vig=p.z*.01*(1.-smoothstep(.15,.75,length(rel)*1.35));
    col*=1.+vig*.9;
    outColor=vec4(clamp(col,0.,1.)*sm.a,sm.a);return;
  }
  if(mode==130){ // bokeh
    float th=p.y*.01;
    vec4 hi=diskSample(uv,p.x,th);
    vec3 glow=hi.rgb*max(0.,p.z*.01)*2.4;
    float soft=p.w*.01;
    vec3 col=clamp(src.rgb+glow,0.,1.);
    float al=max(a,min(1.,hi.a*min(1.,p.z*.01*.45)*min(1.,soft*1.5)));
    outColor=vec4(col,al);return;
  }
  if(mode==131){ // tiltShift
    vec2 dir=direction(p2.x);
    float coord=dot(uv-.5,dir)+.5;
    float f=abs(coord-p.y*.01);
    float fade=smoothstep(p.z*.005,p.z*.005+max(.01,p.w*.01),f);
    float rad=p.x*fade;
    outColor=rad>.25?diskSample(uv,rad,-1.):src;return;
  }
  if(mode==132){ // boxBlur
    vec2 d=vec2(p.x*max(0.,p.y*.01),p.x*max(0.,p.z*.01))/res;
    vec4 acc=src;float wsum=1.;
    for(int i=-2;i<=2;i++){
      for(int j=-2;j<=2;j++){
        if(i==0&&j==0)continue;
        acc+=at(uv+vec2(float(i)*d.x*.5,float(j)*d.y*.5));wsum+=1.;
      }
    }
    outColor=mix(src,acc/wsum,p.w*.01);return;
  }
  if(mode==133){ // variableBlur
    vec2 dir=direction(p.z);
    float t=clamp(dot(uv-.5,dir)+.5,0.,1.);
    if(p.w>.5)t=1.-t;
    float rad=mix(p.x,p.y,t);
    outColor=rad>.2?diskSample(uv,rad,-1.):src;return;
  }
  if(mode==134){ // lensFlare
    vec2 lp=p.xy*.01;
    float s=max(.05,p.w*.01);
    vec2 rv=(uv-lp)*aspect;
    float d=length(rv);
    vec3 add=vec3(0.);
    add+=colorA*exp(-d*d/(.0014*s*s))*.9;
    add+=colorA*.42/pow(1.+d/max(.01,s)*6.,2.);
    float a0=atan(rv.y,rv.x);
    float rays=pow(max(0.,sin(a0*6.+time*.25)),6.)*exp(-d*4.5/max(.05,s));
    add+=mix(colorA,colorB,.5)*rays*p2.x*.01*1.6;
    vec2 ax=.5-lp;
    for(int i=1;i<=5;i++){
      float fi=float(i);
      vec2 gp=lp+ax*(fi*.42);
      float fd=length((uv-gp)*aspect);
      float fr=max(.015,.035*fi)*s;
      vec3 gc=(i==2||i==4)?colorB:colorA;
      add+=gc*(1.-smoothstep(fr*.45,fr,fd))*.17;
    }
    add=mix(add,add*colorB*1.6,p2.y*.01*.35);
    outColor=vec4(clamp(src.rgb+add*p.z*.01,0.,1.),a);return;
  }
  if(mode==135){ // softFocus
    vec4 b=diskSample(uv,p.x,-1.);
    vec3 soft=b.rgb/max(b.a,.0001);
    vec3 col=mix(c,soft,p.y*.01);
    col=mix(col,1.-(1.-col)*(1.-soft),p.z*.01*.45);
    col*=vec3(1.+p.w*.0009,1.,1.-p.w*.0009);
    float al=max(a,b.a);
    outColor=vec4(clamp(col,0.,1.)*al,al);return;
  }
  if(mode==136){ // colorFringe
    vec2 dir=direction(p.w);
    vec2 delta=dir*p.y/res;
    float e=smoothstep(p.z*.01,p.z*.01+.38,edgeMag(uv,max(.6,p.y*.4)));
    vec4 s1=at(uv+delta),s2=at(uv-delta);
    vec3 cc=c;
    if(e>.001&&a>.001){
      float al=max(a,max(s1.a,s2.a));
      vec3 shifted=vec3(s1.r,s2.g,s1.b)/max(al,.0001);
      cc=mix(c,shifted,p.x*.01*.75);
      cc+=mix(colorA,colorB,.5)*e*p.x*.01*.12;
    }
    outColor=vec4(clamp(cc,0.,1.)*a,a);return;
  }
  if(mode==137){ // ghostEcho
    int n=int(clamp(floor(p.z+.5),1.,8.));
    vec3 col=c;float al=a;
    vec2 baseOff=vec2(p.x,p.y)/res;
    for(int i=1;i<=8;i++){
      if(i>n)break;
      float t=float(i)/float(n);
      vec2 off=baseOff*t;
      float ca=p2.x*.01*.03*t;
      vec4 s0=at(uv-off),sA=at(uv-off*(1.+ca)),sB=at(uv-off*(1.-ca));
      vec3 gc=vec3(sA.r,s0.g,sB.b)/max(max(s0.a,sA.a),.0001);
      float w=p.w*.01*(1.-t*.35)/float(n);
      col=mix(col,gc,clamp(w,0.,.5));
      al=max(al,max(s0.a,sA.a)*min(1.,p.w*.02*(1.-t*.3)));
    }
    outColor=vec4(clamp(col,0.,1.)*al,al);return;
  }
  if(mode==138){ // dropShadow
    vec2 off=direction(p.y)*p.x/res;
    vec4 sb=diskSample(uv-off,p.z,-1.);
    float sa=clamp(sb.a*p.w*.01,0.,1.);
    if(p2.x>.5){outColor=vec4(colorA*sa,sa);return;}
    vec3 rgb=c*a*(1.-sa)+colorA*sa;
    float oa=a+(1.-a)*sa;
    outColor=vec4(clamp(rgb,0.,1.),oa);return;
  }
  if(mode==139){ // longShadow
    vec2 dir=direction(p.y);
    int steps=int(clamp(floor(p.z+.5),2.,40.));
    float sh=0.;
    for(int i=1;i<=40;i++){
      if(i>steps)break;
      float t=float(i)/float(steps);
      float al=at(uv-dir*p.x*t/res).a;
      sh=max(sh,al*(1.-t*.5));
    }
    sh=clamp(sh*p.w*.01,0.,1.);
    vec3 rgb=c*a*(1.-sh)+colorA*sh;
    float oa=a+(1.-a)*sh;
    outColor=vec4(clamp(rgb,0.,1.),oa);return;
  }
  if(mode==140){ // innerShadow
    vec2 off=direction(p.y)*p.x/res;
    vec4 sb=diskSample(uv-off,p.z,-1.);
    float sh=clamp(a*(1.-sb.a/max(a,.001)),0.,1.)*p.w*.01;
    vec3 col=mix(c,colorA,sh);
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==141){ // glowEdge
    float edge=0.;
    for(int i=0;i<8;i++){
      float aa=radians(float(i)*45.);
      vec2 d=vec2(cos(aa),sin(aa))*p.z/res;
      edge+=clamp(edgeMag(uv+d,p.x)*2.4,0.,1.);
    }
    edge/=8.;
    float base=clamp(edgeMag(uv,p.x)*2.4,0.,1.);
    float m=smoothstep(p.w*.01*.2,1.,edge)*p.y*.01;
    vec3 col=1.-(1.-c)*(1.-colorA*m*.9);
    col+=colorA*base*base*p.y*.003;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==142){ // blinds
    vec2 dir=direction(p.y),perp=vec2(-dir.y,dir.x);
    float across=dot(loc,perp)/max(6.,p.x);
    float t=fract(across);
    float gap=clamp(p.z*.01,.03,.97);
    float fw=max(.004,p2.x*.01*.4);
    float lo=.5-gap*.5,hi=.5+gap*.5;
    float light=smoothstep(lo-fw,lo+fw,t)-smoothstep(hi-fw,hi+fw,t);
    float s=1.-light;
    float conc=p.w*.01;
    vec3 col=c*(1.-conc*.62*s);
    col=mix(col,colorB+col*.15,s*conc*.28);
    col=1.-(1.-col)*(1.-colorA*light*p2.y*.01*.55);
    float grad=smoothstep(0.,.5,abs(t-.5)*2.);
    col*=1.-conc*.26*grad;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==143){ // lightShafts
    vec2 dir=direction(p.y),perp=vec2(-dir.y,dir.x);
    float across=dot(uv-.5,perp),along=dot(uv-.5,dir);
    float n=max(2.,floor(p.x+.5));
    float phase=across*n*6.283185+time*p.w*.25+sin(along*2.2+time*p.w*.1)*.7;
    float ex=mix(10.,1.6,clamp(p.z*.01,0.,1.));
    float ray=pow(max(0.,sin(phase)),ex);
    float fall=1.-smoothstep(.12,.78,length(center));
    float glow=ray*fall*p2.x*.01*.55;
    vec3 col=1.-(1.-c)*(1.-colorA*glow);
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==144){ // lensDirt
    vec4 b=diskSample(uv,30.,.55);
    vec3 bloom=b.rgb*2.2;
    vec2 q=uv*vec2(res.x/res.y,1.)*(7./max(.1,p.y*.01));
    float dirt=vnoise(q)*.55+vnoise(q*2.7+4.)*.3+vnoise(q*5.4+9.)*.15;
    dirt=smoothstep(.5,.78,dirt);
    vec3 tint=mix(colorA,colorB,clamp(p.w*.01*.6+dirt*.3,0.,1.));
    vec3 col=src.rgb+bloom*(p.z*.01)*(.45+1.6*dirt)+tint*dirt*p.x*.01*.18;
    float ca=p.w*.01*.004;
    col.r+=bloom.r*ca;col.b-=bloom.b*ca;
    outColor=vec4(clamp(col,0.,1.),a);return;
  }
  if(mode==145){ // spotlight
    vec2 rel=(uv-p.xy*.01)*aspect;
    rel.y/=max(.2,p2.y*.01);
    float d=length(rel)/max(.02,p.z*.01);
    float fw=clamp(p.w*.01*.8,.02,.9);
    float spot=1.-smoothstep(1.-fw,1.+fw*.15,d);
    spot=clamp(spot,0.,1.);
    vec3 col=mix(c*max(0.,p2.x*.01),c*colorA*1.28,spot);
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==146){ // noiseWarp
    float ang=radians(p2.x),ca=cos(ang),sa=sin(ang);
    vec2 q=uv*p.y+vec2(time*p.z*.4,-time*p.z*.3);
    float det=max(0.,p.w-1.);
    float nx=vnoise(q)*2.-1.+(vnoise(q*2.03+7.)-.5)*det*.35;
    float ny=vnoise(q+vec2(31.,17.))*2.-1.+(vnoise(q*2.03+23.)-.5)*det*.35;
    vec2 d=vec2(nx*ca-ny*sa,nx*sa+ny*ca);
    outColor=atMirror(uv+d*p.x/res,1.);return;
  }
  if(mode==147){ // flagWave
    vec2 dir=direction(p.w),perp=vec2(-dir.y,dir.x);
    float coord=dot(uv-.5,dir)*p.y*6.283185;
    float wav=sin(coord-time*p.z);
    outColor=atMirror(uv+perp*(wav*p.x/res.x),1.);return;
  }
  if(mode==148){ // keystone
    vec2 q=center;
    q.x*=1./max(.2,1.+center.y*p.x*.014);
    q.y*=1./max(.2,1.+center.x*p.y*.014);
    q*=p.z*.01;
    outColor=atMirror(q+.5,p.w);return;
  }
  if(mode==149){ // shockwave
    vec2 piv=vec2(p.w,p2.x)*.01;
    vec2 rel=(uv-piv)*aspect;
    float d=length(rel);
    float front=p.x*.01*.75;
    float width=max(.01,p.z*.01*.4);
    float ring=exp(-pow((d-front)/width,2.));
    vec2 dir=rel/max(.001,d);
    outColor=atMirror(uv+dir*ring*p.y/res.x,1.);return;
  }
  if(mode==150){ // squeeze
    vec2 q=(uv-vec2(p.z,.5))/vec2(max(.05,p.x*.01),max(.05,p.y*.01))+vec2(p.z,.5);
    outColor=atMirror(q,p.w);return;
  }
  if(mode==151){ // meshWarp
    vec2 cell=vec2(max(2.,floor(p.x+.5)),max(2.,floor(p.y+.5)));
    vec2 q=uv*cell;
    float nx=vnoise(q+vec2(time*p.w*.35,p2.x*7.))-.5;
    float ny=vnoise(q+vec2(0.,time*p.w*.35)+p2.x*11.)-.5;
    outColor=atMirror(uv+vec2(nx,ny)*p.z*.01*.65,1.);return;
  }
  if(mode==152){ // displaceMap
    float m1=luma(c),m2=vnoise(uv*p2.x*3.+time*.1);
    vec2 off=vec2((m1-.5)*p.y*.01,(m2-.5)*p.z*.01)*(p.x*.01*.2);
    outColor=atMirror(uv+off,p.w);return;
  }
  if(mode==153){ // liquid
    vec2 q=uv*p.y;
    float t=time*p.z*.15;
    float nx=vnoise(vec2(q.x+t,q.y-t*.7))*2.-1.;
    float ny=vnoise(vec2(q.x*1.7-t*.6,q.y*1.5+t))*2.-1.;
    float ang=radians(p.w),ca=cos(ang),sa=sin(ang);
    vec2 d=vec2(nx*ca-ny*sa,nx*sa+ny*ca);
    d*=mix(.55,1.45,clamp(p2.x*.01,0.,1.));
    outColor=atMirror(uv+d*p.x/res,1.);return;
  }
  if(mode==154){ // mirrorTunnel
    vec2 piv=vec2(p.w,p2.x);
    vec2 rel=(uv-piv)*aspect;
    float r=max(.01,length(rel)),a0=atan(rel.y,rel.x);
    float phase=a0+radians(p.y)+time*p.z*.35;
    float sector=1.5707963;
    float am=abs(mod(phase+sector,sector*2.)-sector);
    float ring=fract(-log(r)*max(.2,p.x)*1.2+time*p.z*.25);
    vec2 q=vec2(.5+cos(am)*ring*.5,.5+sin(am)*ring*.5);
    outColor=at(q);return;
  }
  if(mode==155){ // bend
    vec2 dir=direction(p.z),perp=vec2(-dir.y,dir.x);
    float along=dot(center,dir),across=dot(center,perp);
    float k=p.x*.01*.012*max(.2,p.y*.01);
    across-=along*along*k;
    vec2 rel=dir*along+perp*across;
    outColor=atMirror(rel+.5,p.w);return;
  }
  if(mode==156){ // paper
    vec2 q=uv*p.y;
    float fibre=vnoise(vec2(q.x*1.2,q.y*2.4))*vnoise(vec2(q.x*3.1,q.y*.8)+4.);
    float grain=noise(loc*1.7);
    float cr=1.-smoothstep(.0,.045,abs(vnoise(q*.28+7.)-.5));
    vec3 col=c;
    col+=(grain-.5)*.22*p.x*.01+(fibre-.5)*.28*p.x*.01;
    col-=cr*p.z*.01*.35;
    col=mix(col,col*mix(vec3(1.),colorA*1.35,p.w*.01),.55);
    col*=1.+p2.x*.01;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==157){ // ice
    vec2 q=loc/max(4.,p.x);
    float n1=vnoise(q+vec2(time*.03,0.)),n2=vnoise(q*1.7+7.);
    vec2 off=(vec2(n1,n2)-.5)*p.z*4./res;
    vec4 s=atMirror(uv+off,1.);
    vec3 col=s.rgb/max(s.a,.0001);
    float frost=pow(abs(n1-n2),1.5)*2.5;
    float crack=1.-smoothstep(.0,.06,abs(n1-.5));
    col=mix(col,mix(col,colorA,p.w*.01*.45),p.y*.01);
    col+=colorA*(frost*.4+crack*.5)*p.y*.01;
    float al=max(a,s.a);
    outColor=vec4(clamp(col,0.,1.)*al,al);return;
  }
  if(mode==158){ // brushedMetal
    vec2 dir=direction(p.y),perp=vec2(-dir.y,dir.x);
    float across=dot(loc,perp),along=dot(loc,dir);
    float fine=vnoise(vec2(across*p.x*.01,along*.012))*2.-1.;
    float broad=vnoise(vec2(across*p.x*.002+3.2,along*.004))*2.-1.;
    float metal=clamp((fine*.55+broad*.45)*.5+.5,0.,1.);
    vec3 tint=mix(colorB,colorA,metal);
    vec3 col=mix(c,colorA*metal*(.4+luma(c)*.9)+tint*.15,p.z*.01*.55);
    col=(col-.5)*(1.+p.w*.01)+.5;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==159){ // crossHatch
    float a1=radians(p2.x),a2=-a1;
    vec2 d1=vec2(cos(a1),sin(a1)),d2=vec2(cos(a2),sin(a2));
    float c1=dot(uv,d1)*p.x,c2=dot(uv,d2)*p.x;
    float fw=clamp(p.y*p.x/max(120.,res.y),.015,.24);
    float m1=1.-smoothstep(fw*.25,fw,abs(fract(c1)-.5));
    float m2=1.-smoothstep(fw*.25,fw,abs(fract(c2)-.5));
    float dark=1.-clamp(luma(c),0.,1.);
    float bias=(.5-p.w*.01)*.35;
    float amt=max(m1*smoothstep(.25+bias,.72+bias,dark),m2*smoothstep(.55+bias,.95+bias,dark));
    vec3 paper=colorA*(.9+luma(c)*.12);
    vec3 col=mix(c,paper,p.z*.01*.75);
    col=mix(col,colorB,clamp(amt*p.z*.01,0.,1.));
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==160){ // neonGrid
    float hor=clamp(p2.x*.01,.05,.9);
    float y=uv.y-hor;
    vec3 col=c;
    if(y>.001){
      float persp=1./max(.025,y);
      vec2 gp=vec2((uv.x-.5)*persp*p.x,(persp*2.2+time*p.z*.35)*p.x);
      vec2 gf=abs(fract(gp)-.5);
      float lw=max(.012,p.w*.008);
      float lines=max(1.-smoothstep(lw*.4,lw,gf.x),1.-smoothstep(lw*.4,lw,gf.y));
      float fade=smoothstep(0.,.1,y);
      float grid=lines*fade*p.y*.01;
      vec3 gcol=mix(colorA,colorB,smoothstep(.08,.42,y));
      col=1.-(1.-col)*(1.-gcol*grid*(.45+p2.y*.01*.7));
      col+=colorB*exp(-y*55.)*p2.y*.01*.4;
    }
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==161){ // hologram
    vec2 off=vec2(p.w/res.x,0.);
    vec4 sr=at(uv+off),sb=at(uv-off);
    vec3 col=vec3(sr.r,src.g,sb.b)/max(a,.0001);
    col=mix(col,colorA*.8+col*.4,p2.x*.01*.5);
    float scan=sin(uv.y*p.x+time*p.z*4.);
    col*=mix(1.,.72+(scan*.5+.5)*.42,p.y*.01);
    col=mix(col*colorA*1.5+colorB*.16,col,.35);
    float flick=.85+.15*sin(time*p.z*17.+uv.x*12.);
    col*=flick*(1.-.16*smoothstep(0.,.06,abs(fract(time*p.z*.13)-.25)));
    float bar=step(.965,noise(vec2(floor(uv.y*res.y*.08),floor(time*p.z*8.))));
    col+=colorB*bar*.22*p.y*.01;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==162){ // tileCrack
    vec2 cell=vec2(max(2.,floor(p.x+.5)),max(2.,floor(p.y+.5)));
    vec2 id=floor(uv*cell);
    vec2 f=fract(uv*cell)-.5;
    float rnd=noise(id+vec2(p2.y*1.37,2.7));
    vec2 dir=vec2(noise(id+3.1),noise(id+7.7))-.5;
    float ang=(rnd-.5)*radians(p2.x);
    vec2 rf=vec2(f.x*cos(ang)-f.y*sin(ang),f.x*sin(ang)+f.y*cos(ang));
    rf+=dir*p.z*.01*.7;
    vec2 q=(id+.5+rf)/cell;
    vec4 s=atMirror(q,1.);
    vec2 d=abs(rf);
    float edge=min(.5-d.x,.5-d.y);
    float line=1.-smoothstep(0.,max(.015,p.w*.01*.35),edge);
    vec3 col=s.rgb/max(s.a,.0001);
    col*=1.-line*.85;
    float al=s.a*(1.-line*.9);
    outColor=vec4(clamp(col,0.,1.)*al,al);return;
  }
  if(mode==163){ // riso
    vec2 d=direction(p.y)*p.x/res;
    vec4 sR=at(uv+d),sB=at(uv-d);
    vec3 shifted=vec3(sR.r,src.g,sB.b)/max(a,.0001);
    float l=luma(c),g=(noise(loc*.8)-.5)*p.z*.01;
    float t1=smoothstep(.25,.72,l+g-.28);
    float t2=smoothstep(.34,.62,l+g);
    vec3 col=mix(colorA,colorB,clamp(t1*.9+t2*.12,0.,1.));
    col=mix(c,col,p.w*.01);
    col=mix(col,shifted,p.w*.01*.32);
    col=mix(col,vec3(1.,.97,.9),p2.x*.01*.15);
    col+=(noise(loc*1.7)-.5)*p.z*.01*.22;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==164){ // filmGate
    float t=floor(time*24.);
    float jx=(noise(vec2(t,p.y*.1))-.5)*p.x;
    float jy=(noise(vec2(t+31.,p.y*.1))-.5)*p.x*.6;
    vec2 q=uv+vec2(jx/res.x,jy/res.y);
    vec4 s=at(q);
    vec3 col=s.rgb/max(s.a,.0001);
    col*=1.-p2.x*.01*(.55+.45*sin(time*p.y*2.7+noise(vec2(t,1.))));
    float scratch=step(.992,noise(vec2(floor(loc.x*.5)+floor(t*.7),3.1)))*step(.55,noise(vec2(floor(t*.7),9.2)));
    col=mix(col,vec3(.95),scratch*p.w*.01*.55);
    float bandY=fract(uv.y+time*p.z*.05);
    float band=1.-smoothstep(0.,.035,min(bandY,1.-bandY));
    col*=1.-band*.25;
    outColor=vec4(clamp(col,0.,1.)*s.a,s.a);return;
  }
  if(mode==165){ // projectorFlicker
    float fl=clamp(.5+.5*sin(time*p.x*3.1)+.35*sin(time*p.x*7.3+1.7)-.35,0.,1.);
    vec3 col=c*(1.-p.y*.01*.45*fl);
    col*=vec3(1.+p.z*.01*.08*fl,1.,1.-p.z*.01*.08*fl);
    vec2 cell=floor(loc/vec2(34.,22.));
    float dots=step(.9985,noise(cell+floor(time*p.x*2.)))*noise(loc*.3+time);
    col=mix(col,vec3(.92),clamp(dots*p.w*.01,0.,1.));
    col*=1.-p2.x*.01*smoothstep(.55,1.,length(center)*1.6);
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==166){ // dissolve
    float cell=max(1.,p.y);
    vec2 q=floor(uv*res/cell);
    float n=noise(q+3.7)*.6+noise(q*2.1+8.3)*.4;
    float edge=max(.001,p.z*.01*.45);
    float th=p.x*.01*(1.+2.*edge)-edge;
    float keep=smoothstep(th-edge,th+edge,n);
    outColor=vec4(c*a*keep,a*keep);return;
  }
  if(mode==167){ // tileReveal
    vec2 cell=vec2(max(2.,floor(p.y+.5)),max(2.,floor(p.z+.5)));
    vec2 cid=floor(uv*cell),f=fract(uv*cell)-.5;
    float rnd=noise(cid+5.1)*.6+noise(cid*1.7+2.2)*.4;
    float edge=max(.004,p2.x*.01*.5);
    float th=p.x*.01*(1.+2.*edge)-edge;
    float keep=smoothstep(th-edge,th+edge,rnd);
    float ang=(rnd-.5)*radians(p.w);
    vec2 rf=vec2(f.x*cos(ang)-f.y*sin(ang),f.x*sin(ang)+f.y*cos(ang));
    vec2 q=(cid+.5+rf)/cell;
    vec4 s=atMirror(q,1.);
    vec3 col=s.rgb/max(s.a,.0001)+colorA*(1.-smoothstep(0.,edge*2.2,abs(rnd-th)))*.35;
    float al=s.a*keep;
    outColor=vec4(clamp(col,0.,1.)*al,al);return;
  }
  if(mode==168){ // staticNoise
    float cell=max(1.,p.y);
    vec2 q=floor(loc/cell);
    float sn=noise(q+vec2(floor(time*24.)*11.3,floor(time*24.)*5.7));
    vec3 snow=vec3(sn);
    float keep=p2.x*.01;
    float snowMix=clamp(p.x*.01*(1.-keep*.55),0.,1.);
    vec3 col=mix(c,snow,snowMix);
    col*=1.-p.z*.01*.22*(.5+.5*sin(uv.y*res.y*.6-time*p.w*4.));
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==169){ // digitalRain
    float cols=max(4.,floor(p.x+.5));
    float colId=floor(uv.x*cols),fx=fract(uv.x*cols);
    float rnd=noise(vec2(colId,3.1));
    float len=clamp(p.z*.01,.05,.9);
    float fall=fract(uv.y+time*p.y*(.25+rnd*.5)+rnd*3.);
    float stream=1.-smoothstep(0.,len,fall);
    float lines=1.-smoothstep(.24,.48,abs(fx-.5));
    float glyph=smoothstep(.35,.65,noise(vec2(colId*3.3,floor(uv.y*res.y*.09+fract(uv.y*13.+time*p.y)))));
    float rain=lines*stream*glyph;
    vec3 col=c;
    vec3 glow=colorA*(1.-stream*.55)+colorB*stream*.55;
    col=1.-(1.-col)*(1.-glow*rain*p.w*.01);
    col+=glow*pow(rain,3.)*p2.x*.01*.65;
    outColor=vec4(clamp(col,0.,1.)*a,a);return;
  }
  if(mode==170){ // stabilizer
    float ang=radians(p.z),cs=cos(ang),sn=sin(ang);
    float sc=max(.05,p.w*.01),k=max(.05,p2.x*.01);
    float px=p2.y*.0025,py=p2.z*.0025,sh=p2.w*.002,sw=p3.x*.0015;
    int edgeMode=int(floor(p3.y+.5));
    // 模式 1（稳定、裁切）：保持 1:1 像素不放大，仅按安全内框裁切游走黑边
    float effK=edgeMode==1?1.:k;
    vec2 r=center*res/effK;
    vec2 rn=r/max(vec2(1.),res*.5);
    if(useMotionField==1){
      vec3 v=stabH*vec3(r/res.x,1.);
      vec2 g=clamp((rn+1.)*vec2(3.,2.),vec2(0.),vec2(6.,4.));
      ivec2 cell=min(ivec2(floor(g)),ivec2(5,3));
      int n=cell.y*7+cell.x;
      vec2 f=g-vec2(cell);
      vec2 d=mix(mix(stabFlow[n],stabFlow[n+1],f.x),mix(stabFlow[n+7],stabFlow[n+8],f.x),f.y);
      r=(v.xy/max(.1,v.z)+d)*res.x;
    }
    if(abs(sw)>1e-5)r*=1.+sw*dot(rn,rn);
    if(abs(sh)>1e-5)r.x+=sh*r.y;
    if(abs(px)>1e-5||abs(py)>1e-5){
      float denom=max(.25,1.+px*rn.x+py*rn.y);
      r/=denom;
    }
    r=vec2(r.x*cs-r.y*sn,r.x*sn+r.y*cs)*sc+p.xy;
    vec2 q=.5+r/res;
    if(edgeMode==2){
      // 模式 2（稳定、合成边缘）：画外区域采用镜像延展 + 轻微柔化过渡，保留 100% 原始视角无黑边
      float outside=max(max(-q.x,q.x-1.),max(-q.y,q.y-1.));
      if(outside<=0.){
        outColor=at(q);return;
      }
      vec2 mq=wrapMirror(q,1.);
      vec2 stepUv=vec2(1.5)/res;
      vec4 c0=at(mq),c1=at(mq+vec2(stepUv.x,0.)),c2=at(mq-vec2(stepUv.x,0.)),c3=at(mq+vec2(0.,stepUv.y)),c4=at(mq-vec2(0.,stepUv.y));
      vec4 sm=mix(c0,(c0*2.+c1+c2+c3+c4)/6.,smoothstep(0.,.035,outside));
      outColor=vec4(clamp(sm.rgb,0.,1.),sm.a);return;
    }
    float edge=smoothstep(0.,.0015,min(min(q.x,1.-q.x),min(q.y,1.-q.y)));
    if(edgeMode==1&&k>1.001){
      vec2 safe=abs(center)*2.*k;
      edge*=1.-smoothstep(.997,1.001,max(safe.x,safe.y));
    }
    vec4 sm=at(q);
    outColor=vec4(clamp(sm.rgb,0.,1.)*edge,sm.a*edge);return;
  }

  outColor=vec4(clamp(c,0.,1.)*a,a);
}
`
const FX_CHUNK_SIZE=14
function fxBranchTable(src){
  const mainAt=src.indexOf('void main(){')
  const marker='vec2 loc=uv*res,center=uv-.5,aspect=vec2(res.x/max(1.,res.y),1.);'
  const markerAt=src.indexOf(marker,mainAt)
  const preludeEnd=markerAt+marker.length
  const footerAt=src.lastIndexOf('outColor=vec4(clamp(c,0.,1.)*a,a);')
  const body=src.slice(preludeEnd,footerAt)
  const branches=[]
  let pos=0
  while(pos<body.length){
    const rest=body.slice(pos)
    const m=/(?:else\s+)?if\s*\(([^)]*)\)\s*\{/.exec(rest)
    if(!m)break
    const modes=[...m[1].matchAll(/mode\s*==\s*(\d+)/g)].map(x=>+x[1])
    const openAbs=pos+m.index+m[0].length-1
    let depth=0,i=openAbs,close=-1
    while(i<body.length){
      const ch=body[i]
      if(ch==='/'&&body[i+1]==='/'){const nl=body.indexOf('\n',i);i=nl<0?body.length:nl+1;continue}
      if(ch==='{')depth++
      else if(ch==='}'){depth--;if(depth===0){close=i;break}}
      i++
    }
    if(close<0)break
    if(modes.length)branches.push({modes,text:'if('+m[1]+'){'+body.slice(openAbs+1,close)+'}'})
    pos=close+1
  }
  return {prelude:src.slice(0,preludeEnd)+'\n',footer:src.slice(footerAt),branches}
}
export const fxChunkOf=coreTypes.map((_,mode)=>mode>0?Math.floor((mode-1)/FX_CHUNK_SIZE):0)
const colorBlocks=new Map()
let colorHeader
export const fxChunkSources=(()=>{
  const {prelude,footer,branches}=fxBranchTable(effectsFragment)
  const chunks=[]
  const plain=prelude.replace(screenKeyShader,'')
  colorHeader=plain.slice(0,plain.indexOf('void main(){')).replace('uniform sampler2D source;','uniform highp sampler2D source;')
  for(const {modes,text} of branches)for(const mode of modes){
    if(pointColor.has(fxTypes[mode]))colorBlocks.set(fxTypes[mode],{mode,text})
  }
  for(let start=1;start<coreTypes.length;start+=FX_CHUNK_SIZE){
    const end=start+FX_CHUNK_SIZE-1
    const blocks=branches.filter(b=>b.modes.some(m=>m>=start&&m<=end)).map(b=>b.text)
    chunks.push((start<=171&&end>=171?prelude:plain)+blocks.join('\n')+'\n'+footer)
  }
  compileAtlas(plain,coreTypes.length,chunks,fxChunkOf)
  return chunks
})()

// Preserve the equations in the effect catalog. Adjacent point operations
// work on straight color in registers, with one premultiplied write. Other
// effects (spatial filtering, grades, mattes, etc.) remain pass boundaries.
function colorFunction(type){
  const entry=colorBlocks.get(type)
  if(!entry)throw Error('Unknown color operation')
  const body=entry.text.slice(entry.text.indexOf('{')+1,-1)
    .replace(/outColor=vec4\(clamp\(([a-z]+),0\.,1\.\)\*a,a\);return;/g,'return vec4(clamp($1,0.,1.),a);')
  if(body.includes('outColor'))throw Error('Unsupported color output')
  return `vec4 stage${entry.mode}(vec4 src,vec4 p,vec4 p2,vec3 colorA,vec3 colorB){
  vec3 c=src.rgb;
  float a=src.a;
  vec2 loc=uv*res,center=uv-.5,aspect=vec2(res.x/max(1.,res.y),1.);
  ${body}
  ${body.includes('return vec4(')?'':'return vec4(clamp(c,0.,1.),a);'}
}`
}
export function colorFragment(order){
  const types=order.split(',')
  if(!types.length||types.length>maxColors)throw Error('Invalid color pass')
  const functions=Array.from(new Set(types),colorFunction)
  const calls=types.map((type,i)=>{
    const j=i*4,mode=colorBlocks.get(type).mode
    return `z=stage${mode}(z,ops[${j}],ops[${j+1}],ops[${j+2}].xyz,ops[${j+3}].xyz);`
  })
  return colorHeader+`uniform vec4 ops[${types.length*4}];
${functions.join('\n')}
void main(){
  vec4 z=texelFetch(source,ivec2(gl_FragCoord.xy),0);
  z.rgb/=max(z.a,.00001);
  ${calls.join('\n  ')}
  outColor=vec4(z.rgb*z.a,z.a);
}`
}

// The desktop back end cannot compile an arbitrary sequence at playback.
// Keep adjacent color operations in registers, with one quantization step.
export function orderedColorFragment(){
  const types=Array.from(pointColor)
  const cases=types.map(type=>{
    const mode=colorBlocks.get(type).mode
    return 'case '+mode+': z=stage'+mode+'(z,ops[j],ops[j+1],ops[j+2].xyz,ops[j+3].xyz); break;'
  })
  return colorHeader+`uniform vec4 ops[${maxColors*4}];
uniform int seq[${maxColors}],count;
${types.map(colorFunction).join('\n')}
void main(){
  vec4 z=texelFetch(source,ivec2(gl_FragCoord.xy),0);
  z.rgb/=max(z.a,.00001);
  for(int i=0;i<count;i++){
    int j=i*4;
    switch(seq[i]){
      ${cases.join('\n')}
    }
  }
  outColor=vec4(z.rgb*z.a,z.a);
}`
}
export const meshVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 tint;
layout(location=4) in vec2 paintUV;
out vec2 vPaint;
out vec3 vEdge;
out vec4 vTint;
uniform mat4 viewModel;
uniform vec2 resolution;
uniform vec3 modelScale;
uniform float focal,orthoDepth;
out vec3 vView;
out vec3 vNormal;
out vec2 vUv;
void main(){
  vec4 lp=vec4(position*modelScale,1.);
  vec4 v=viewModel*lp;
  vView=v.xyz;
  vTint=tint;
  vPaint=paintUV;
  int k=gl_VertexID%3;
  vEdge=k==0?vec3(1.,0.,0.):k==1?vec3(0.,1.,0.):vec3(0.,0.,1.);
  vNormal=transpose(inverse(mat3(viewModel)))*(normal/max(modelScale,vec3(.0001)));
  vUv=uv;
  gl_Position=orthoDepth>0.?vec4(2.*focal*v.xy/resolution,0.,orthoDepth):vec4(2.*focal*v.xy/resolution,v.z-1.,v.z);
}`
export const meshFragment=`#version 300 es
precision highp float;
uniform mat4 viewModel;
uniform vec2 resolution;
uniform float focal,orthoDepth;
uniform sampler2D source;
uniform int useTexture;
uniform vec4 texParams;
uniform float texRotate;
uniform vec4 baseColor;
${surfaceLight}
uniform sampler2D normalMap,roughMap,metalMap,occlusionMap,emissiveMap,paintMap;
uniform ivec4 mapFlags;
uniform ivec2 extraMaps;
uniform float layerOpacity;
in vec3 vView;
in vec3 vNormal;
in vec2 vUv;
in vec4 vTint;
in vec2 vPaint;
in vec3 vEdge;
uniform int viewMode;
out vec4 outColor;
vec3 normalMapped(vec3 n,vec2 coord){
  vec3 t=texture(normalMap,coord).xyz*2.-1.;
  t.xy*=finishParams.z;
  vec3 q1=dFdx(vView),q2=dFdy(vView);
  vec2 st1=dFdx(coord),st2=dFdy(coord);
  float det=st1.x*st2.y-st1.y*st2.x;
  if(abs(det)<1e-10)return n;
  vec3 tangent=normalize((q1*st2.y-q2*st1.y)*sign(det));
  vec3 bitangent=normalize((q2*st1.x-q1*st2.x)*sign(det));
  return normalize(tangent*t.x+bitangent*t.y+n*t.z);
}
void main(){
  vec2 p=vUv-.5;
  float c=cos(texRotate),s=sin(texRotate);
  p=vec2(c*p.x-s*p.y,s*p.x+c*p.y);
  vec2 coord=p*texParams.xy+.5+texParams.zw;
  vec4 tex=useTexture>0?texture(source,coord):vec4(1.);
  vec3 albedo=baseColor.rgb*tex.rgb*vTint.rgb;
  float alpha=clamp(baseColor.a*tex.a*layerOpacity*vTint.a,0.,1.);
  if(alpha<.001)discard;
  // The mesh and planar passes both store reversed 0.5 / view depth.
  if(orthoDepth>0.&&vView.z<.5)discard;
  gl_FragDepth=orthoDepth>0.?.5/vView.z:clamp(.5*gl_FragCoord.w,0.,1.);
  if(extraMaps.y>0){
    vec4 brush=texture(paintMap,vPaint);
    albedo=mix(albedo,brush.rgb,brush.a);
  }
  vec3 N=length(vNormal)>.0001?normalize(vNormal):normalize(cross(dFdx(vView),dFdy(vView)));
#ifndef NO_SCENE_LIGHTS
  if(shadowPlate.a>=0.){outColor=catchShadow(vView,N,alpha);return;}
#endif
  if(mapFlags.x>0)N=normalMapped(N,coord);
  float rough=surfaceParams.x,metal=surfaceParams.y,ao=1.;
  if(mapFlags.y>0)rough*=texture(roughMap,coord).g;
  if(mapFlags.z>0)metal*=mapFlags.z==2?texture(metalMap,coord).b:texture(metalMap,coord).r;
  if(mapFlags.w>0)ao=texture(occlusionMap,coord).r;
  vec3 emission=linearize(emissionColor)*surfaceParams.w;
  if(extraMaps.x>0)emission*=linearize(texture(emissiveMap,coord).rgb);
  vec3 color=shade(albedo,N,vView,rough,metal,ao,emission,true);
  if(viewMode==2)color=albedo;
  if(viewMode==3)color=shade(vec3(.73),normalize(vNormal),vView,.58,0.,1.,vec3(0.),true);
  if(viewMode==1){
    vec3 t=smoothstep(vec3(0.),max(fwidth(vEdge)*1.24,vec3(.0001)),vEdge);
    float edge=1.-min(t.x,min(t.y,t.z));
    color=mix(vec3(.08)+color*.16,vec3(.94),edge);
  }
  outColor=vec4(color*alpha,alpha);
}`

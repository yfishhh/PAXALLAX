import {boardFragment} from './board/shader.mjs'
// View-space shadows. The same cubemap face basis is used when writing
// the depth atlas and when looking up shadow samples in the lighting pass.
const cubeBasis=`
vec3 cubeRay(vec3 d,int face){
  if(face==0)return vec3(-d.z,d.y,d.x);
  if(face==1)return vec3(d.z,d.y,-d.x);
  if(face==2)return vec3(d.x,-d.z,d.y);
  if(face==3)return vec3(d.x,d.z,-d.y);
  if(face==4)return d;
  return vec3(-d.x,d.y,-d.z);
}
int cubeSide(vec3 v){
  vec3 a=abs(v);
  if(a.x>=max(a.y,a.z))return v.x>=0.?0:1;
  if(a.y>=a.z)return v.y>=0.?2:3;
  return v.z>=0.?4:5;
}
`
export const shadowVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=2) in vec2 texcoord;
layout(location=3) in vec4 vertexTint;
uniform vec4 texParams;
uniform float texRotate;
uniform mat4 viewModel;
uniform vec3 modelScale,lampOrigin;
uniform mat3 lampBasis;
uniform vec2 size;
uniform highp int isMesh,lampKind,face;
uniform float span,farZ;
out vec2 uv;
out float depth,vertexAlpha;
${cubeBasis}
void main(){
  vec2 raw=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec3 local=isMesh==1?position*modelScale:vec3((raw-.5)*size,0.);
  vertexAlpha=isMesh==1?vertexTint.a:1.;
  float c=cos(texRotate),s=sin(texRotate);
  uv=isMesh==1?mat2(c,s,-s,c)*(texcoord-.5)*texParams.xy+.5+texParams.zw:raw;
  vec3 p=(viewModel*vec4(local,1.)).xyz-lampOrigin;
  vec3 q=lampKind==0?cubeRay(p,face):lampBasis*p;
  depth=q.z/farZ;
  float w=lampKind==2?1.:q.z;
  gl_Position=vec4(q.xy/span,lampKind==2?depth*2.-1.:q.z-.25,w);
}`
export const shadowFragment=`#version 300 es
precision highp float;
uniform sampler2D source,matte;
${boardFragment}
uniform highp int isMesh;
uniform vec4 mask;
uniform vec3 maskStyle;
uniform vec2 size;
uniform float opacity;
in vec2 uv;
in float depth,vertexAlpha;
void main(){
  if(depth<=0.||depth>1.)discard;
  float a=(isMesh==0?withBoard(uv).a:texture(source,uv).a)*opacity*vertexAlpha;
  if(isMesh==0){
    a*=texture(matte,uv).a;
    if(maskStyle.x!=0.){
      vec2 d=abs((uv-.5)*size-mask.xy),h=max(mask.zw,vec2(.01));
      float sd=maskStyle.x==1.?max(d.x-h.x,d.y-h.y):(length(d/h)-1.)*min(h.x,h.y);
      a*=mix(1.-step(0.,sd),step(0.,sd),maskStyle.z);
    }
  }
  if(a<.25)discard;
  gl_FragDepth=depth;
}`

const lamps=`
uniform int lightCount;
uniform int lightType[8];
uniform vec3 lightColor[8],lightPos[8],lightDir[8],lightU[8],lightV[8];
uniform float lightIntensity[8],lightRadius[8],lightFalloff[8],lightHighlight[8],lightShininess[8],lightAmbient[8];
uniform vec2 lightCone[8],areaSize[8];
uniform vec4 shadowInfo[8],shadowSettings[8];
uniform highp sampler2DArray shadowAtlas,goboAtlas;
uniform highp sampler2DArrayShadow shadowFiltered;
uniform vec4 projector[8],goboOffset[8];
uniform vec2 shadowTexel;
${cubeBasis}
float falloff(int i,float d){
  float x=d/max(1.,lightRadius[i]);
  float cutoff=max(0.,1.-x*x*x*x);
  return cutoff*cutoff/(1.+pow(max(0.,x*2.15),max(.1,lightFalloff[i])));
}
float lampCone(int i,vec3 L){
  float c=dot(lightDir[i],-L);
  if(lightType[i]==1)return smoothstep(lightCone[i].x,max(lightCone[i].y,lightCone[i].x+.00001),c);
  if(lightType[i]==4)return max(0.,c);
  return 1.;
}
// A projected gobo is sampled in the light's own basis, both on the
// receiving geometry and at each world-space sample of the light beam.
vec3 gobo(int i,vec3 P){
  vec4 g=projector[i],o=goboOffset[i];
  if(g.x<.5||g.w<.0001)return vec3(1.);
  vec3 v=P-lightPos[i];
  float forward=dot(v,lightDir[i]);
  if(forward<=0.)return vec3(0.);
  int kind=lightType[i];
  float span=kind==2?shadowInfo[i].z*.5:forward*(kind==4?.8:shadowInfo[i].z);
  vec2 xy=vec2(dot(v,lightU[i]),dot(v,lightV[i]))/max(.01,span)-o.xy;
  float c=cos(g.y),s=sin(g.y);
  vec2 q=mat2(c,-s,s,c)*xy/g.z;
  float blur=.006+.22*o.z;
  vec3 mask=vec3(1.);
  if(g.x<1.5){
    float d=abs(fract(q.y*4.)-.5);
    mask=vec3(1.-smoothstep(.245-blur,.245+blur,d));
  }else if(g.x<2.5){
    vec2 p=abs(fract(q*1.8)-.5);
    mask=vec3(1.-smoothstep(.443-blur,.443+blur,max(p.x,p.y)));
  }else if(g.x<3.5){
    float f=cos(atan(q.y,q.x+.000001)*10.);
    mask=vec3(smoothstep(-blur*5.,blur*5.,f));
  }else if(g.x<4.5){
    mask=vec3(1.-smoothstep(.082-blur,.082+blur,abs(q.x)));
  }else{
    vec2 uv=q*.5+.5;
    float edge=1.-smoothstep(1.-blur,1.,max(abs(q.x),abs(q.y)));
    mask=pow(textureLod(goboAtlas,vec3(uv,o.w),o.z*6.).rgb,vec3(2.2))*edge;
  }
  return mix(vec3(1.),mask,g.w);
}
float visibility(int i,vec3 P,vec3 N,float nDotL,bool fog){
  vec4 info=shadowInfo[i];
  if(info.x<0.||info.w<=0.)return 1.;
  vec3 v=P-lightPos[i];
  int kind=lightType[i],face=kind==0?cubeSide(v):0;
  vec3 p=kind==0?cubeRay(v,face):vec3(dot(v,lightU[i]),dot(v,lightV[i]),dot(v,lightDir[i]));
  if(p.z<=.05||p.z>=info.y)return 1.;
  float span=info.z*(kind==2?1.:p.z);
  vec2 uvShadow=.5+.5*p.xy/max(.001,span);
  if(any(lessThan(uvShadow,vec2(0.)))||any(greaterThan(uvShadow,vec2(1.))))return 1.;
  vec4 opt=shadowSettings[i];
  float footprint=span*shadowTexel.x*2.;
  // Evaluate depth at the actual shadow texel's centre on the receiver
  // plane. A constant bias gives stripes on oblique surfaces.
  vec3 n=kind==0?cubeRay(N,face):vec3(dot(N,lightU[i]),dot(N,lightV[i]),dot(N,lightDir[i]));
  float divisor=kind==2?n.z:dot(p,n)/p.z;
  vec2 slope=abs(divisor)>.015?-n.xy/divisor:vec2(0.);
  float bias=opt.y+footprint*(.055+.26*(1.-nDotL));
  float zref=(p.z-bias)/info.y;
  float slice=info.x+float(face);
  vec2 grid=(floor(uvShadow/shadowTexel)+.5)*shadowTexel;
  float blocker=texture(shadowAtlas,vec3(grid,slice)).r;
  if(!fog)blocker-=dot(slope,(grid-uvShadow)*2.*span)/info.y;
  if(fog||opt.x<.01)return mix(1.-info.w,1.,step(zref,blocker));
  // Estimate penumbra on both sides of a silhouette, with separation taken
  // from nearby occluders rather than just the sample under the receiver.
  const vec2 offsets[12]=vec2[12](vec2(.17,-.14),vec2(-.31,.13),vec2(.27,.4),vec2(-.12,-.46),vec2(-.56,-.22),vec2(.61,-.12),vec2(-.23,.68),vec2(.38,-.62),vec2(.72,.42),vec2(-.8,.43),vec2(-.54,-.73),vec2(.14,.94));
  float separation=max(0.,1.-blocker*info.y/max(.1,p.z));
  if(opt.w<.5&&opt.x>.75){
    float blockers=0.,gap=0.;
    for(int j=0;j<8;j++){
      vec2 sampleUV=uvShadow+offsets[j+4]*min(13.,opt.x*1.22)*shadowTexel;
      vec2 at=(floor(sampleUV/shadowTexel)+.5)*shadowTexel;
      float d=texture(shadowAtlas,vec3(at,slice)).r*info.y;
      float dz=dot(slope,(at-uvShadow)*2.*span);
      if(kind!=2)dz/=max(.2,1.-dz/p.z);
      float h=p.z+dz-d;
      if(h>bias){blockers+=1.;gap+=h;}
    }
    if(blockers>0.)separation=gap/(blockers*max(.1,p.z));
  }
  float radius=min(14.,.55+opt.x*(.27+separation*2.5));
  float shadow=0.;
  int taps=opt.w>.5?5:12;
  for(int j=0;j<12;j++){
    if(j>=taps)break;
    vec2 delta=offsets[j]*radius*shadowTexel;
    vec2 at=uvShadow+delta;
    float dz=dot(slope,delta*2.*span);
    if(kind!=2)dz/=max(.2,1.-dz/p.z);
    // For very oblique receivers use receiver-plane compensation at a
    // single actual texel centre, avoiding erroneous four-tap comparisons.
    if(length(slope)*footprint>bias*1.25){
      at=(floor(at/shadowTexel)+.5)*shadowTexel;
      dz=dot(slope,(at-uvShadow)*2.*span);
      if(kind!=2)dz/=max(.2,1.-dz/p.z);
      shadow+=step(texture(shadowAtlas,vec3(at,slice)).r+.000001,zref+dz/info.y);
    }else shadow+=1.-texture(shadowFiltered,vec4(at,slice,zref+dz/info.y));
  }
  return 1.-info.w*shadow/float(taps);
}
`


export const surfaceLight=`
#ifndef NO_SCENE_LIGHTS
${lamps}
#endif
uniform vec4 surfaceParams; // roughness, metalness, specular, emission
uniform vec4 finishParams; // coat, rim, normal strength, environment
uniform int receiveShadow;
uniform vec4 shadowPlate; // RGB tint in display space, alpha < 0 for regular surfaces
uniform vec3 emissionColor;
uniform sampler2D environmentMap;
uniform int useEnvironment;
uniform mat3 viewToWorld;
const float PI=3.1415926536;
vec3 linearize(vec3 rgb){return pow(max(rgb,vec3(0.)),vec3(2.2));}
vec3 encode(vec3 c){
  c=max(c,vec3(0.));
  vec3 over=max(c-.72,vec3(0.));
  return pow(clamp(min(c,vec3(.72))+.28*over/(.28+over),0.,1.),vec3(1./2.2));
}
vec3 fresnelSchlick(float cosine,vec3 f0){
  return f0+(1.-f0)*pow(clamp(1.-cosine,0.,1.),5.);
}
float geom(float nDot,float k){return nDot/max(.0001,nDot*(1.-k)+k);}
float lobe(float rough,float nh,float nv,float nl){
  float aa=rough*rough*rough*rough;
  float q=nh*nh*(aa-1.)+1.;
  float k=(rough+1.)*(rough+1.)*.125;
  return aa*geom(nl,k)*geom(nv,k)/max(.000003,4.*nv*nl*q*q);
}
vec3 reflectLight(vec3 base,vec3 n,vec3 v,vec3 l,vec3 radiance,float rough,float metal,float spec,float coat){
  float nl=max(0.,dot(n,l)),nv=max(.0001,dot(n,v));
  if(nl<.0001)return vec3(0.);
  vec3 h=normalize(v+l);
  float nh=max(0.,dot(n,h)),hv=max(0.,dot(h,v));
  vec3 f0=mix(vec3(.04),base,metal);
  vec3 F=fresnelSchlick(hv,f0);
  vec3 diffuse=(1.-F)*(1.-metal)*base;
  vec3 highlight=lobe(rough,nh,nv,nl)*F*spec;
  float coatF=(.04+.96*pow(max(0.,1.-hv),5.))*coat;
  vec3 clear=vec3(coatF*lobe(.21,nh,nv,nl)*spec);
  return radiance*nl*((diffuse+highlight)*(1.-coatF)+clear);
}
// Integrate a separable glossy lobe across the rectangular emitter in its
// own plane. This avoids showing four individual bulbs on polished surfaces.
#ifndef NO_SCENE_LIGHTS
float rectLobe(vec2 hp,vec2 halfSize,float sigma){
  vec2 integral=(atan((halfSize-hp)/sigma)+atan((halfSize+hp)/sigma))/PI;
  return max(0.,integral.x*integral.y);
}
vec3 areaReflection(int i,vec3 P,vec3 N,vec3 V,vec3 base,float metal,float rough,float spec,float coat){
  vec3 C=lightPos[i]-P,Z=lightDir[i],R=reflect(-V,N);
  float side=dot(C,Z),cosine=dot(R,Z);
  if(side>=-.00001||cosine>=-.001)return vec3(0.);
  float distanceToPlane=side/cosine;
  vec3 at=distanceToPlane*R-C;
  vec2 local=vec2(dot(at,lightU[i]),dot(at,lightV[i]));
  vec2 wh=areaSize[i]*.5;
  float gain=PI*dot(C,C)/max(1.,4.*wh.x*wh.y);
  float l=min(35.,gain*rectLobe(local,wh,(.009+rough*rough)*distanceToPlane));
  float c=min(35.,gain*rectLobe(local,wh,.054*distanceToPlane));
  float nv=clamp(dot(N,V),0.,1.);
  vec3 F=fresnelSchlick(nv,mix(vec3(.04),base,metal));
  return (F*l+vec3(.04*c*coat))*spec*smoothstep(0.,.18,-cosine);
}
#endif
vec3 environment(vec3 r,float rough){
  if(useEnvironment!=0){
    vec3 d=normalize(viewToWorld*r);
    vec2 uv=vec2(.5+atan(d.x,d.z)/(2.*PI),acos(clamp(-d.y,-1.,1.))/PI);
    return linearize(textureLod(environmentMap,uv,rough*6.).rgb);
  }
  vec3 wall=mix(vec3(.055,.053,.052),vec3(.38,.42,.5),smoothstep(-.12,.42,-r.y));
  float band=smoothstep(.85-.4*rough,.92,dot(r,normalize(vec3(-.75,-.5,-.65))));
  float strip=(1.-smoothstep(.025,.08+rough*.26,abs(r.x-.52)))*smoothstep(-.95,-.2,r.z);
  return wall+vec3(band*1.05+strip*.88)*(1.-rough*.75);
}
// A shadow catcher contributes only the fraction of incident light blocked by
// actual geometry. Ambient/fill lights dilute the shadow, and projected darkness
// by itself is transparent so the underlying live-action plate stays untouched.
#ifndef NO_SCENE_LIGHTS
vec4 catchShadow(vec3 P,vec3 N,float coverage){
  if(dot(N,-P)<0.)N=-N;
  float incident=.055,blocked=0.;
  const vec3 weights=vec3(.2126,.7152,.0722);
  for(int i=0;i<8;i++){
    if(i>=lightCount)break;
    if(lightIntensity[i]<=0.)continue;
    int kind=lightType[i];
    vec3 lamp=linearize(lightColor[i])*lightIntensity[i];
    incident+=dot(lamp,weights)*(lightAmbient[i]+(kind==3?1.:0.));
    if(kind==3)continue;
    vec3 delta=lightPos[i]-P;
    vec3 L=kind==2?-lightDir[i]:normalize(delta);
    float cosine=dot(L,N);
    if(cosine<=0.)continue;
    float att=kind==2?1.:falloff(i,length(delta))*lampCone(i,L);
    if(att<.00001)continue;
    float energy=dot(lamp*gobo(i,P),weights)*cosine*att*(kind==2?1.7:3.85);
    incident+=energy;
    if(shadowInfo[i].x>=0.)blocked+=energy*(1.-visibility(i,P,N,cosine,false));
  }
  float alpha=clamp(blocked/incident*shadowPlate.a,0.,1.)*coverage;
  if(alpha<.001)discard;
  return vec4(shadowPlate.rgb*alpha,alpha);
}
#endif
vec3 shade(vec3 albedo,vec3 N,vec3 P,float rough,float metal,float ao,vec3 emissive,bool model){
  vec3 V=normalize(-P);
  if(dot(N,V)<0.)N=-N;
  float nv=clamp(dot(N,V),0.,1.);
  rough=clamp(rough,.09,1.);metal=clamp(metal,0.,1.);
  vec3 base=linearize(albedo);
  vec3 color=vec3(0.);
  float coat=finishParams.x,spec=surfaceParams.z;
#ifndef NO_SCENE_LIGHTS
  if(lightCount==0&&model){
#endif
    color=base*.13*(1.-metal)*ao;
    color+=reflectLight(base,N,V,normalize(vec3(-.6,-.72,-.84)),vec3(1.18,1.13,1.08),rough,metal,spec,coat);
    color+=reflectLight(base,N,V,normalize(vec3(.68,-.24,.63)),vec3(.68,.76,.9),rough,metal,spec,coat);
    color+=reflectLight(base,N,V,normalize(vec3(.42,.7,-.34)),vec3(.15,.155,.16),rough,metal,spec,coat);
#ifndef NO_SCENE_LIGHTS
  }else{
    color=base*.064*(1.-metal)*ao;
    for(int i=0;i<8;i++){
      if(i>=lightCount)break;
      int kind=lightType[i];
      vec3 lamp=linearize(lightColor[i])*lightIntensity[i];
      color+=lamp*base*(lightAmbient[i]+(kind==3?1.:0.))*ao;
      if(kind==3||lightIntensity[i]<=0.)continue;
      vec3 center=lightPos[i]-P;
      vec3 axis=kind==2?-lightDir[i]:normalize(center);
      lamp*=gobo(i,P);
      float shadow=receiveShadow==0?1.:visibility(i,P,N,max(0.,dot(axis,N)),false);
      float smoothness=clamp(rough*pow(24./max(1.,lightShininess[i]),.18),.09,1.);
      int count=kind==4?4:1;
      if(kind==4)color+=lamp*falloff(i,length(center))*shadow*areaReflection(i,P,N,V,base,metal,smoothness,spec*lightHighlight[i]*2.,coat)*2.45;
      for(int j=0;j<4;j++){
        if(j>=count)break;
        vec3 offset=vec3(0.);
        if(kind==4)offset=.288675*((j%2==0?1.:-1.)*areaSize[i].x*lightU[i]+(j<2?1.:-1.)*areaSize[i].y*lightV[i]);
        vec3 ray=center+offset;
        vec3 L=kind==2?axis:normalize(ray);
        float att=kind==2?1.:falloff(i,length(ray))*lampCone(i,L);
        if(att<.00001)continue;
        vec3 radiance=lamp*(kind==2?1.7:3.85)*att*shadow/float(count);
        color+=reflectLight(base,N,V,L,radiance,smoothness,metal,kind==4?0.:spec*lightHighlight[i]*2.,coat);
      }
    }
  }
#endif
  vec3 F=fresnelSchlick(nv,mix(vec3(.04),base,metal));
  vec3 ibl=environment(reflect(-V,N),rough);
  color+=ibl*(F*(1.-rough*.65)+base*(1.-metal)*.068)*ao*finishParams.w;
  color+=finishParams.y*pow(1.-nv,3.)*(.3+.7*base);
  return encode(color+emissive);
}
`

export const fogFragment=`#version 300 es
precision highp float;
${lamps}
uniform vec2 resolution;
uniform float focal;
uniform highp sampler2D sceneZ;
uniform int useSceneZ,steps;
in vec2 uv;
out vec4 outColor;
void main(){
  vec3 ray=normalize(vec3((uv-.5)*resolution,focal));
  float deviceZ=useSceneZ>0?texture(sceneZ,uv).r:0.;
  float limit=.5/max(1e-8,deviceZ)/ray.z;
  vec3 light=vec3(0.);
  for(int i=0;i<8;i++){
    if(i>=lightCount)break;
    float density=shadowSettings[i].z;
    if(density<.001||lightIntensity[i]<=0.)continue;
    vec3 C=lightPos[i];float r=lightRadius[i];
    float along=dot(ray,C),rad=r*r-dot(C,C)+along*along;
    if(rad<=0.)continue;
    float lo=max(0.,along-sqrt(rad)),hi=min(limit,along+sqrt(rad));
    if(hi<=lo)continue;
    float stride=(hi-lo)/float(steps);
    vec3 sum=vec3(0.);
    for(int j=0;j<40;j++){
      if(j>=steps)break;
      vec3 P=ray*(lo+(float(j)+.5)*stride);
      vec3 ld=C-P;float d=length(ld);vec3 L=ld/max(d,.0001);
      float cone=lampCone(i,L);
      if(cone<=.001)continue;
      float phase=.45+.55*pow(max(0.,dot(ray,L)),4.);
      sum+=gobo(i,P)*cone*falloff(i,d)*visibility(i,P,vec3(0.),1.,true)*phase;
    }
    light+=lightColor[i]*lightIntensity[i]*density*sum*stride/r*2.15;
  }
  vec3 beam=1.-exp(-light);
  outColor=vec4(beam,max(max(beam.r,beam.g),beam.b));
}`


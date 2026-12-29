import {patchSearch,support,expand,consensus,reconstruct,contour} from './flow-wide.mjs'
import {clamp} from './math.mjs'
import {fxKey,specs} from './catalog.mjs'
import {flowPair} from './flow-pair.mjs'
import {rate,readSpeed,sourcePick} from './retime.mjs'

// A normalized signed field is stored as a pair of 16-bit fixed point values.
// Decoding is linear so filtered reads remain valid on RGBA8-only GPUs.
const header=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D earlier,later,forwardField,backField,sceneMetric;
uniform vec2 span,dimensions;
vec4 encodeFlow(vec2 v){
  vec2 b=floor((clamp(v/span,-1.,1.)+1.)*32767.+.5);
  return vec4(floor(b/256.),mod(b,256.))/255.;
}
vec2 motion(sampler2D tex,vec2 q){
  vec4 v=texture(tex,q);
  return ((v.xy*65280.+v.zw*255.)/32767.-1.)*span;
}
float lum(vec3 c){return dot(c,vec3(.2627,.678,.0593));}
`
const sceneShader=header+`
// Confirm a large difference against the best common translation. A fast
// pan can change almost every pixel while still having excellent matches.
// A candidate is fitted on one grid, then verified on a different grid.
float alignError(vec2 d,float lod){
  float score=0.;
  for(int i=0;i<16;i++){
    vec2 q=vec2(.16,.20)+vec2(i%4,i/4)*vec2(.221,.188);
    q+=vec2(float(i%3)*.016,float(i%5)*.007);
    vec3 delta=abs(textureLod(earlier,q,lod).rgb-textureLod(later,q+d,lod).rgb);
    score+=min(.45,dot(delta,vec3(.33333)));
  }
  return score;
}
vec2 panFit(float change){
  if(change<.122)return vec2(0.);
  vec2 pixels=vec2(textureSize(earlier,0));
  float scale=max(1.,ceil(max(pixels.x,pixels.y)/1280.));
  vec2 unit=scale/pixels;
  vec2 best=vec2(0.);
  for(int level=4;level>=0;level--){
    float stepSize=exp2(float(level));
    float lod=log2(scale)+max(1.,float(level)-.4);
    float score=100.;
    vec2 center=best;
    int radius=level==4?3:1;
    for(int y=-radius;y<=radius;y++)for(int x=-radius;x<=radius;x++){
      vec2 d=center+vec2(x,y)*stepSize;
      if(any(greaterThan(abs(d*unit),vec2(.145,.175))))continue;
      float e=alignError(d*unit,lod)+length(d)*.0006;
      if(e<score){score=e;best=d;}
    }
  }
  if(length(best)<2.)return vec2(0.);
  float aligned=0.;
  for(int i=0;i<36;i++){
    vec2 q=.2+(vec2(i%6,i/6)+.5)*.1;
    vec3 d=textureLod(earlier,q,1.).rgb-textureLod(later,q+best*unit,1.).rgb;
    aligned+=min(.30,dot(abs(d),vec3(.33333)));
  }
  return aligned/36.<min(.076,.32*change)?(best+128.)/255.:vec2(0.);
}
void main(){
  vec3 total=vec3(0.);
  float change=0.;
  for(int k=0;k<64;k++){
    vec2 q=(vec2(k%8,k/8)+.5)*.125;
    vec3 d=textureLod(earlier,q,3.).rgb-textureLod(later,q,3.).rgb;
    change+=dot(abs(d),vec3(.33333));total+=d;
  }
  outColor=vec4(change/64.,length(total)/110.85,panFit(change/64.));
}`
const estimate=header+`
uniform vec2 cell;
uniform float lod;
uniform int initial;
vec3 samples[9];
float cost(vec2 motionVector){
  float total=0.;
  vec2 center=uv+motionVector;
  for(int i=0;i<9;i++){
    vec2 d=vec2((i%3)-1,(i/3)-1)*cell;
    vec3 rgb=textureLod(later,center+d,lod).rgb;
    vec3 diff=abs(samples[i]-rgb);
    total+=min(.5,dot(diff,vec3(.32,.5,.18)))*(i==4?1.65:1.);
  }
  vec2 outside=max(abs(center-.5)-.5,vec2(0.));
  return total+.004*min(1.,length(outside/cell));
}
void improve(inout vec2 best,inout float score,vec2 attempt,vec2 predicted){
  if(any(greaterThan(abs(attempt),span)))return;
  float d=cost(attempt)+.0025*min(4.,length((attempt-predicted)/cell));
  if(d<score){best=attempt;score=d;}
}
void main(){
  for(int i=0;i<9;i++){
    vec2 d=vec2((i%3)-1,(i/3)-1)*cell;
    samples[i]=textureLod(earlier,uv+d,lod).rgb;
  }
  vec2 predicted=initial==1?vec2(0.):motion(forwardField,uv);
  vec2 best=predicted;
  float score=cost(best);
  if(initial==1){
    for(int y=-4;y<=4;y++)for(int x=-4;x<=4;x++){
      improve(best,score,vec2(x,y)*cell,predicted);
    }
  }else{
    improve(best,score,vec2(0.),predicted);
    if(score>.03){
      for(int i=0;i<4;i++){
        vec2 offset=vec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0);
        improve(best,score,motion(forwardField,uv+offset*cell*2.),predicted);
      }
      vec2 around=best;
      for(int i=0;i<8;i++){
        float a=float(i)*.78539816;
        improve(best,score,around+round(vec2(cos(a),sin(a)))*cell,predicted);
      }
    }
  }
  if(score>.001){
    vec2 L=vec2(cost(best-vec2(cell.x,0.)),cost(best-vec2(0.,cell.y)));
    vec2 R=vec2(cost(best+vec2(cell.x,0.)),cost(best+vec2(0.,cell.y)));
    vec2 curvature=L+R-2.*cost(best);
    best+=cell*clamp(.5*(L-R)/max(curvature,vec2(.0001)),-.65,.65)*smoothstep(vec2(.004),vec2(.04),curvature);
  }
  outColor=encodeFlow(best);
}`
const regularize=header+`
uniform vec2 cell;
uniform float lod;
void main(){
  vec3 ref=textureLod(earlier,uv,lod).rgb;
  vec2 base=motion(forwardField,uv);
  vec2 sum=base*.6;float weight=.6;
  for(int i=0;i<9;i++){
    vec2 q=uv+vec2(i%3-1,i/3-1)*cell;
    vec2 other=motion(forwardField,q);
    vec3 d=textureLod(earlier,q,lod).rgb-ref;
    vec2 delta=(other-base)/cell;
    float w=1./(1.+30.*dot(d,d)+.28*dot(delta,delta));
    sum+=w*other;weight+=w;
  }
  outColor=encodeFlow(sum/weight);
}`

const resolveFlow=header+`
// slow = [interpolation mix, jelly, edge protection, cut protection]
// shutter = [exposure in source frames, radius limit, motion threshold, detail protection]
uniform vec4 slow,shutter;
uniform vec3 clockInfo;
uniform sampler2D subjectFlow,subjectMask;
uniform float enhance,repair;
uniform int taps;
vec2 uvFlow(vec2 q,bool positive){
  if(positive)return motion(forwardField,q);
  return motion(backField,q);
}
float trust(vec2 pt,vec2 v,bool positive){
  vec2 other=pt+v;
  vec2 check=v+uvFlow(other,!positive);
  float distancePx=length(v*dimensions);
  float roundTrip=length(check*dimensions)/(.7+.22*distancePx);
  vec3 a=textureLod(earlier,positive?pt:other,0.).rgb;
  vec3 b=textureLod(later,positive?other:pt,0.).rgb;
  vec3 d=abs(a-b);
  float conf=1./(1.+dot(d,d)*7.+roundTrip*roundTrip*.6);
  return conf;
}
// Keep shutter taps on the same subpixel grid across sequential and
// sparse WebGL renders. This avoids address rounding at filter boundaries.
vec4 exposureSample(sampler2D src,vec2 q){
  return textureLod(src,roundEven(q*dimensions*128.)/(128.*dimensions),0.);
}
vec4 streak(sampler2D sourceTex,vec2 q,vec2 v,float confidence,float cut){
  vec4 ref=exposureSample(sourceTex,q);
  vec2 offset=v*dimensions;
  float mag=length(offset);
  float size=min(shutter.y,shutter.x*max(0.,mag-shutter.z));
  size*=mix(1.,sqrt(confidence),shutter.w)*cut;
  if(size<.38)return ref;
  vec2 delta=v/max(.001,mag)*size;
  vec4 sum=vec4(0.);float w=0.;
  for(int i=0;i<33;i++){
    if(i>=taps)break;
    float t=float(i)/float(taps-1)-.5;
    vec4 col=exposureSample(sourceTex,q+t*delta);
    float edge=abs(lum(ref.rgb-col.rgb));
    float weight=(1.-t*t*2.)*mix(1.,1./(1.+edge*edge*3.),shutter.w);
    sum+=col*weight;w+=weight;
  }
  return sum/max(w,.0001);
}
${reconstruct}
float pairCost(vec2 d,float t){
  vec2 a=uv-t*d,b=uv+(1.-t)*d;
  vec3 diff=textureLod(earlier,a,0.).rgb-textureLod(later,b,0.).rgb;
  vec2 f=(motion(forwardField,a)-d)*dimensions;
  vec2 r=(motion(backField,b)+d)*dimensions;
  float roundTrip=min(length(f),length(r))+.25*max(length(f),length(r));
  return length(diff)+.03*min(4.,roundTrip);
}
vec4 subjectFrame(float t,float keep){
  // Each vector goes from the requested intermediate pixel (not a source
  // pixel) back to one of the two real exposures. Use the full plate for RGB.
  vec2 fieldSize=vec2(textureSize(subjectFlow,0));
  vec4 off=textureLod(subjectFlow,uv,0.)/fieldSize.xyxy;
  vec2 v=off.zw-off.xy;
  float visible=textureLod(subjectMask,uv,0.).r;
  float flex=slow.y*slow.y*sin(t*3.14159265);
  vec2 shear=vec2(sin(uv.y*38.+clockInfo.z*12.),cos(uv.x*31.-clockInfo.z*8.));
  vec2 bend=(.24*v*shear+.12*vec2(v.y,-v.x))*flex;
  vec4 left=streak(earlier,uv+off.xy+bend,v,visible,keep);
  vec4 right=streak(later,uv+off.zw+bend,-v,1.-visible,keep);
  return mix(right,left,visible);
}
void main(){
  float t=clockInfo.x,tNext=1.-t;
  vec4 scene=texelFetch(sceneMetric,ivec2(0),0);
  vec2 metric=scene.rg;
  bool aligned=scene.b>.1&&scene.a>.1;
  float distanceScene=metric.x*.72+metric.y*.28;
  float cutoff=mix(1.2,.132,pow(slow.w,.42));
  float keep=aligned?1.:1.-smoothstep(cutoff*.72,cutoff,distanceScene);
  vec2 f=motion(forwardField,uv),b=motion(backField,uv);
  bool nearB=clockInfo.y>.5;
  vec4 base=textureLod(earlier,uv,0.);
  if(nearB)base=textureLod(later,uv,0.);
  if(keep<=.001){outColor=base;return;}
  if(slow.x<=.0001||t<=.0001||t>=.9999){
    if(nearB)outColor=streak(later,uv,b,trust(uv,b,false),keep);
    else outColor=streak(earlier,uv,f,trust(uv,f,true),keep);
    return;
  }
  vec4 outFrame=base;
  if(enhance<.999){
  vec2 fa=f,ba=b;
  // Inverse advection. Evaluate velocity at each candidate source point,
  // rather than smearing the flow across occluding boundaries.
  for(int i=0;i<2;i++){
    fa=mix(fa,motion(forwardField,uv-fa*t),.8);
    ba=mix(ba,motion(backField,uv-ba*tNext),.8);
  }
  vec2 qa=uv-t*fa,qb=uv-tNext*ba;
  float wa=trust(qa,fa,true),wb=trust(qb,ba,false);
  vec2 gap=(qa+fa-qb)*dimensions;
  float disagreement=smoothstep(.85,4.+length(fa*dimensions)*.15,length(gap));
  float mismatch=disagreement*slow.z;
  float winner=smoothstep(-.11,.11,wb-wa+(t-.5)*.14+.007*(length(ba*dimensions)-length(fa*dimensions)));
  vec2 sharedVelocity=mix(fa,-ba,winner);
  qa=mix(qa,uv-sharedVelocity*t,mismatch);
  qb=mix(qb,uv+sharedVelocity*tNext,mismatch);
  float visualError=length(textureLod(earlier,qa,0.).rgb-textureLod(later,qb,0.).rgb);
  float refine=smoothstep(.10,.33,visualError)*smoothstep(.15,.8,slow.z);
  if(refine>.01){
    // A moving contour can uncover a stationary background in only one image.
    // Compare alternative correspondences from both sides of that contour.
    vec2 choice=sharedVelocity;
    float best=pairCost(choice,t);
    for(int i=0;i<7;i++){
      vec2 axis=vec2(i==3?-1:i==4?1:0,i==5?-1:i==6?1:0);
      vec2 q=uv+axis*max(3.,.46*length((f-b)*dimensions))/dimensions;
      vec2 v0=motion(forwardField,q),v1=-motion(backField,q);
      vec2 d=i==0?f:i==1?-b:i==2?vec2(0.):dot(v0,v0)>dot(v1,v1)?v0:v1;
      float e=pairCost(d,t);
      if(e<best){best=e;choice=d;}
    }
    refine*=1.-smoothstep(.13,.40,best);
    qa=mix(qa,uv-choice*t,refine);qb=mix(qb,uv+choice*tNext,refine);
    sharedVelocity=mix(sharedVelocity,choice,refine);
  }
  float flex=slow.y*slow.y*sin(t*3.14159265);
  vec2 shear=vec2(sin(uv.y*38.+clockInfo.z*12.),cos(uv.x*31.-clockInfo.z*8.));
  vec2 bend=(.24*sharedVelocity*shear+.12*vec2(sharedVelocity.y,-sharedVelocity.x))*flex;
  vec4 A=streak(earlier,qa+bend,fa,wa,keep),B=streak(later,qb+bend,ba,wb,keep);
  float alpha=mix(t,t*wb/max(.0001,tNext*wa+t*wb),slow.z);
  alpha=mix(alpha,winner,mismatch*smoothstep(.08,.42,length(A.rgb-B.rgb)));
  outFrame=mix(A,B,alpha);
  float uncertain=(1.-smoothstep(.045,.22,max(wa,wb)))*slow.z*(1.-refine)*smoothstep(.125,.4,length(A.rgb-B.rgb));
  vec4 nearFrame=t<.5?textureLod(earlier,uv,0.):textureLod(later,uv,0.);
  outFrame=mix(outFrame,nearFrame,uncertain);
  }
  if(enhance>0.)outFrame=mix(outFrame,subjectFrame(t,keep),enhance);
  if(largeMotion==1){
    vec4 priorFrame=outFrame;
    vec4 wide=texelFetch(wideField,ivec2(uv*vec2(textureSize(wideField,0))),0);
    vec2 d=(wide.rg*255.-128.)/127.*span;
    float guard=smoothstep(12.,16.,length(d*vec2(textureSize(wideField,0))))*smoothstep(.4,.8,wide.b);
    correctFast(outFrame,d,wide.b*mix(1.,guard,enhance),t,keep);
    if(wide.b<.35&&any(lessThan(.5-abs(uv-.5),span))){
      vec2 sceneWeight=vec2(.72,.28);
      if(neighbours.x!=0&&dot(sceneWeight,textureLod(pastDiff,vec2(.5),0.).rg)<min(.14,cutoff*.85))
        edgeFlow(outFrame,departures,earlier,past,later,t,keep);
      if(neighbours.y!=0&&dot(sceneWeight,textureLod(futureDiff,vec2(.5),0.).rg)<min(.14,cutoff*.85))
        edgeFlow(outFrame,arrivals,later,future,earlier,tNext,keep);
    }
    if(neighbours.x!=0&&neighbours.y!=0&&
      dot(textureLod(pastDiff,vec2(.5),0.).rg,vec2(.72,.28))<.14&&
      dot(textureLod(futureDiff,vec2(.5),0.).rg,vec2(.72,.28))<.14&&
      !aligned&&enhance>.5){
      float diff=maxDiff(early(uv)-late(uv));
      if(diff>.075){
        revealed(outFrame,departures,earlier,past,later,future,t,keep);
        revealed(outFrame,arrivals,later,future,earlier,past,tNext,keep);
      }else if(diff<.04){
        vec3 bg=early(uv);
        float stable=max(diff,max(maxDiff(textureLod(past,uv,0.).rgb-bg),maxDiff(textureLod(future,uv,0.).rgb-bg)));
        float alien=maxDiff(bg-outFrame.rgb);
        vec4 outerVote=texelFetch(arrivals,ivec2(uv*vec2(textureSize(arrivals,0))),0);
        vec4 otherVote=texelFetch(departures,ivec2(uv*vec2(textureSize(departures,0))),0);
        if(otherVote.b>outerVote.b)outerVote=otherVote;
        vec2 edge=(outerVote.rg*255.-128.)/127.*span;
        float wall=outerVote.b<.12?0.:divider(uv,edge);
        float fix=(1.-smoothstep(.014,.052,stable))*smoothstep(.06,.19,alien)*wall;
        outFrame=mix(outFrame,textureLod(earlier,uv,0.),fix*smoothstep(.12,.75,slow.z));
      }
    }
    outFrame=mix(priorFrame,outFrame,repair);
  }
  if(aligned){
    // Restrict the camera correction to two-sided matches. Independent
    // objects, held titles and revealed areas retain their own motion.
    vec2 d=(round(scene.ba*255.)-128.)*max(1.,ceil(max(dimensions.x,dimensions.y)/1280.))/dimensions;
    vec2 pa=uv-t*d,pb=uv+tNext*d;
    if(all(lessThan(abs(pa-.5),vec2(.5)))&&all(lessThan(abs(pb-.5),vec2(.5)))){
      vec4 left=textureLod(earlier,pa,0.),right=textureLod(later,pb,0.);
      float confidence=1.-smoothstep(.035,.14,maxDiff(left.rgb-right.rgb));
      float local=maxDiff(textureLod(earlier,uv,1.).rgb-textureLod(later,uv,1.).rgb);
      confidence*=smoothstep(.005,.045,local)*(1.-smoothstep(.2,1.,slow.y));
      if(confidence>.001){
        vec4 alignedFrame=mix(streak(earlier,pa,d,1.,1.),streak(later,pb,-d,1.,1.),t);
        outFrame=mix(outFrame,alignedFrame,confidence);
      }
    }
  }
  outColor=mix(base,outFrame,slow.x*keep);
}`

export function flowParams(l){
  function read(type){
    const fx=l.fx.find(q=>q.type===type&&q.enabled)
    if(!fx)return null
    return specs[type][2].map(([,v,min,max],i)=>clamp(l[fxKey(fx,i)]??v,min,max))
  }
  return {slow:read('flowSlow'),blur:read('flowBlur')}
}
export class FlowPass{
  constructor(renderer,program,screen){
    const gl=renderer.gl
    this.r=renderer;this.gl=gl
    this.passes=[]
    try{
      for(const source of flowFragments)
        this.passes.push(program(gl,screen,source))
    }catch(e){
      this.passes.forEach(pass=>pass.free())
      throw e
    }
    this.input=[]
    this.stages=[]
    this.target=null
  }
  size(w,h,quality){
    const r=this.r
    if(!this.target){
      this.input=[r.texture(),r.texture()]
      this.target=this.gl.createFramebuffer()
    }
    const side=[0,288,512,832][quality],s=Math.min(1,side/Math.max(w,h))
    const W=Math.max(8,Math.round(w*s)),H=Math.max(8,Math.round(h*s))
    const key=[w,h,W,H].join(':')
    if(this.key===key)return
    this.free();this.key=null
    const stage=(x,y)=>{const a=r.surface(x,y,false);this.stages.push(a);return a}
    this.metric=stage(1,1)
    const scale=Math.min(1,512/Math.max(W,H))
    const ww=Math.ceil(W*scale/3),hh=Math.ceil(H*scale/3)
    this.wide=[stage(ww,hh),stage(ww,hh)]
    this.layers=[]
    for(let step=1;step<=64;step*=2){
      const x=Math.ceil(W/step),y=Math.ceil(H/step)
      if(this.layers.length&&Math.max(x,y)<17)break
      const level={w:x,h:y,cell:[1/x,1/y],lod:Math.max(0,Math.log2(w/x)-.35),temp:stage(x,y),f:stage(x,y),b:stage(x,y)}
      this.layers.unshift(level)
    }
    this.key=key
  }
  free(){
    for(const s of this.stages)this.r.freeSurface(s)
    this.stages.length=0;this.last=null;this.previousNext=null
    this.r.freeSurface(this.filtered);this.filtered=null
    for(const data of this.outer||[])if(data){
      this.r.freeSurface(data.field);this.r.freeSurface(data.diff);this.gl.deleteTexture(data.frame)
    }
    this.outer=null
  }
  dispose(){
    this.free()
    for(const p of this.passes)p.free()
    this.input.forEach(t=>this.gl.deleteTexture(t))
    if(this.subject){
      this.gl.deleteTexture(this.subject.flow);this.gl.deleteTexture(this.subject.mask)
      this.subject=null
    }
    if(this.target)this.gl.deleteFramebuffer(this.target)
  }
  bind(u,slot,texture,i){
    if(!u[slot])return
    const gl=this.gl;gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(u[slot],i)
  }
  draw(stage){
    const gl=this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER,stage.fb)
    gl.viewport(0,0,stage.w,stage.h)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  estimate(pair,w,h,span){
    const gl=this.gl
    // Only immutable decoded frames can be reused by identity. A live video
    // element has the same JS object even when its pixels have changed.
    const reuse=!!pair.url&&pair.a===this.previousNext
    if(reuse)this.input.reverse()
    this.previousNext=pair.url?pair.b:null
    for(let i=reuse?1:0;i<2;i++){
      gl.activeTexture(gl.TEXTURE0+i)
      gl.bindTexture(gl.TEXTURE_2D,this.input[i])
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,i?pair.b:pair.a)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    const u=this.passes[0].use()
    this.bind(u,'earlier',this.input[0],0);this.bind(u,'later',this.input[1],1)
    this.draw(this.metric)
    // Motion fields are computed lazily. A complete native estimate during
    // a fast camera pan needs neither of the two local tracking pyramids.
  }
  track(a,b,span,key,levels=this.layers){
    const gl=this.gl
    let prev=null
    for(const level of levels){
      if(!level[key]){
        level[key]=this.r.surface(level.w,level.h,false)
        this.stages.push(level[key])
      }
      for(const pass of [1,2]){
        const v=this.passes[pass].use()
        this.bind(v,'earlier',a,0);this.bind(v,'later',b,1)
        this.bind(v,'forwardField',pass===2?level.temp.texture:prev?.texture||this.metric.texture,2)
        if(v.initial)gl.uniform1i(v.initial,prev?0:1)
        gl.uniform2fv(v.span,span);gl.uniform2fv(v.cell,level.cell);gl.uniform1f(v.lod,level.lod)
        this.draw(pass===1?level.temp:level[key])
      }
      prev=level[key]
    }
    return prev
  }
  large(span,w,a=this.input[0],b=this.input[1],dest=null,seed=this.layers.at(-1).f.texture){
    const gl=this.gl,grid=this.wide[0]
    for(const [i,pass] of [4,5,6,6,7].entries()){
      const u=this.passes[pass].use()
      this.bind(u,'earlier',a,0);this.bind(u,'later',b,1)
      if(u.boundary)gl.uniform1i(u.boundary,dest?1:0)
      this.bind(u,'forwardField',i?this.wide[1-i%2].texture:seed,2)
      gl.uniform2fv(u.span,span)
      gl.uniform2f(u.cell,1/grid.w,1/grid.h)
      if(u.lod)gl.uniform1f(u.lod,Math.max(0,Math.log2(w/grid.w)-.55))
      if(u.vertical)gl.uniform1i(u.vertical,i===3?1:0)
      this.draw(i===4&&dest?dest:this.wide[i%2])
    }
  }
  extra(index,video,span,w){
    const gl=this.gl,r=this.r,grid=this.wide[0]
    this.outer??=[]
    const entry=this.outer[index]??={frame:r.texture(),field:r.surface(grid.w,grid.h,false),diff:r.surface(1,1,false)}
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,entry.frame)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video)
    gl.generateMipmap(gl.TEXTURE_2D)
    const u=this.passes[0].use()
    this.bind(u,'earlier',this.input[index],0);this.bind(u,'later',entry.frame,1)
    this.draw(entry.diff)
    const levels=this.layers.length>2?this.layers.slice(0,-1):this.layers
    entry.local=this.track(this.input[index],entry.frame,span,index?'aNext':'aPrev',levels)
    this.large(span,w,this.input[index],entry.frame,entry.field,entry.local.texture)
  }
  bindSubject(u,field,strength){
    const gl=this.gl
    gl.uniform1f(u.enhance,field?strength:0)
    if(!field||strength<=0)return
    gl.activeTexture(gl.TEXTURE0+14)
    const stage=this.subject??={flow:this.r.texture(),mask:this.r.texture()}
    const {w,h}=field
    this.bind(u,'subjectFlow',stage.flow,14)
    if(stage.last===field){this.bind(u,'subjectMask',stage.mask,15);return}
    // The fourth component is a signed displacement, never a colour alpha.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
    try{
      const same=stage.last?.w===w&&stage.last.h===h
      if(same)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RGBA,gl.HALF_FLOAT,field.flow)
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,field.flow)
      this.bind(u,'subjectMask',stage.mask,15)
      if(same)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RED,gl.UNSIGNED_BYTE,field.visibility)
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,w,h,0,gl.RED,gl.UNSIGNED_BYTE,field.visibility)
      stage.last=field
    }finally{
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,4)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
    }
  }
  process(el,l,cache,frame){
    const pair=flowPair(el)
    if(!pair){
      this.gl.activeTexture(this.gl.TEXTURE0);this.gl.bindTexture(this.gl.TEXTURE_2D,cache.texture)
      return false
    }
    const {slow,blur}=flowParams(l)
    if(!slow&&!blur)return false
    const gl=this.gl,r=this.r,w=el.videoWidth,h=el.videoHeight
    // Keep exact source frames exact. For a repaired in-between, copy the
    // requested decoded picture directly, or pass it through the blur alone.
    const between=pair.fraction>.0001&&pair.fraction<.9999
    const pick=between&&slow&&sourcePick(l,frame)
    const later=pick==='later'||pair.reverse
    const interpolate=slow?.[4]>0&&between&&!pick
    if(!interpolate&&!(blur?.[0]>0&&blur[1]>0&&blur[2]>0)){
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,cache.texture)
      if(pick==='later'){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pair.b)
        cache.flowSize=''
        return true
      }
      return false
    }
    const quality=clamp(Math.round(Math.max(slow?.[5]||1,blur?.[7]||1)),1,3)
    const range=Math.min(slow?.[2]??Math.max(144,(blur?.[2]??48)*2.5),Math.max(w,h)*.55)
    const span=[range/w,range/h]
    const depth=gl.isEnabled(gl.DEPTH_TEST),blend=gl.isEnabled(gl.BLEND)
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND)
    try{
      this.size(w,h,quality)
      const token=[w,h,pair.lo,pair.hi,range].join(':')
      if(!this.last||this.last.el!==el||this.last.token!==token){
        this.estimate(pair,w,h,span)
        this.last={el,token}
      }
      const subject=interpolate&&slow[5]>=1.5?pair.field:null,strength=subject?(slow[6]??100)*.01:0
      const repair=1-(1-(subject?.repair??1))*strength
      const wide=interpolate&&repair>.01&&quality>=2&&slow[1]>0&&span[0]*this.wide[0].w>5
      if((wide||strength<.999)&&!this.last.f){
        this.track(this.input[0],this.input[1],span,'f')
        this.last.f=true
      }
      if(strength<.999&&!this.last.b){
        this.track(this.input[1],this.input[0],span,'b')
        this.last.b=true
      }
      const look=wide?pair.outer:null
      const extraKey=(look?.[0]?1:0)+(look?.[1]?2:0)
      if(wide&&this.last.wide!==extraKey){
        if(look)for(let i=0;i<2;i++)if(look[i])this.extra(i,look[i],span,w)
        this.large(span,w)
        this.last.wide=extraKey
      }
      const last=this.layers.at(-1),u=this.passes[3].use()
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,cache.texture)
      const ratio=Math.min(1,4096/Math.max(w,h)),W=Math.max(1,Math.round(w*ratio)),H=Math.max(1,Math.round(h*ratio))
      if(cache.flowSize!==W+'x'+H){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        cache.flowSize=W+'x'+H
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.target)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,cache.texture,0)
      this.bind(u,'earlier',this.input[0],0);this.bind(u,'later',this.input[1],1)
      this.bind(u,'forwardField',last.f.texture,2);this.bind(u,'backField',last.b.texture,3)
      this.bind(u,'sceneMetric',this.metric.texture,4)
      this.bind(u,'wideField',this.wide[0].texture,5);gl.uniform1i(u.largeMotion,wide?1:0)
      if(extraKey){
        for(let i=0;i<2;i++)if(look[i]){
          const data=this.outer[i]
          this.bind(u,i?'future':'past',data.frame,6+i)
          this.bind(u,i?'arrivals':'departures',data.field.texture,8+i)
          this.bind(u,i?'futureDiff':'pastDiff',data.diff.texture,10+i)
          this.bind(u,i?'nextMotion':'prevMotion',data.local.texture,12+i)
        }
      }
      gl.uniform2i(u.neighbours,extraKey&1,extraKey&2)
      gl.uniform1f(u.repair,repair)
      this.bindSubject(u,subject,strength)
      const speed=l.remapOn?Math.abs(readSpeed(r.p,l,frame)):rate(l)
      const stride=Math.min(3,speed/(Math.max(.001,pair.hi-pair.lo)*(r.options.outputFps||r.p.fps)))
      gl.uniform2fv(u.span,span);gl.uniform2f(u.dimensions,w,h)
      gl.uniform3f(u.clockInfo,pick?(later?1:0):pair.fraction,later?1:0,pair.lo)
      gl.uniform4f(u.slow,(slow?.[4]||0)*.01,(slow?.[0]||0)*.01,(slow?.[1]||0)*.01,Math.max(slow?.[3]||0,blur?.[6]||0)*.01)
      gl.uniform4f(u.shutter,blur?blur[0]*blur[1]*stride/36000:0,blur?.[2]||0,blur?.[3]||0,(blur?.[4]||0)*.01)
      gl.uniform1i(u.taps,Math.round(blur?.[5]||3))
      if(interpolate&&slow[1]>0&&quality>=2){
        if(this.filtered?.w!==W||this.filtered.h!==H){
          r.freeSurface(this.filtered);this.filtered=r.surface(W,H,false)
        }
        this.draw(this.filtered)
        const post=this.passes[8].use()
        this.bind(post,'earlier',this.input[0],0);this.bind(post,'later',this.input[1],1)
        this.bind(post,'resolved',this.filtered.texture,2)
        gl.uniform1f(post.amount,Math.min(1,slow[1]/82)*slow[4]*.01)
      }
      this.draw({fb:this.target,w:W,h:H})
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,null,0)
      return true
    }finally{
      gl.viewport(0,0,r.w,r.h)
      if(depth)gl.enable(gl.DEPTH_TEST)
      if(blend)gl.enable(gl.BLEND)
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,cache.texture)
    }
  }
}

export const flowFragments=[sceneShader,estimate,regularize,resolveFlow,header+patchSearch,header+support,header+expand,header+consensus,header+contour]

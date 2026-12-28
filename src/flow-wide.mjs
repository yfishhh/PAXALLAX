// Large displacements may skip an object completely between two frames.
// Find independent patch correspondences below the finest pyramid levels,
// then keep only motions supported by a neighbourhood of changing pixels.
const common=`
uniform vec2 cell;
uniform float lod;
vec2 decodeWide(vec4 sampleValue){
  return (sampleValue.rg*255.-128.)/127.*span;
}
vec2 packWide(vec2 d){
  return (round(d/span*127.)+128.)/255.;
}
float dist3(vec3 c){return max(max(abs(c.r),abs(c.g)),abs(c.b));}
`

export const patchSearch=common+`
uniform int boundary;
vec3 ref[5];
vec2 axis(int i){
  return vec2(i==1?-1:i==2?1:0,i==3?-1:i==4?1:0);
}
float diff(vec3 a,vec3 b){return min(.15,dist3(a-b));}
float cost(vec2 target){
  vec3 b=textureLod(later,target,lod).rgb;
  float center=diff(b,ref[0]);
  if(center>.11)return .25;
  float sum=0.;
  for(int i=1;i<5;i++){
    sum+=diff(textureLod(later,target+axis(i)*cell*1.75,lod).rgb,ref[i]);
  }
  return .50*center+.125*sum;
}
void offer(inout vec2 best,inout float score,vec2 d){
  vec2 p=uv+d;
  if(any(greaterThan(abs(d),span))||any(greaterThan(abs(p-.5),vec2(.5))))return;
  float candidate=cost(p)+.011*length(d/span);
  if(candidate<score){score=candidate;best=d;}
}
void main(){
  outColor=vec4(0.);
  ref[0]=textureLod(earlier,uv,lod).rgb;
  if(dist3(ref[0]-textureLod(later,uv,lod).rgb)<.037)return;
  for(int i=1;i<5;i++)ref[i]=textureLod(earlier,uv+axis(i)*cell*1.75,lod).rgb;
  vec2 best=vec2(0.);
  float score=cost(uv),fixedScore=score;
  offer(best,score,motion(forwardField,uv));
  // Repeated textures benefit from an axis-aligned search at high resolution.
  vec2 stride=max(cell,span/28.);
  for(int i=1;i<=28;i++){
    vec2 s=stride*float(i);
    offer(best,score,vec2(-s.x,0.));offer(best,score,vec2(s.x,0.));
    offer(best,score,vec2(0.,-s.y));offer(best,score,vec2(0.,s.y));
  }
  if(score>.012){
    for(int j=-7;j<=7;j++)for(int i=-7;i<=7;i++){
      if(i==0||j==0)continue;
      offer(best,score,vec2(i,j)*span/7.);
    }
  }
  if(fixedScore>.068&&score>.018){
    vec2 local=min(span/9.,cell*1.45);
    for(int j=-9;j<=9;j++)for(int i=-9;i<=9;i++){
      if(i!=0&&j!=0)offer(best,score,vec2(i,j)*local);
    }
  }
  for(int pass=0;pass<4;pass++){
    vec2 seed=best,stepSize=stride*(pass==0?2.:pass==1?1.:pass==2?.5:.25);
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
      if(i!=0||j!=0)offer(best,score,seed+vec2(i,j)*stepSize);
    }
  }
  float q=(1.-smoothstep(.028,.082,score))*smoothstep(.014,.070,fixedScore-score);
  q*=smoothstep(.02,.065,dist3(ref[0]-textureLod(earlier,uv+best,lod).rgb));
  if(q>.02)outColor=vec4(packWide(best),q,1.);
}`

export const support=common+`
void main(){
  outColor=vec4(0.);
  vec4 source=texture(forwardField,uv);
  if(source.b<.14)return;
  vec2 d=decodeWide(source);
  float pixels=length(d/cell);
  if(pixels<3.8)return;
  float weight=0.,central=0.;
  vec2 total=vec2(0.);
  for(int j=-6;j<=6;j++)for(int i=-6;i<=6;i++){
    vec2 q=uv+vec2(i,j)*cell;
    if(any(greaterThan(abs(q-.5),vec2(.5))))continue;
    vec4 sampleValue=texture(forwardField,q);
    vec2 other=decodeWide(sampleValue);
    float distancePx=length((other-d)/cell);
    float match=sampleValue.b*(1.-smoothstep(.55,2.,distancePx));
    weight+=match;
    if(abs(i)<2&&abs(j)<2)central+=match;
    total+=match*other;
  }
  float reliability=smoothstep(12.,33.,weight)*smoothstep(1.6,4.,central)*smoothstep(8.,15.,pixels);
  float compact=smoothstep(4.,11.,weight)*smoothstep(1.7,4.8,central)*smoothstep(3.8,6.8,pixels)*(1.-smoothstep(11.,18.,pixels));
  reliability=max(reliability,compact*.85);
  if(reliability<.02)return;
  vec2 chosen=total/weight;
  outColor=vec4(packWide(chosen),reliability*(.65+.35*min(1.,weight/80.)),1.);
}`

// A displacement is useful at the start, end and intermediate positions.
// Scatter the strongest nearby vector across its travel range in two passes.
export const expand=common+`
uniform int vertical,boundary;
void main(){
  vec4 pick=texture(forwardField,uv);
  vec2 dir=vertical==1?vec2(0.,cell.y):vec2(cell.x,0.);
  for(int i=-36;i<=36;i++){
    if(i==0)continue;
    vec4 test=texture(forwardField,uv+float(i)*dir);
    if(test.b<=pick.b)continue;
    vec2 d=decodeWide(test)/cell;
    float delta=(vertical==1?d.y:d.x)*(boundary==1?-1.:1.);
    float dist=abs(float(i)+clamp(-float(i),min(0.,delta),max(0.,delta)));
    test.b-=.002*abs(float(i))+.018*max(0.,dist-1.);
    if(dist<9.&&test.b>pick.b)pick=test;
  }
  outColor=pick;
}`

// Two uncovered background patches can imitate motion opposite to the
// foreground. Reject isolated votes, then average only the winning direction.
export const consensus=common+`
void main(){
  ivec2 size=textureSize(forwardField,0);
  ivec2 pos=ivec2(uv*vec2(size));
  vec4 seed=texelFetch(forwardField,pos,0);
  outColor=vec4(0.);
  if(seed.b<.1)return;
  vec2 axis=decodeWide(seed)/cell;
  vec2 sums[3];sums[0]=sums[1]=sums[2]=vec2(0.);
  vec3 weights=vec3(0.);
  float radius=clamp(length(axis)*.6,9.,17.);
  for(int j=-5;j<=5;j++)for(int i=-5;i<=5;i++){
    ivec2 q=pos+ivec2(round(vec2(i,j)*radius*.2));
    if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size)))continue;
    vec4 vote=texelFetch(forwardField,q,0);
    if(vote.b<.1)continue;
    vec2 d=decodeWide(vote)/cell;
    int k=dot(axis,d)<=0.?1:length(axis-d)<max(3.,length(axis)*.38)?0:2;
    float w=vote.b*vote.b*mix(.7,1.,smoothstep(9.,22.,length(d)));
    weights[k]+=w;
    sums[k]+=d*w;
  }
  int k=weights.x>weights.y?0:1;
  if(weights.z>weights[k])k=2;
  if(weights[k]<4.)return;
  vec2 center=sums[k]/weights[k];
  vec2 sum=vec2(0.);
  float weight=0.;
  for(int j=-4;j<=4;j++)for(int i=-4;i<=4;i++){
    ivec2 q=pos+ivec2(round(vec2(i,j)*radius*.25));
    if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size)))continue;
    vec4 vote=texelFetch(forwardField,q,0);
    vec2 d=decodeWide(vote)/cell;
    float w=vote.b*(1.-smoothstep(.5,3.,length(d-center)));
    sum+=d*w;weight+=w;
  }
  if(weight<3.){outColor=seed;return;}
  vec2 result=sum/weight*cell;
  outColor=vec4(packWide(result),smoothstep(4.,18.,weight)*smoothstep(.10,.5,seed.b),1.);
}`

export const reconstruct=`
uniform sampler2D wideField;
uniform int largeMotion;
uniform sampler2D past,future,departures,arrivals,pastDiff,futureDiff,prevMotion,nextMotion;
uniform ivec2 neighbours;
float maxDiff(vec3 c){return max(max(abs(c.r),abs(c.g)),abs(c.b));}
vec3 early(vec2 pos){return textureLod(earlier,pos,0.).rgb;}
vec3 late(vec2 pos){return textureLod(later,pos,0.).rgb;}
float matchFast(vec2 a,vec2 b){
  if(any(greaterThan(abs(a-.5),vec2(.5)))||any(greaterThan(abs(b-.5),vec2(.5))))return 0.;
  vec3 c=early(a),d=late(b);
  float same=maxDiff(c-d);
  float change=min(maxDiff(c-late(a)),maxDiff(d-early(b)));
  return (1.-smoothstep(.024,.091,same))*smoothstep(.012,.042,change-.65*same);
}
float patchMask(vec2 a,vec2 b,vec2 size){
  float center=matchFast(a,b),total=0.;
  for(int i=0;i<9;i++){
    vec2 delta=vec2(i%3-1,i/3-1)*size;
    total+=matchFast(a+delta,b+delta);
  }
  return smoothstep(.26,.64,mix(total/9.,center,.22));
}
// If a correspondence leaves the frame, use an actual neighbouring pair
// to estimate velocity. Never extend a trajectory through a scene change.
float temporalMatch(sampler2D inside,sampler2D outside,vec2 p,vec2 d){
  vec2 q=p+d;
  if(any(greaterThan(abs(p-.5),vec2(.5)))||any(greaterThan(abs(q-.5),vec2(.5))))return 0.;
  vec3 a=textureLod(inside,p,0.).rgb,b=textureLod(outside,q,0.).rgb;
  float same=maxDiff(a-b);
  float change=min(maxDiff(a-textureLod(outside,p,0.).rgb),maxDiff(b-textureLod(inside,q,0.).rgb));
  return (1.-smoothstep(.02,.11,same))*smoothstep(.012,.043,change-.6*same);
}
float edgeMask(sampler2D inside,sampler2D outside,vec2 p,vec2 d){
  float total=0.;
  vec2 size=vec2(clamp(length(d*dimensions)*.035,1.5,7.))/dimensions;
  for(int i=0;i<9;i++)total+=temporalMatch(inside,outside,p+vec2(i%3-1,i/3-1)*size,d);
  return smoothstep(.22,.63,total/9.);
}
void edgeFlow(inout vec4 color,sampler2D field,sampler2D inside,sampler2D outside,sampler2D clean,float t,float keep){
  vec4 vote=texelFetch(field,ivec2(uv*vec2(textureSize(field,0))),0);
  if(vote.b<.21)return;
  vec2 d=(vote.rg*255.-128.)/127.*span;
  vec2 shift=d*dimensions;
  float travel=length(shift);
  vec2 position=uv+t*d;
  vec2 offscreen=(abs(uv-d-.5)-.5)*dimensions;
  float missing=smoothstep(-.22*travel,.06*travel,max(offscreen.x,offscreen.y));
  vec2 projected=(abs(position-d-.5)-.5)*dimensions;
  float beyond=smoothstep(-.22*travel,.06*travel,max(projected.x,projected.y));
  if(max(missing,beyond)<.01)return;
  float conf=smoothstep(.21,.67,vote.b)*smoothstep(.03,.7,slow.z);
  float old=edgeMask(inside,outside,uv,d)*missing;
  float front=edgeMask(inside,outside,position,d)*beyond;
  color=mix(color,textureLod(clean,uv,0.),old*conf);
  if(front>.01){
    vec2 shear=vec2(sin(uv.y*38.+clockInfo.z*12.),cos(uv.x*31.-clockInfo.z*8.));
    vec2 bend=(.24*d*shear+.12*vec2(d.y,-d.x))*slow.y*slow.y*sin(t*3.14159265);
    color=mix(color,streak(inside,position+bend,d,vote.b,keep),conf*front);
  }
}
// A stable edge should continue across the path. Reject flat background
// gaps between two positions of a single moving silhouette.
float divider(vec2 p,vec2 d){
  vec2 v=d*dimensions;
  vec2 lateral=vec2(-v.y,v.x)*.32/dimensions;
  vec3 ref=early(p);
  float diff=maxDiff(ref-late(p));
  for(int signIndex=0;signIndex<2;signIndex++){
    vec2 q=p+(signIndex==0?lateral:-lateral);
    diff=max(diff,maxDiff(early(q)-late(q)));
    diff=max(diff,.5*maxDiff(ref-early(q)));
  }
  return 1.-smoothstep(.028,.085,diff);
}
// Reconstruct a briefly occluded trajectory from an independently matched
// adjacent pair. Only use the changing side when the opposite side is still.
void revealed(inout vec4 color,sampler2D field,sampler2D inside,sampler2D outside,
              sampler2D clean,sampler2D witness,float fraction,float keep){
  vec4 vote=texelFetch(field,ivec2(uv*vec2(textureSize(field,0))),0);
  if(vote.b<.19)return;
  vec2 d=(vote.rg*255.-128.)/127.*span;
  float travel=length(d*dimensions);
  if(travel<8.)return;
  vec2 position=uv+fraction*d;
  if(any(greaterThan(abs(position-.5),vec2(.5))))return;
  vec4 bg=textureLod(clean,uv,0.);
  float staticSide=1.-smoothstep(.022,.09,maxDiff(bg.rgb-textureLod(witness,uv,0.).rgb));
  if(staticSide<.01)return;
  float change=maxDiff(bg.rgb-textureLod(inside,uv,0.).rgb);
  float support=smoothstep(.075,.24,change)*smoothstep(.19,.58,vote.b)*staticSide;
  if(support<.01)return;
  // A moving bar in front of a stationary object can look like a gap in
  // the background. Keep the two-sided solution when it already follows
  // moving detail with matching colour in the two real exposures.
  vec2 fieldSize=vec2(textureSize(subjectFlow,0));
  vec4 off=textureLod(subjectFlow,uv,0.)/fieldSize.xyxy;
  float speed=length((off.zw-off.xy)*dimensions);
  float error=maxDiff(early(uv+off.xy)-late(uv+off.zw));
  support*=1.-smoothstep(.06,.3,speed/travel)*(1.-smoothstep(.055,.22,error));
  if(support<.01)return;
  // A still foreground edge must actually intersect this trajectory.
  // Four unchanged background samples alone do not prove occlusion: a
  // small object may cross all the way over that background in one step.
  vec2 shift=d*dimensions;
  vec2 lateral=vec2(-shift.y,shift.x)*.37/dimensions;
  float hidden=0.;
  for(int i=1;i<=5;i++){
    vec2 p=uv-d*float(i)*.19;
    if(any(greaterThan(abs(p-.5),vec2(.5))))continue;
    vec3 ref=early(p);
    float contrast=maxDiff(ref-bg.rgb);
    if(contrast<.045)continue;
    // Check the same cross-section in all four images. A stable centre
    // alone is common on a rotating arm and on moving foreground edges.
    float drift=0.;
    for(int j=-1;j<=1;j++){
      vec2 q=p+float(j)*lateral;
      vec3 here=early(q);
      drift=max(drift,maxDiff(late(q)-here));
      drift=max(drift,maxDiff(textureLod(witness,q,0.).rgb-here));
      drift=max(drift,maxDiff(textureLod(outside,q,0.).rgb-here));
      drift=max(drift,.55*maxDiff(ref-here));
    }
    float stable=1.-smoothstep(.012,.043,drift);
    hidden=max(hidden,stable*smoothstep(.045,.15,contrast));
    if(hidden>.997)break;
  }
  support*=hidden;
  if(support<.01)return;
  float here=edgeMask(inside,outside,uv,d);
  float front=edgeMask(inside,outside,position,d);
  if(max(front,here)<.04)return;
  vec4 surface=streak(inside,position,d,vote.b,keep);
  float gain=smoothstep(.12,.75,slow.z)*(1.-smoothstep(.3,1.,slow.y));
  color=mix(color,mix(bg,surface,front),support*gain*max(front,here));
}
// A background can move while the foreground covers it. Advect a clean
// sample from the visible side, using the previous / next pair as evidence.
vec4 recoverSurface(sampler2D sourceTex,sampler2D reference,sampler2D field,sampler2D metric,vec2 d,float t,vec4 fallback){
  if(dot(textureLod(metric,vec2(.5),0.).rg,vec2(.72,.28))>.14)return fallback;
  vec2 v=motion(field,uv);
  v=mix(v,motion(field,uv+t*v),.7);
  vec2 pos=uv+t*v;
  vec4 candidate=textureLod(sourceTex,pos,0.);
  vec3 check=textureLod(reference,pos+v,0.).rgb;
  float score=1.-smoothstep(.045,.24,maxDiff(candidate.rgb-check));
  float ratio=length(v*dimensions)/max(.01,length(d*dimensions));
  return mix(fallback,candidate,score*(1.-smoothstep(.28,.55,ratio)));
}
void correctFast(inout vec4 color,vec2 d,float confidence,float t,float keep){
  if(confidence<.2)return;
  float guard=smoothstep(.22,.65,confidence)*smoothstep(.04,.65,slow.z);
  vec2 a=uv-d*t,b=uv+d*(1.-t);
  vec2 size=vec2(clamp(length(d*dimensions)*.038,1.8,6.))/dimensions;
  float magnitude=length(d*vec2(textureSize(wideField,0)));
  if(magnitude<14.){
    // Small and rotating details may change brightness or silhouette.
    // Require both positions to be distinct from the uncovered background.
    // Only fill a missing sample, keep the regular pass for other pixels.
    vec2 winner=d;
    float best=-1.;
    vec2 tangent=vec2(-d.y*dimensions.y,d.x*dimensions.x)/dimensions;
    bool extended=neighbours.x!=0&&neighbours.y!=0&&
      dot(textureLod(pastDiff,vec2(.5),0.).rg,vec2(.72,.28))<.14&&
      dot(textureLod(futureDiff,vec2(.5),0.).rg,vec2(.72,.28))<.14;
    for(int k=0;k<22;k++){
      if(k==11&&!extended)break;
      int i=k%11;
      float scale=i==0?1.:i==1?.82:i==2?1.16:i==3?1.36:i==4?1.55:i<7?1.:i<9?1.3:1.53;
      vec2 offset=d*scale+(i<5?vec2(0.):tangent*(i%2==0?.22:-.22));
      if(k>=11)offset=-offset;
      vec2 p=uv-offset*t,q=uv+offset*(1.-t);
      vec3 left=early(p),right=late(q);
      float diff=min(maxDiff(left-late(p)),maxDiff(right-early(q)));
      float err=maxDiff(left-right);
      float quality=smoothstep(.032,.13,diff)*(1.-smoothstep(.23,.80,err/(diff+.01)));
      if(extended&&quality>.1){
        // Revealed background can match just as well in the opposite
        // direction. Demand evidence from the two outer frames.
        float changeA=maxDiff(left-textureLod(past,p,1.).rgb);
        float changeB=maxDiff(right-textureLod(future,q,1.).rgb);
        quality*=mix(.22,1.,smoothstep(.028,.115,max(changeA,changeB)));
        if(k>=11)quality-=.06;
      }
      quality-=abs(scale-1.)*.15+(i>=5?.065:0.);
      if(quality>best){best=quality;winner=offset;}
    }
    if(best>.15){
      vec4 shape=mix(streak(earlier,uv-winner*t,winner,confidence,keep),streak(later,uv+winner*(1.-t),-winner,confidence,keep),t);
      float contrast=maxDiff(color.rgb-shape.rgb);
      color=mix(color,shape,guard*smoothstep(.15,.81,best)*smoothstep(.03,.09,contrast));
    }
    return;
  }
  float front=patchMask(a,b,size);
  float leaves=patchMask(uv,uv+d,size);
  float enters=patchMask(uv-d,uv,size);
  // Extend the clean background slightly beyond the covered contour
  // where a displaced inverse-flow sample would still hit the occluder.
  if(neighbours.x!=0||neighbours.y!=0){
    for(int i=0;i<2;i++){
      vec2 shifted=uv+d*(i==0?-.082:.082);
      if(neighbours.x!=0)enters=max(enters,patchMask(shifted-d,shifted,size));
      if(neighbours.y!=0)leaves=max(leaves,patchMask(shifted,shifted+d,size));
    }
  }
  vec4 start=textureLod(earlier,uv,0.),end=textureLod(later,uv,0.);
  float diff=maxDiff(start.rgb-end.rgb);
  float alien=min(maxDiff(color.rgb-start.rgb),maxDiff(color.rgb-end.rgb));
  float clearBG=smoothstep(.025,.08,alien)*(1.-smoothstep(.025,.10,diff));
  color=mix(color,mix(start,end,t),guard*clearBG);
  float vote=leaves-enters+.5*clamp(maxDiff(end.rgb-early(uv-d))-maxDiff(start.rgb-late(uv+d)),-.2,.2);
  if(neighbours.x!=0&&enters>.01)
    start=recoverSurface(earlier,past,prevMotion,pastDiff,d,t,start);
  if(neighbours.y!=0&&leaves>.01)
    end=recoverSurface(later,future,nextMotion,futureDiff,d,1.-t,end);
  vec4 bg=mix(start,end,smoothstep(-.04,.04,vote));
  color=mix(color,bg,guard*max(leaves,enters));
  if(front>.01){
    float flex=slow.y*slow.y*sin(t*3.14159265);
    vec2 shear=vec2(sin(uv.y*38.+clockInfo.z*12.),cos(uv.x*31.-clockInfo.z*8.));
    vec2 bend=(.24*d*shear+.12*vec2(d.y,-d.x))*flex;
    vec4 p=streak(earlier,a+bend,d,confidence,keep);
    vec4 q=streak(later,b+bend,-d,confidence,keep);
    color=mix(color,mix(p,q,t),front*guard);
  }
}
`

// A reconstructed contour may contain a one-pixel outlier. Limit only
// isolated colours and leave stationary details and continuous lines alone.
export const contour=`
uniform sampler2D resolved;
uniform float amount;
void main(){
  vec4 c=textureLod(resolved,uv,0.);
  vec3 a=textureLod(earlier,uv,0.).rgb,b=textureLod(later,uv,0.).rgb;
  outColor=c;
  if(min(length(a-c.rgb),length(b-c.rgb))<.003||max(length(a-c.rgb),length(b-c.rgb))<.045)return;
  vec2 d=1./vec2(textureSize(resolved,0));
  vec3 lo=vec3(1.),hi=vec3(0.),lo2=lo,hi2=hi;
  for(int k=0;k<9;k++){
    if(k==4)continue;
    vec2 offset=vec2(k%3-1,k/3-1);
    vec3 q=textureLod(resolved,uv+offset*d,0.).rgb;
    lo2=min(lo2,max(q,lo));hi2=max(hi2,min(q,hi));
    lo=min(q,lo);hi=max(q,hi);
  }
  vec3 cleaned=clamp(c.rgb,lo2,hi2);
  float delta=length(cleaned-c.rgb);
  outColor=vec4(mix(c.rgb,cleaned,amount*smoothstep(.047,.16,delta)),c.a);
}`


const header=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D source,base;
uniform vec2 pixels;
float level(vec2 code){return dot(code,vec2(65280.,255.))/65535.;}
float atDepth(vec2 p){return level(texture(base,p).rg);}
vec2 pack16(float z){
  float v=floor(clamp(z,0.,1.)*65535.+.5);
  return vec2(floor(v/256.),mod(v,256.))/255.;
}
`

// Store the corrected field in RG, and the pre-curve field in BA. Neither
// goes through the display transfer function. This lets a precise eyedropper
// and 16-bit export use the same field as the compositor.
export const refineFragment=header+`
uniform sampler2D matte;
uniform vec4 refine;
uniform int mapping;
float remap(float z){
  if(mapping==0)return z;
  if(mapping==1)return 1.-z;
  int i=int(floor(clamp(z,0.,1.)*65535.+.5));
  return level(texelFetch(matte,ivec2(i&255,i>>8),0).rg);
}
void main(){
  vec2 p=gl_FragCoord.xy/pixels;
  vec2 dim=vec2(textureSize(base,0));
  float z=all(equal(dim,pixels))?level(texelFetch(base,ivec2(gl_FragCoord.xy),0).rg):atDepth(p);
  float spread=refine.z;
  if(abs(spread)>.0001){
    vec2 dir=vec2(abs(spread),0.);
    float outer=z;
    for(int i=0;i<12;++i){
      float a=atDepth(p+dir/pixels);
      float b=atDepth(p+.5*dir/pixels);
      outer=spread>0.?max(outer,max(a,b)):min(outer,min(a,b));
      dir=mat2(.8660254,.5,-.5,.8660254)*dir;
    }
    z=outer;
  }
  if(refine.x>.0001||refine.w>.0001){
    // Joint bilateral interpolation in source coordinates. The guide is
    // the actual current frame, not a sharpened copy of the low-res map.
    vec4 guide=texture(source,p);
    // A low-resolution inverse-depth estimate often puts the first
    // high-contrast pixel on the wrong side of an occluding edge. Use the
    // source colors just inside the matching region to register that edge.
    if(refine.x>0.&&refine.y>.0&&abs(spread)<1.){
      vec2 footprint=clamp(pixels/dim*1.65,vec2(2.2),vec2(8.))/pixels;
      vec2 ray=vec2(1.,0.);
      float conf=0.,aligned=0.,span=0.,contrast=0.;
      for(int i=0;i<12;++i){
        vec2 q=p+footprint*ray;
        vec4 dc=texture(source,q)-guide;
        float error=dot(dc,dc);
        float match=exp2(-42.*error);
        float sampleZ=atDepth(q);
        conf+=match;
        aligned+=sampleZ*match;
        span=max(span,abs(sampleZ-z));
        contrast=max(contrast,error);
        ray=mat2(.8660254,.5,-.5,.8660254)*ray;
      }
      float amount=smoothstep(.012,.085,contrast)*smoothstep(.025,.12,span)
        *smoothstep(.35,2.5,conf)*min(1.,refine.x*2.)*min(1.,refine.y*1.6);
      z=mix(z,aligned/max(conf,.001),amount*(1.-abs(spread)));
    }
    float sum=z*2.,weight=2.,local=z;
    vec2 v=vec2(1.,0.);
    float radius=max(refine.x,refine.w),r2=refine.y*refine.y;
    for(int i=0;i<12;++i){
      float r=sqrt((float(i)+.5)/12.);
      vec2 q=p+v*(r*radius)/dim;
      float other=atDepth(q);
      vec4 diff=texture(source,q)-guide;
      float w=exp2(-1.5*r*r-r2*(dot(diff,diff)*32.+(z-other)*(z-other)*60.));
      sum+=w*other;weight+=w;local+=other;
      v=mat2(-.73736888,.67549029,-.67549029,-.73736888)*v;
    }
    float softened=sum/weight;
    // Preserve painted dilations when edge protection is low.
    z=mix(z,softened,min(1.,refine.x)*mix(1.,.33,clamp(abs(spread),0.,1.)))
        +refine.w*1.4*(z-local/13.);
  }
  z=clamp(z,0.,1.);
  outColor=vec4(pack16(remap(z)),pack16(z));
}`

export const resultFragment=header+`
uniform int mode;
uniform vec4 lens; // focus, in-focus half width, falloff, maximum blur radius
uniform vec4 tint; // RGB and fog density
uniform vec4 style; // near/far side, invert matte, strength, comparison line
uniform vec2 displacement;
vec3 heat(float z){
  vec3 c=mix(vec3(.045,.05,.16),vec3(.19,.38,.93),smoothstep(0.,.33,z));
  c=mix(c,vec3(.70,.37,.86),smoothstep(.29,.56,z));
  c=mix(c,vec3(1.,.58,.27),smoothstep(.5,.78,z));
  return mix(c,vec3(1.,.98,.88),smoothstep(.74,1.,z));
}
float gate(float x){
  return lens.z<.00001?float(x>0.):smoothstep(0.,lens.z,x);
}
float distanceFromBand(float z){
  float t=z-lens.x;
  return (style.x>0.?t:style.x<0.?-t:abs(t))-lens.y;
}
uniform sampler2D softColors,softDepth;
uniform bool prefiltered;
vec4 tapColor(vec2 tap,vec2 q,float z,float size){
  // Near an edge, fall back to the unfiltered source. The sampled
  // colour then belongs to the same side as the corresponding depth.
  float weight=0.;
  vec4 softened=vec4(0.);
  if(prefiltered&&size>4.){
    float level=max(0.,log2(size*.102));
    vec2 stats=textureLod(softDepth,tap,level).rg;
    float variance=max(0.,stats.y-stats.x*stats.x);
    float error=abs(stats.x-z);
    weight=smoothstep(4.,10.,size)*(1.-smoothstep(.008,.055,error))*(1.-smoothstep(.0035,.021,variance));
    softened=textureLod(softColors,tap,level);
    if(weight>=1.)return softened;
  }
  vec4 fine=texture(source,abs(atDepth(tap)-z)>.012?q:tap);
  return mix(fine,softened,weight);
}
// Separate the focus plane from the coverage of a nearer, defocused object.
// With a sharp foreground, its silhouette must stay sharp even when the
// background aperture overlaps it. A soft foreground must spread across
// *both* sides of its silhouette, including pixels with zero local blur.
vec4 blurAt(vec2 p,float z,vec4 center){
  float radius=gate(distanceFromBand(z))*lens.w;
  float outer=max(radius,gate(distanceFromBand(1.))*lens.w);
  if(outer<.28)return center;
  vec2 dir=vec2(1.,0.);
  vec4 plane=vec4(0.),front=vec4(0.),behind=vec4(0.);
  float support=0.;
  float kept=0.,coverage=0.;
  // Allocate extra samples near the centre to integrate smaller circles
  // at silhouettes. The Jacobian keeps aperture coverage proportional to area.
  const int taps=64;
  for(int i=0;i<taps;++i){
    float t=(float(i)+.5)/float(taps);
    float root=sqrt(t);
    float s=.5*(t+root);
    float area=.75*root+.5*t+.25;
    vec2 offset=dir*s/pixels;
    vec2 tap=p+offset*outer;
    vec2 q=(floor(tap*pixels)+.5)/pixels;
    float other=atDepth(q);
    // Interpolate colour across the same plane only. An interpolated
    // depth at a discontinuity can invent a bright, sharp outline.
    float closer=smoothstep(.015,.10,other-z);
    float size=gate(distanceFromBand(other))*lens.w;
    vec4 color=tapColor(tap,q,other,mix(radius,size,closer));
    float local=(1.-closer)*(1.-s);
    local*=local;
    support+=local;behind+=color*local;
    float hit=1.-smoothstep(size-.48,size+.48,s*outer);
    float ratio=outer/max(1.,size);
    float share=area*closer*hit*smoothstep(.25,1.,size)*ratio*ratio;
    coverage+=share;
    front+=color*share;
    if(radius>=.28){
      float back=1.-closer;
      if(radius<outer-.01){
        tap=p+offset*radius;
        q=(floor(tap*pixels)+.5)/pixels;
        other=atDepth(q);
        back=1.-smoothstep(.015,.10,other-z);
        color=tapColor(tap,q,other,radius);
      }
      plane+=color*(area*back);
      kept+=area*back;
    }
    dir=mat2(-.73736888,.67549029,-.67549029,-.73736888)*dir;
  }
  vec4 baseColor=kept>.0001?mix(center,plane/kept,smoothstep(.25,1.,radius)):center;
  if(coverage<=.0001)return baseColor;
  float alpha=min(1.,coverage/float(taps));
  front/=coverage;
  // If an antialiased edge already contains foreground, avoid adding it a
  // second time when the sharp plane receives light from the front layer.
  if(support>.01&&alpha>.04&&radius<outer*.7){
    behind/=support;
    vec4 delta=front-behind;
    float energy=dot(delta,delta);
    vec4 excess=baseColor-behind;
    float partial=clamp(dot(excess,delta)/max(energy,.0001),0.,1.);
    vec4 residue=excess-delta*partial;
    float fit=smoothstep(.008,.08,energy)*(1.-smoothstep(.006,.09,dot(residue,residue)));
    float edge=smoothstep(.04,.31,alpha)*(1.-smoothstep(.2,.7,radius/outer));
    baseColor=mix(baseColor,behind,fit*edge*smoothstep(.0,.16,partial));
  }
  return mix(baseColor,front,alpha);
}
void main(){
  vec2 p=gl_FragCoord.xy/pixels;
  vec4 original=texture(source,p);
  if(mode<0||style.z<=0.||p.x<style.w){outColor=original;return;}
  float z=level(texelFetch(base,ivec2(gl_FragCoord.xy),0).rg);
  vec4 color=original;
  if(mode==0){
    color=vec4(vec3(z)*original.a,original.a);
  }else if(mode==1){
    color=blurAt(p,z,original);
  }else if(mode==2){
    float fog=gate(distanceFromBand(z))*tint.w;
    color.rgb=mix(original.rgb,tint.rgb*original.a,fog);
  }else if(mode==3){
    float delta=z-lens.x;
    float inside=1.-gate((style.x>0.?-delta:style.x<0.?delta:abs(delta))-lens.y);
    color=original*mix(inside,1.-inside,style.y);
  }else if(mode==4){
    // Trace the displaced field front to back. The first intersection wins.
    vec2 shift=displacement/pixels;
    float previous=1.;
    float lower=0.,upper=0.;
    for(int i=0;i<=24;++i){
      float t=1.-float(i)/24.;
      vec2 q=p-shift*(t-lens.x);
      if(atDepth(q)>=t){lower=t;upper=previous;break;}
      previous=t;
    }
    for(int i=0;i<5;++i){
      float mid=.5*(lower+upper);
      if(atDepth(p-shift*(mid-lens.x))>=mid)lower=mid;
      else upper=mid;
    }
    color=texture(source,p-shift*(.5*(lower+upper)-lens.x));
  }else if(mode==5){
    color=vec4(heat(z)*original.a,original.a);
  }else if(mode==6){
    float line=abs(fract(z*12.+.5)-.5);
    float value=1.-smoothstep(.015,max(.03,fwidth(z)*12.),line);
    color=vec4(mix(original.rgb*.72+heat(z)*original.a*.28,vec3(original.a),value*.83),original.a);
  }
  outColor=style.z>=1.?color:mix(original,color,style.z);
}`


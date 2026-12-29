// All grade inputs are straight display-referred RGB. Render targets use
// premultiplied alpha. The colour pass never changes coverage, even in a halo.
export const gradeFragment=`#version 300 es
precision highp float;
precision highp sampler3D;
precision highp sampler2D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D sourceFrame,curveMap;
uniform sampler3D palette;
uniform vec3 domainMin,domainMax;
uniform float lutSize,lutStrength;
uniform vec2 resolution;
uniform float seconds,amount;
uniform int cubeOrder,bakeByte;
uniform vec4 primary,tone,range,chroma;
uniform vec4 wheel[4];
uniform vec2 wheelBlend;
uniform vec4 bands[8];
uniform vec4 pick,pickRange;
uniform bool showKey,useCurve,useBands,useTone;
uniform bool useRelations,useMixer;
uniform vec4 mixer[3],gradient,mapInk[3],winStyle,winRect;
uniform vec2 halation;
uniform vec4 textureStyle,edge,grit;
const vec3 luminance=vec3(.2126,.7152,.0722);
float yOf(vec3 col){return dot(col,luminance);}
vec3 straight(vec4 c){return c.rgb/max(.000001,c.a);}
float noise(vec2 p){
  vec3 t=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  t+=dot(t,t.yzx+33.33);
  return fract((t.x+t.y)*t.z);
}
vec3 toHsl(vec3 col){
  float hi=max(col.r,max(col.g,col.b)),lo=min(col.r,min(col.g,col.b));
  float d=hi-lo,l=.5*(hi+lo);
  if(d<.000001)return vec3(0.,0.,l);
  float h=hi==col.r?(col.g-col.b)/d:hi==col.g?(col.b-col.r)/d+2.:(col.r-col.g)/d+4.;
  return vec3(mod(h*60.+360.,360.),d/max(.000001,1.-abs(2.*l-1.)),l);
}
vec3 fromHsl(vec3 hsl){
  vec3 hue=clamp(abs(mod(hsl.x/60.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);
  float amp=(1.-abs(2.*hsl.z-1.))*hsl.y;
  return vec3(hsl.z)+(hue-.5)*amp;
}
float qualifier(vec3 src){
  if(pick.w<.5)return 1.;
  vec3 hsl=toHsl(src);
  float d=abs(mod(hsl.x-pick.x+540.,360.)-180.);
  float softness=pick.z;
  float mask=1.-smoothstep(pick.y*(1.-softness),pick.y+.001,d);
  float w=max(.002,softness*.18);
  if(pickRange.x>0.)mask*=smoothstep(pickRange.x-w,pickRange.x,hsl.y);
  if(pickRange.y>0.)mask*=smoothstep(pickRange.y-w,pickRange.y,yOf(src));
  if(pickRange.z<1.)mask*=1.-smoothstep(pickRange.z,pickRange.z+w,yOf(src));
  return pickRange.w>.5?1.-mask:mask;
}
vec3 selective(vec3 col){
  vec3 hsl=toHsl(col);
  vec3 delta=vec3(0.);
  for(int i=0;i<8;i++){
    vec4 a=bands[i],b=bands[(i+1)%8];
    float right=i==7?360.:b.w;
    if(hsl.x>=a.w&&hsl.x<right)delta=mix(a.xyz,b.xyz,smoothstep(a.w,right,hsl.x));
  }
  float chromatic=smoothstep(0.,.14,hsl.y);
  hsl.x+=delta.x*chromatic;
  hsl.y=clamp(hsl.y*(1.+delta.y),0.,1.);
  hsl.z=clamp(hsl.z+delta.z*chromatic*.46,0.,1.);
  return fromHsl(hsl);
}
float areaWeight(){
  if(winStyle.x<.5)return 1.;
  vec2 d=(uv-winRect.xy)*resolution;
  vec2 dir=vec2(cos(winStyle.y),sin(winStyle.y));
  vec2 local=vec2(dot(d,dir),dot(d,vec2(-dir.y,dir.x)))/(winRect.zw*resolution);
  float m;
  if(winStyle.x>2.5){
    float v=clamp(.5+.5*local.x,0.,1.);
    m=mix(v,v*v*(3.-2.*v),winStyle.z);
  }else{
    float r=winStyle.x<1.5?length(local):max(abs(local.x),abs(local.y));
    float aa=1./max(1.,min(winRect.z*resolution.x,winRect.w*resolution.y));
    m=1.-smoothstep(1.-max(aa,winStyle.z),1.+aa*.5,r);
  }
  return winStyle.w>.5?1.-m:m;
}
// Move chroma toward grey only as far as needed to fit the requested luma.
vec3 fitLuma(vec3 c,float y){
  vec3 delta=c-yOf(c);
  float low=max(-min(delta.r,min(delta.g,delta.b)),.00001);
  float high=max(max(delta.r,max(delta.g,delta.b)),.00001);
  return y+delta*min(1.,min(y/low,(1.-y)/high));
}
vec3 secondary(vec3 c){
  vec3 hsl=toHsl(c);
  vec3 x=(vec3(hsl.x/360.,yOf(c),hsl.y)*1023.+.5)/1024.;
  vec3 h=texture(curveMap,vec2(x.x,.75)).rgb-.5;
  float lum=texture(curveMap,vec2(x.y,.75)).a;
  float sat=texture(curveMap,vec2(x.z,.25)).a;
  float mixIn=smoothstep(0.,.14,hsl.y);
  hsl.x+=h.x*360.*mixIn;
  hsl.y=clamp(hsl.y*(1.+2.*h.y)*4.*lum*sat,0.,1.);
  hsl.z=clamp(hsl.z+h.z*mixIn,0.,1.);
  return fromHsl(hsl);
}
// Tetrahedral interpolation follows the neutral diagonal exactly, even on
// GPUs that use fixed-point interpolation weights for half-float textures.
vec3 lookupCube(vec3 p){
  vec3 q=p*(lutSize-1.);
  ivec3 cell=min(ivec3(floor(q)),ivec3(int(lutSize)-2));
  vec3 f=q-vec3(cell);
  float high=max(f.r,max(f.g,f.b)),low=min(f.r,min(f.g,f.b));
  float mid=clamp(f.r+f.g+f.b-high-low,low,high);
  ivec3 a=f.r>=max(f.g,f.b)?ivec3(1,0,0):f.g>=f.b?ivec3(0,1,0):ivec3(0,0,1);
  ivec3 b=f.b<=min(f.r,f.g)?ivec3(1,1,0):f.g<=f.r?ivec3(1,0,1):ivec3(0,1,1);
  return texelFetch(palette,cell,0).rgb*(1.-high)
    +texelFetch(palette,cell+a,0).rgb*(high-mid)
    +texelFetch(palette,cell+b,0).rgb*(mid-low)
    +texelFetch(palette,cell+ivec3(1),0).rgb*low;
}
vec3 look(vec3 src){
  vec3 c=src;
  if(useTone){
    c*=exp2(vec3(primary.x)+vec3(primary.y*.57+primary.z*.31,-.59*primary.z,-.57*primary.y+.31*primary.z));
    float y=max(0.,yOf(c)),p=range.x;
    c=(c-p)*exp2(1.45*primary.w)+p;
    float dark=1.-smoothstep(.03,.68,y),light=smoothstep(.32,.97,y);
    c+=vec3(.35*tone.x*light+.34*tone.y*dark+.31*tone.z*smoothstep(.55,1.,y)+.31*tone.w*(1.-smoothstep(0.,.44,y)));
    float f=smoothstep(.0,1.,clamp(yOf(c)+wheelBlend.x*.3,0.,1.)),soft=.1+.39*wheelBlend.y;
    float s=1.-smoothstep(.25-soft,.25+soft,f),h=smoothstep(.75-soft,.75+soft,f);
    vec4 adjust=wheel[3]+s*wheel[0]+max(0.,1.-s-h)*wheel[1]+h*wheel[2];
    c+=adjust.rgb+vec3(adjust.w*.45);
    c=mix(c,c*.67+.18,range.y);
    float purity=clamp(max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b),0.,1.);
    float sat=(1.+chroma.x)*max(0.,1.+chroma.y*(1.-purity));
    c=mix(vec3(yOf(c)),c,sat);
  }
  if(useBands)c=selective(clamp(c,0.,1.));
  if(useRelations)c=secondary(clamp(c,0.,1.));
  if(useCurve){
    vec3 x=(clamp(c,0.,1.)*1023.+.5)/1024.;
    c=vec3(texture(curveMap,vec2(x.r,.25)).r,texture(curveMap,vec2(x.g,.25)).g,texture(curveMap,vec2(x.b,.25)).b);
  }
  if(useMixer){
    vec4 v=vec4(clamp(c,0.,1.),1.);
    c=vec3(dot(mixer[0],v),dot(mixer[1],v),dot(mixer[2],v));
    if(gradient.w>.5)c=fitLuma(c,yOf(v.rgb));
  }
  if(gradient.x>0.){
    float y=clamp(yOf(c),0.,1.);
    vec3 ink=y<gradient.y?mix(mapInk[0].rgb,mapInk[1].rgb,y/gradient.y):mix(mapInk[1].rgb,mapInk[2].rgb,(y-gradient.y)/(1.-gradient.y));
    c=mix(c,mix(ink,fitLuma(ink,y),gradient.z),gradient.x);
  }
  if(lutStrength>0.){
    vec3 p=clamp((c-domainMin)/(domainMax-domainMin),0.,1.);
    c=mix(c,lookupCube(p),lutStrength);
  }
  return c;
}
vec3 finishStyle(vec3 c,vec3 src){
  float detail=textureStyle.x;
  if(abs(detail)>.0001){
    vec2 d=1.5/resolution;
    vec4 avg=texture(sourceFrame,uv+vec2(d.x,0.))+texture(sourceFrame,uv-vec2(d.x,0.))
      +texture(sourceFrame,uv+vec2(0.,d.y))+texture(sourceFrame,uv-vec2(0.,d.y));
    if(avg.a>.00001)c+=vec3(detail*yOf(src-straight(avg))*(detail>0.?1.78:.9));
  }
  if(textureStyle.y>0.||textureStyle.z>0.||halation.x>0.){
    vec3 blur=vec3(0.),halo=vec3(0.);
    float weights=0.,brights=0.;
    // A low-discrepancy disc keeps the cost bounded for broad, soft veils.
    for(int i=0;i<18;i++){
      float t=float(i)+.5,a=t*2.399963,r=sqrt(t/18.);
      vec2 d=vec2(cos(a),sin(a))*r*edge.x/resolution;
      vec4 px=texture(sourceFrame,uv+d);
      float weight=(1.-.68*r);
      blur+=px.rgb*weight;
      float bright=weight*smoothstep(textureStyle.w-.12,textureStyle.w+.12,yOf(straight(px)));
      halo+=px.rgb*bright;
      brights+=px.a*bright;
      weights+=weight*px.a;
    }
    if(weights>.00001){
      if(textureStyle.y>0.)c=mix(c,look(blur/weights),.5*textureStyle.y);
      if(textureStyle.z>0.&&brights>.00001){
        halo=look(halo/brights)*(brights/weights);
        c+=(1.-clamp(c,0.,1.))*halo*textureStyle.z*1.5;
      }
      if(halation.x>0.){
        float spill=max(0.,brights/weights-smoothstep(textureStyle.w-.12,textureStyle.w+.12,yOf(src)));
        vec3 tint=fromHsl(vec3(halation.y,.92,.57));
        c+=(1.-clamp(c,0.,1.))*tint*spill*halation.x*2.35;
      }
    }
  }
  if(edge.y!=0.){
    float dist=length((uv-.5)*1.41421356);
    float v=smoothstep(edge.z*(1.-edge.w),min(1.3,edge.z+.65*edge.w),dist);
    c*=exp2(-edge.y*v*2.5);
  }
  if(grit.x>0.){
    vec2 p=floor(uv*resolution/grit.y)+mod(floor(seconds*24.),1024.)*vec2(71.,31.);
    float a=noise(p)-.5;
    vec3 n=mix(vec3(a),vec3(a,noise(p.yx+17.)-.5,noise(p+45.)-.5),grit.z);
    c+=n*grit.x*.32*(1.-.48*abs(2.*clamp(yOf(c),0.,1.)-1.));
  }
  return c;
}
void main(){
  vec4 frame;
  if(cubeOrder>0){
    int x=int(gl_FragCoord.x);
    frame=vec4(vec3(float(x%cubeOrder),float(x/cubeOrder),floor(gl_FragCoord.y))/float(cubeOrder-1),1.);
  }else frame=texture(sourceFrame,uv);
  if(frame.a<=.000001){outColor=vec4(0.);return;}
  vec3 src=clamp(straight(frame),0.,1.);
  float mask=qualifier(src)*areaWeight();
  vec3 c=look(src);
  if(cubeOrder==0)c=finishStyle(c,src);
  c=mix(src,clamp(c,0.,1.),amount*mask);
  if(showKey)c=vec3(mask);
  if(cubeOrder>0){
    vec3 word=floor(c*65535.+.5);
    c=(bakeByte==1?floor(word/256.):mod(word,256.))/255.;
  }
  outColor=vec4(c*frame.a,frame.a);
}`


// White type with separated glyphs has one paint operation per covered
// pixel. Ask the native font rasterizer how it paints each coverage level
// at the current opacity. Multiplying the final bitmap by alpha instead
// would alter antialiased edges. Keep both the map and samples on the GPU.
const locate=`#version 300 es
precision highp int;
precision highp float;
uniform highp sampler2D source;
flat out vec4 coord;
void main(){
  int w=textureSize(source,0).x;
  ivec2 p=ivec2(gl_VertexID%w,gl_VertexID/w);
  float a=floor(texelFetch(source,p,0).a*255.+.5);
  gl_PointSize=1.;
  gl_Position=vec4(a==0.?-2.:(a+.5)/128.-1.,0.,0.,1.);
  coord=vec4(p.x&255,p.x>>8,p.y&255,p.y>>8)/255.;
}`
const save=`#version 300 es
precision highp float;
flat in vec4 coord;
out vec4 result;
void main(){result=coord;}`
const apply=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D source,base,matte;
uniform float amount;
out vec4 pixel;
void main(){
  float a=texelFetch(source,ivec2(gl_FragCoord.xy),0).a;
  if(a==0.){pixel=vec4(0.);return;}
  ivec4 v=ivec4(texelFetch(base,ivec2(int(a*255.+.5),0),0)*255.+.5);
  ivec2 xy=v.xz+(v.yw<<8);
  pixel=all(equal(xy,ivec2(0)))?vec4(a*amount):texelFetch(matte,xy,0);
}`

const coverage=`#version 300 es
precision highp float;
uniform highp sampler2D source;
uniform float amount;
out vec4 pixel;
void main(){
  pixel=texelFetch(source,ivec2(gl_FragCoord.xy),0)*amount;
}`
export {locate,save,apply,coverage}

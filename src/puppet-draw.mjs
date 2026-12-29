import {planeVertex} from './shaders.mjs'
import {puppetPoses,puppetGrid,maxPins} from './puppet.mjs'
import {clamp} from './math.mjs'

// The ordinary plane program and its constant packet stay unchanged. Pinned
// planes use the same UV, matte, paint, depth, lighting and color equations.
// This variant also goes through the build-time GLSL -> HLSL compiler.
const deform=`
uniform ivec3 ppGrid;
uniform vec4 ppAnchor[48],ppDelta[48];
uniform float ppStiff;
vec2 gridCorner(){
  int cell=gl_VertexID/6;
  int k=gl_VertexID%6;
  vec2 base=vec2(cell%ppGrid.x,cell/ppGrid.x);
  vec2 off=vec2(k==1||k==4||k==5?1.:0.,k==2||k==3||k==5?1.:0.);
  return (base+off)/vec2(ppGrid.xy);
}
vec2 puppetPoint(vec2 pt){
  float total=.13;
  vec2 src=vec2(0.),dst=vec2(0.),sum=vec2(0.),cov=vec2(0.);
  for(int i=0;i<48;++i){
    if(i>=ppGrid.z)break;
    vec4 data=ppAnchor[i],motion=ppDelta[i];
    vec2 p=data.xy-pt,q=p+motion.xy;
    float d=dot(p,p)*data.z;
    if(d>=1.)continue;
    if(d<1e-10)return pt+motion.xy;
    float f=1.-d,w=data.w*f*f*f/(d+.0001);
    total+=w;
    src+=w*p;dst+=w*q;
    cov+=w*(vec2(dot(p,q),p.x*q.y-p.y*q.x)+(.012/data.z)*motion.zw);
    sum+=w*(q-mat2(motion.z,motion.w,-motion.w,motion.z)*p);
  }
  src/=total;
  cov-=vec2(dot(src,dst),src.x*dst.y-src.y*dst.x);
  float norm=length(cov);
  if(norm<.0001)return pt+sum/total;
  vec2 r=cov/norm;
  return pt+sum/total+ppStiff*((dst-sum)/total-mat2(r.x,r.y,-r.y,r.x)*src);
}
`
export const puppetVertex=planeVertex
  .replace('void main(){',deform+'\nvoid main(){')
  .replace('hasRepeater?corner:vec2(gl_VertexID&1,gl_VertexID>>1)','gridCorner()')
  .replace('vec2 point=(raw-.5)*size*expSize;', 'vec2 point=puppetPoint((raw-.5)*size*expSize);')
  .replace('vec2 local=(raw-.5)*tileA.zw;', 'vec2 local=puppetPoint((raw-.5)*size)/size*tileA.zw;')

export function bindPuppet(gl,u,l,time){
  const grid=puppetGrid(l),pins=puppetPoses(l,time)
  const anchors=new Float32Array(4*Math.min(maxPins,pins.length)),delta=new Float32Array(anchors.length)
  for(let i=0;i<anchors.length/4;i++){
    const a=pins[i],j=i*4
    anchors.set([a.x,a.y,1/(a.size*a.size),a.weight],j)
    delta.set([a.dx,a.dy,a.cos,a.sin],j)
  }
  gl.uniform4fv(u.ppAnchor,anchors)
  gl.uniform4fv(u.ppDelta,delta)
  gl.uniform1f(u.ppStiff,clamp(l.puppet.stiff/100,0,1))
  gl.uniform3i(u.ppGrid,grid[0],grid[1],pins.length)
  return 6*grid[0]*grid[1]
}

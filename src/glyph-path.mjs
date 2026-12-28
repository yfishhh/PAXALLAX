// Raster tracing for glyph and shape splitting. Samples sit at pixel centres and
// marching squares walks with the interior on the visual right, so outer
// contours run clockwise and holes counter-clockwise: nonzero fill keeps holes.
import {round} from './math.mjs'

const sat=v=>Math.min(1,Math.max(0,v))

export function traceContours(alpha,W,H,T=128){
  const at=(i,j)=>(i<0||j<0||i>=W||j>=H)?0:alpha[j*W+i]
  const nodes=new Map(),starts=new Map(),segs=[]
  const cross=(i,j,horizontal)=>{
    const a=at(i,j),b=horizontal?at(i+1,j):at(i,j+1)
    const key=(horizontal?'h':'v')+i+','+j
    if(!nodes.has(key))nodes.set(key,horizontal?[i+.5+sat((T-a)/(b-a)),j+.5]:[i+.5,j+.5+sat((T-a)/(b-a))])
    return key
  }
  const link=(from,to)=>{
    segs.push([from,to])
    if(!starts.has(from))starts.set(from,[])
    starts.get(from).push(segs.length-1)
  }
  for(let j=-1;j<H;j++)for(let i=-1;i<W;i++){
    const a=at(i,j),b=at(i+1,j),c=at(i+1,j+1),d=at(i,j+1)
    const code=(a>=T?8:0)|(b>=T?4:0)|(c>=T?2:0)|(d>=T?1:0)
    if(code===0||code===15)continue
    const top=()=>cross(i,j,true),bottom=()=>cross(i,j+1,true),left=()=>cross(i,j,false),right=()=>cross(i+1,j,false)
    switch(code){
      case 1:link(left(),bottom());break
      case 2:link(bottom(),right());break
      case 3:link(left(),right());break
      case 4:link(right(),top());break
      case 6:link(bottom(),top());break
      case 7:link(left(),top());break
      case 8:link(top(),left());break
      case 9:link(top(),bottom());break
      case 11:link(top(),right());break
      case 12:link(right(),left());break
      case 13:link(right(),bottom());break
      case 14:link(bottom(),left());break
      case 5:
        if((a+b+c+d)/4>=T){link(left(),top());link(right(),bottom())}
        else{link(right(),top());link(left(),bottom())}
        break
      case 10:
        if((a+b+c+d)/4>=T){link(top(),right());link(bottom(),left())}
        else{link(top(),left());link(bottom(),right())}
        break
    }
  }
  const used=new Uint8Array(segs.length),loops=[]
  for(let s=0;s<segs.length;s++){
    if(used[s])continue
    const pts=[]
    let i=s
    while(i!=null&&!used[i]){
      used[i]=1
      pts.push(nodes.get(segs[i][0]))
      i=(starts.get(segs[i][1])||[]).find(k=>!used[k])
    }
    if(pts.length>=3)loops.push(pts)
  }
  return loops
}

// 8-connected components of the covered area, so touching strokes stay together.
export function labelComponents(alpha,W,H,T=128){
  const labels=new Int32Array(W*H).fill(-1),stack=new Int32Array(W*H),sizes=[]
  let count=0
  for(let start=0;start<W*H;start++){
    if(alpha[start]<T||labels[start]>=0)continue
    const id=count++
    let top=0,size=0
    stack[top++]=start;labels[start]=id
    while(top){
      const i=stack[--top],x=i%W,y=(i-x)/W
      size++
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(!dx&&!dy)continue
        const nx=x+dx,ny=y+dy
        if(nx<0||ny<0||nx>=W||ny>=H)continue
        const n=ny*W+nx
        if(alpha[n]>=T&&labels[n]<0){labels[n]=id;stack[top++]=n}
      }
    }
    sizes.push(size)
  }
  return {labels,count,sizes}
}

function labelNear(loop,labels,W,H){
  const [x0,y0]=loop[0],[x1,y1]=loop[1]
  const dx=x1-x0,dy=y1-y0,len=Math.hypot(dx,dy)||1
  for(const side of [1,-1]){
    const x=Math.floor(x0-side*dy/len*.6),y=Math.floor(y0+side*dx/len*.6)
    if(x>=0&&y>=0&&x<W&&y<H&&labels[y*W+x]>=0)return labels[y*W+x]
  }
  const cx=Math.floor(x0),cy=Math.floor(y0)
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const x=cx+dx,y=cy+dy
    if(x>=0&&y>=0&&x<W&&y<H&&labels[y*W+x]>=0)return labels[y*W+x]
  }
  return -1
}

// One group per connected component, or a single group when parts is false.
export function analyzeField(alpha,W,H,{T=128,parts=true}={}){
  const {labels,count}=labelComponents(alpha,W,H,T)
  if(!count)return []
  const groups=Array.from({length:count},()=>[])
  for(const loop of traceContours(alpha,W,H,T)){
    const id=labelNear(loop,labels,W,H)
    if(id>=0)groups[id].push(loop)
  }
  let found=groups.filter(g=>g.length)
  if(!parts&&found.length>1)found=[found.flat()]
  return found.map(loops=>{
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
    for(const loop of loops)for(const [x,y] of loop){
      if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y
    }
    return {loops,cx:(x0+x1)/2,cy:(y0+y1)/2,w:x1-x0,h:y1-y0}
  })
}

function simplify(pts,eps){
  if(pts.length<3)return pts
  const keep=new Uint8Array(pts.length),stack=[[0,pts.length-1]]
  keep[0]=keep[pts.length-1]=1
  while(stack.length){
    const [s,e]=stack.pop()
    const ax=pts[s][0],ay=pts[s][1],dx=pts[e][0]-ax,dy=pts[e][1]-ay,len=Math.hypot(dx,dy)
    let far=-1,most=eps
    for(let i=s+1;i<e;i++){
      const px=pts[i][0]-ax,py=pts[i][1]-ay
      const d=len<1e-9?Math.hypot(px,py):Math.abs(px*dy-py*dx)/len
      if(d>most){most=d;far=i}
    }
    if(far>0){keep[far]=1;stack.push([s,far],[far,e])}
  }
  return pts.filter((_,i)=>keep[i])
}

// Douglas-Peucker on a closed loop, split at its most distant pair of points.
export function simplifyLoop(pts,eps=.6){
  if(pts.length<4)return pts
  let far=0,best=-1
  for(let i=1;i<pts.length;i++){
    const d=(pts[i][0]-pts[0][0])**2+(pts[i][1]-pts[0][1])**2
    if(d>best){best=d;far=i}
  }
  const a=simplify(pts.slice(0,far+1),eps),b=simplify(pts.slice(far).concat([pts[0]]),eps)
  return a.slice(0,-1).concat(b.slice(0,-1))
}

// Closed polygon to the mask-path layout: x, y, inX, inY, outX, outY per point.
// Handles follow the neighbour tangent and scale with each segment, so uneven
// spacing cannot overshoot; sharp turns become corners.
export function loopToPath(pts,corner=38){
  const n=pts.length,out=[]
  for(let i=0;i<n;i++){
    const p=pts[i],a=pts[(i-1+n)%n],b=pts[(i+1)%n]
    const ux=p[0]-a[0],uy=p[1]-a[1],vx=b[0]-p[0],vy=b[1]-p[1]
    const lu=Math.hypot(ux,uy),lv=Math.hypot(vx,vy)
    const turn=Math.acos(sat((ux*vx+uy*vy)/((lu*lv)||1)))
    const tx=b[0]-a[0],ty=b[1]-a[1],tl=Math.hypot(tx,ty)||1
    const sharp=turn>corner*Math.PI/180
    const hx=sharp?0:tx/tl,hy=sharp?0:ty/tl
    out.push(p[0],p[1],-hx*lu/3||0,-hy*lu/3||0,hx*lv/3||0,hy*lv/3||0)
  }
  return out
}

// Contours of one group, recentred on the group and converted to layer pixels.
export function contoursToPath(group,{eps=.6,scale=1,precision=3}={}){
  const {cx,cy}=group
  return group.loops.map(loop=>loopToPath(simplifyLoop(loop,eps)).map((v,i)=>round(i%6<2?(v-(i%6?cy:cx))/scale:v/scale,precision)))
}

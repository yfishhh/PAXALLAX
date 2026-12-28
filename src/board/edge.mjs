import {clamp} from '../math.mjs'
import {morph,cleanIslands,soften,bounds,iou} from './mask.mjs'

// Fit foreground and background colours on opposite sides of each uncertain
// edge. A local prior wins on a flat patch, the nearer palette wins at a step.
export function attachEdge(data,prior,w,h,radius=4,amount=.86,guard=null){
  if(!amount||!radius)return prior
  const r=Math.max(1,Math.round(radius)),out=prior.slice()
  const inner=morph(prior,w,h,-Math.max(1,Math.round(r*.62)))
  const outer=morph(prior,w,h,r)
  const shade=soften(prior,w,h,Math.max(1,Math.ceil(r*.6)))
  const seed=guard||prior
  const rays=[]
  for(let j=0;j<16;j++)rays.push([Math.cos(j*Math.PI*.125),Math.sin(j*Math.PI*.125)])
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    if(inner[i]||!outer[i])continue
    const k=i*4
    if(data[k+3]<12){out[i]=0;continue}
    const R=data[k],G=data[k+1],B=data[k+2]
    let f=1e7,b=f,u=0,v=0,n=0
    for(const [dx,dy] of rays){
      const length=(n%2?1.78:1.14)*r+1
      const X=Math.round(x+dx*length),Y=Math.round(y+dy*length)
      if(X<0||Y<0||X>=w||Y>=h)continue
      const id=Y*w+X,p=4*id
      const d=(R-data[p])**2+1.45*(G-data[p+1])**2+(B-data[p+2])**2
      if(seed[id]&&(inner[id]||shade[id]>226))f=Math.min(f,d)
      else if(!seed[id]&&(!outer[id]||shade[id]<25))b=Math.min(b,d)
      n++
    }
    if(!n||f>1e6||b>1e6)continue
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue
      const id=i+dy*w+dx,k=4*id
      const d=Math.abs(data[k]-R)+Math.abs(data[k+1]-G)+Math.abs(data[k+2]-B)
      const wgt=1/(1+d*d*.0016)
      u+=wgt*(prior[id]?1:-1);v+=wgt
    }
    const vote=(b-f)/(b+f+248)
    const bias=(shade[i]/127.5-1)*.62+.26*(prior[i]?1:-1)+.12*u/Math.max(.01,v)
    out[i]=vote*amount+bias*(1.-amount*.62)>=0?255:0
  }
  return out
}

export function decodeCandidate(grid,w,h,encW,encH){
  const map=new Uint8Array(w*h),sx=encW/(4*w),sy=encH/(4*h)
  for(let y=0,p=0;y<h;y++){
    const v=clamp((y+.5)*sy-.5,0,254.999),i=256*Math.floor(v),fy=v%1
    for(let x=0;x<w;x++,p++){
      const u=clamp((x+.5)*sx-.5,0,254.999),j=i+Math.floor(u),fx=u%1
      const a=grid[j]+fx*(grid[j+1]-grid[j]),b=grid[j+256]+fx*(grid[j+257]-grid[j+256])
      map[p]=a+(b-a)*fy>=127.5?255:0
    }
  }
  return map
}
export function chooseCandidates(logits,scores,pixels,w,h,encW,encH,cues,ref=null,detail=.84){
  const choices=[],points=cues.filter(p=>p[2]<2)
  for(let i=0;i<3;i++){
    const coarse=decodeCandidate(logits.subarray(i*65536,(i+1)*65536),w,h,encW,encH)
    const size=bounds(coarse,w,h)
    const hits=points.filter(([x,y,label])=>!!coarse[clamp(Math.round(y),0,h-1)*w+clamp(Math.round(x),0,w-1)]===(label===1)).length/Math.max(1,points.length)
    const area=(size?.n||0)/(w*h),agreement=ref?iou(coarse,ref):0
    const rank=clamp(scores[i],0,1.05)*.83+hits*1.12+agreement*1.74-(area>.96?.97:area<.0001?1.8:0)
    choices.push({mask:coarse,score:scores[i],index:i,rank,size,hits})
  }
  if(!ref&&points.length<=4&&points.every(q=>q[2]===1)){
    // A badge or a printed mark can score above the enclosing object. Prefer
    // the full silhouette when both are confident and cover the same extent.
    for(const a of choices){
      const box=a.size
      if(!box||a.score<.70||a.hits<1||box.n>w*h*.86)continue
      for(const b of choices){
        const part=b.size
        if(!part||box.n<part.n*1.38||Math.max(part.w/box.w,part.h/box.h)<.48||a.score<b.score-.145)continue
        let intersect=0
        for(let k=0;k<a.mask.length;k++)if(a.mask[k]&&b.mask[k])intersect++
        if(intersect/part.n>.82){
          a.rank+=.105*Math.min(1.8,Math.log2(box.n/part.n))
        }
      }
    }
  }
  choices.sort((a,b)=>b.rank-a.rank)
  for(const item of ref?choices.slice(0,1):choices){
    item.mask=cleanIslands(attachEdge(pixels,item.mask,w,h,Math.max(2,Math.round(Math.max(w,h)*.006)),detail),w,h,Math.min(40,Math.ceil(w*h*.000026)))
  }
  return choices
}
// Distant interior samples make steadier prompts than a bounding-box centre,
// which can be empty for an open hand or a ring.
export function guidance(mask,w,h,n=5){
  const box=bounds(mask,w,h)
  if(!box)return []
  const radius=Math.max(1,Math.min(22,Math.floor(Math.min(box.w,box.h)*.095)))
  const inner=morph(mask,w,h,-radius),outer=morph(mask,w,h,radius)
  const safe=bounds(inner,w,h)?inner:mask
  const points=[],step=Math.max(1,Math.floor(Math.min(box.w,box.h)/28))
  for(let k=0;k<n;k++){
    let best=-1e12,p
    for(let y=box.t;y<=box.b;y+=step)for(let x=box.l;x<=box.r;x+=step){
      if(!safe[y*w+x])continue
      let d=0
      if(k){
        d=1e12
        for(const q of points)d=Math.min(d,Math.hypot(x-q[0],y-q[1]))
      }
      d-=Math.hypot(x-box.x,y-box.y)*(k?.41:1)
      if(d>best){best=d;p=[x,y,1]}
    }
    if(!p||points.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<radius*2))break
    points.push(p)
  }
  const edge=radius*2
  for(const [x,y] of [[box.l-edge,box.y],[box.r+edge,box.y],[box.x,box.t-edge],[box.x,box.b+edge],[box.x,box.y]]){
    if(x>=0&&x<w&&y>=0&&y<h&&!outer[(y|0)*w+(x|0)])points.push([x,y,0])
  }
  return points
}


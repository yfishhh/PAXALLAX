import {clamp} from './math.mjs'
import {layoutPoints,figureBounds} from './figure.mjs'

// Estimate a starting layout from a cutout's alpha coverage. All samples
// remain on this device. Use a bounded buffer and ignore detached specks.
export function fitSilhouette(data,width,height,area,layout){
  if(!(width>=8&&height>=8&&width*height<=512*512)||data?.length!==4*width*height)return null
  const n=width*height,seen=new Uint8Array(n),q=new Int32Array(n)
  let total=0,biggest=0,main=null
  for(let i=0;i<n;i++)if(data[i*4+3]>=56){seen[i]=1;total++}
  if(total>n*.97||total<24)return null
  for(let origin=0;origin<n;origin++){
    if(!seen[origin])continue
    let left=width,right=0,top=height,bottom=0,k=0,end=1
    seen[origin]=0;q[0]=origin
    while(k<end){
      const pt=q[k++],x=pt%width,y=(pt/width)|0
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(x+dx<0||x+dx>=width)continue
        const idx=pt+dy*width+dx
        if(seen[idx]){seen[idx]=0;q[end++]=idx}
      }
    }
    if(end>biggest){biggest=end;main={left,right,top,bottom,indices:q.slice(0,end)}}
  }
  if(!main||biggest<Math.max(24,total*.34))return null
  const {left,right,top,bottom,indices}=main,w=right-left+1,h=bottom-top+1
  if(w<6||h<14||w/h>2.05||h/w>9)return null
  const scaleX=area.w/width,scaleY=area.h/height
  const box={x:area.x+left*scaleX,y:area.y+top*scaleY,w:w*scaleX,h:h*scaleY}
  const points=layoutPoints(layout,box),map=new Uint8Array(n)
  for(const idx of indices)map[idx]=1
  function scan(v){
    const y=clamp(Math.round(top+v*h),top,bottom),row=[]
    for(let x=left;x<=right;x++){
      if(!map[y*width+x])continue
      const start=x
      while(x<right&&map[y*width+x+1])x++
      if(x-start>=Math.max(0,w*.009-1))row.push({a:start,b:x,c:(start+x+1)/2,span:x-start+1})
    }
    return row
  }
  const center=left+w*.5
  const sourceX=u=>area.x+u*scaleX
  const rel=r=>(points[r][1]-box.y)/box.h
  for(const r of ['head','neck','chest','root']){
    const row=scan(rel(r))
    const run=row.find(q=>q.a<=center&&q.b+1>=center)
    const leftLeg=row.findLast(q=>q.c<center),rightLeg=row.find(q=>q.c>center)
    const c=run||(r==='root'&&leftLeg&&rightLeg?{c:(leftLeg.c+rightLeg.c)/2}:row.sort((a,b)=>b.span-a.span)[0])
    if(c&&Math.abs(c.c-center)<w*.21)points[r][0]=sourceX(c.c)
  }
  const cx=(points.root[0]-area.x)/scaleX
  for(const r of ['Shoulder','Elbow','Hand','Hip','Knee','Foot']){
    if(!points['l'+r])continue
    const row=scan(rel('l'+r)),leg=['Hip','Knee','Foot'].includes(r)
    for(const s of ['l','r']){
      const side=s==='l'?-1:1,key=s+r,pt=points[key]
      const candidates=row.filter(a=>(a.c-cx)*side>w*.042)
      const outer=s==='l'?candidates[0]:candidates.at(-1)
      const inner=s==='l'?candidates.at(-1):candidates[0]
      const pelvis=r==='Hip'&&row.find(q=>q.a<=cx&&q.b+1>=cx)
      // A relaxed hand often crosses the hip scanline. Anchor a joined
      // pelvis on the centre run and ignore outlying wrists for leg joints.
      if(pelvis)pt[0]=sourceX(pelvis.c+side*.25*Math.min(w*.46,pelvis.span))
      else if(leg&&inner&&inner.span<w*.48&&Math.abs(inner.c-cx)<w*.29)pt[0]=sourceX(inner.c)
      else if(!leg&&r!=='Shoulder'&&outer&&outer.span<w*.28)pt[0]=sourceX(outer.c)
      else if(!leg&&row.length===1&&row[0].span>w*.19){
        const k=r==='Shoulder'?.355:.421
        pt[0]=sourceX(row[0].c+side*k*row[0].span)
      }
    }
  }
  return points
}
export function figureFit(l,kind,source){
  if(!source||l.type!=='image')return null
  try{
    const k=Math.min(1,352/Math.max(l.w,l.h)),w=Math.max(1,Math.round(l.w*k)),h=Math.max(1,Math.round(l.h*k))
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(source,0,0,w,h)
    return fitSilhouette(ctx.getImageData(0,0,w,h).data,w,h,figureBounds(l),kind)
  }catch{return null}
}

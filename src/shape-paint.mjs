import {clamp,rad} from './math.mjs'
import {shapePaths,shapeBounds,copiesOf} from './shape-style.mjs'
function path2D(paths,open){
  const result=new Path2D()
  for(const a of paths){
    result.moveTo(a[0],a[1])
    for(let i=0;i<a.length-(open?6:0);i+=6){
      const j=(i+6)%a.length
      result.bezierCurveTo(a[i]+a[i+4],a[i+1]+a[i+5],a[j]+a[j+2],a[j+1]+a[j+3],a[j],a[j+1])
    }
    if(!open)result.closePath()
  }
  return result
}
// Walk contours by actual arc length. Dash phase and trim phase are independent.
function cutStroke(paths,l){
  const a=clamp(l.trimA*.01,0,1),b=clamp(l.trimB*.01,0,1)
  const length=b>=a?b-a:1-a+b
  if(length>=.999999)return null
  const result=new Path2D()
  if(!length)return result
  const start=((a+l.trimSpin/360)%1+1)%1,end=start+length
  const windows=end<=1?[[start,end]]:[[start,1],[0,end-1]]
  for(const path of paths){
    const pts=[[path[0],path[1],0]]
    let total=0
    for(let i=0;i<path.length-(l.openPath?6:0);i+=6){
      const j=(i+6)%path.length
      const n=path[i+4]||path[i+5]||path[j+2]||path[j+3]?40:1
      for(let k=1;k<=n;k++){
        const t=k/n,s=1-t
        const at=d=>path[i+d]*s**3+3*(path[i+d]+path[i+4+d])*s*s*t+3*(path[j+d]+path[j+2+d])*s*t*t+path[j+d]*t**3
        const x=at(0),y=at(1),last=pts.at(-1)
        total+=Math.hypot(x-last[0],y-last[1]);pts.push([x,y,total])
      }
    }
    for(const [a,b] of windows){
      let moved=false
      for(let i=1;i<pts.length;i++){
        const [u,v,d]=pts[i-1],[x,y,e]=pts[i]
        if(e<=d||e<=a*total||d>=b*total)continue
        const pair=f=>{const q=clamp((total*f-d)/(e-d),0,1);return [u+(x-u)*q,v+(y-v)*q]}
        if(!moved){result.moveTo(...pair(a));moved=true}
        result.lineTo(...pair(b))
      }
    }
  }
  return result
}
function color(ctx,l){
  if(l.fillMode!=='linear'&&l.fillMode!=='radial')return l.fill
  const x=Math.cos(l.fillAngle*rad),y=Math.sin(l.fillAngle*rad)
  const r=Math.max(.001,(Math.abs(x*l.w)+Math.abs(y*l.h))/2)
  const p=r*l.fillShift*.01
  const g=l.fillMode==='radial'?ctx.createRadialGradient(x*p,y*p,0,x*p,y*p,Math.max(1,l.w,l.h)*.6):
    ctx.createLinearGradient((p-r)*x,(p-r)*y,(p+r)*x,(p+r)*y)
  g.addColorStop(0,l.fill);g.addColorStop(1,l.fillB)
  return g
}
export function drawVector(canvas,l,q,surface){
  const paths=shapePaths(l),copies=copiesOf(l),box=shapeBounds(l,paths,copies)
  const ctx=surface(canvas,box.width,box.height,q)
  const region=path2D(paths,l.openPath)
  const trimmed=l.stroke>0&&((l.trimA??0)>0||(l.trimB??100)<100)?cutStroke(paths,l):null
  ctx.save()
  ctx.lineJoin=l.lineJoin||'round';ctx.lineCap=l.lineCap||'round';ctx.miterLimit=5
  ctx.lineWidth=Math.max(.001,l.stroke);ctx.strokeStyle=l.outline
  if(l.dash>0){ctx.setLineDash([Math.max(.1,l.dash),Math.max(.1,l.gap)]);ctx.lineDashOffset=l.dashOffset}
  for(const item of copies){
    if(item.alpha<.0001)continue
    ctx.save()
    ctx.translate(item.x,item.y);ctx.rotate(item.a*rad);ctx.scale(item.scale,item.scale)
    const stroke=()=>{
      ctx.globalAlpha=item.alpha*clamp((l.outlineAlpha??100)*.01,0,1)
      ctx.stroke(trimmed||region)
    }
    if(l.shape==='path'&&l.stroke>0)stroke()
    if(!l.openPath&&!l.hollow){
      ctx.globalAlpha=item.alpha*clamp((l.fillAlpha??100)*.01,0,1)
      ctx.fillStyle=color(ctx,l)
      ctx.fill(region,l.shape==='ring'||l.winding==='evenodd'?'evenodd':'nonzero')
    }
    if(l.shape!=='path'&&l.stroke>0)stroke()
    ctx.restore()
  }
  ctx.restore()
  return {...box,w:l.w,h:l.h}
}

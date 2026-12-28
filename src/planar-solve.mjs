import {clamp,round} from './math.mjs'
import {I3,mm,inv3,normH,warp,normal,errorH} from './vision.mjs'
import {areaOf,applyH,bounds,inside,convex,scaleSpace,mixPath,between} from './plane-geometry.mjs'
import {buildPyramid,detectCorners,trackPoints} from './tracking.mjs'

// Fit in a local isotropic coordinate frame. An 80px decal on a 4K frame
// should have the same numerical conditioning as one filling the screen.
const dofs={position:2,similarity:4,affine:6,perspective:8}
const shift=(x,y)=>[1,0,x,0,1,y,0,0,1]
function modelMatrix(d){
  if(d.length===2)return shift(...d)
  if(d.length===4)return [1+d[0],-d[1],d[2],d[1],1+d[0],d[3],0,0,1]
  return [1+d[0],d[1],d[2],d[3],1+d[4],d[5],d[6]||0,d[7]||0,1]
}
function fit(data,n,prev,tol){
  if(data.length<n/2)return null
  const ls=normal(n)
  for(const p of data){
    const [x,y,u,v]=p
    const d=prev?errorH(prev,p)/tol:0
    if(d>2||!Number.isFinite(d))continue
    const z=prev?prev[6]*x+prev[7]*y+1:1
    const weight=(p[4]??1)/((1+d*d*4)*Math.max(.05,z*z))
    if(n===2){
      ls.add([1,0],u-x,weight);ls.add([0,1],v-y,weight)
    }else if(n===4){
      ls.add([x,-y,1,0],u-x,weight);ls.add([y,x,0,1],v-y,weight)
    }else{
      ls.add([x,y,1,0,0,0,-x*u,-y*u],u-x,weight)
      ls.add([0,0,0,x,y,1,-x*v,-y*v],v-y,weight)
    }
  }
  const d=ls.solve()
  return d&&modelMatrix(d)
}
function validLocal(h){
  if(!h?.every(Number.isFinite)||Math.abs(h[6])+Math.abs(h[7])>1.8)return false
  const det=(h[0]-h[6]*h[2])*(h[4]-h[7]*h[5])-(h[1]-h[7]*h[2])*(h[3]-h[6]*h[5])
  return det>.008&&det<90
}
function consensus(pairs,n,tol){
  const size=n/2,count=pairs.length
  if(count<Math.max(4,size*2))return null
  let best=null,cost=count,s=613
  const trial=n===8?76:n===6?44:25
  for(let i=-1;i<trial;i++){
    const sub=[]
    if(i>=0)while(sub.length<size){
      s=(Math.imul(s,1664525)+1013904223)>>>0
      const item=pairs[Math.floor(s/4294967296*count)]
      if(!sub.includes(item))sub.push(item)
    }
    const h=fit(i<0?pairs:sub,n)
    if(!validLocal(h))continue
    let loss=0
    for(const pt of pairs){
      const r=errorH(h,pt)/tol
      loss+=Math.min(1,r*r)
      if(loss>cost)break
    }
    if(loss<cost){best=h;cost=loss}
    if(cost<count*.035)break
  }
  if(!best)return null
  for(let k=0;k<4;k++){
    const h=fit(pairs,n,best,tol)
    if(!validLocal(h))break
    best=h
  }
  const errors=pairs.map(p=>errorH(best,p))
  const good=errors.filter(v=>v<=tol)
  if(good.length<Math.max(4,size*2,count*.30))return null
  return {h:best,n,count:good.length,cost:errors.reduce((s,x)=>s+Math.min(1,(x/tol)**2),0)}
}
function localFrame(path){
  const {x,y,u,v,width,height}=bounds(path)
  const cx=(x+u)/2,cy=(y+v)/2,s=Math.max(width,height,1)
  return {s,cx,cy,to:[s,0,cx,0,s,cy,0,0,1],from:[1/s,0,-cx/s,0,1/s,-cy/s,0,0,1]}
}
function estimate(points,model,region,tol){
  const {cx,cy,s,to,from}=region
  const data=points.map(([x,y,u,v,ncc])=>[(x-cx)/s,(y-cy)/s,(u-cx)/s,(v-cy)/s,ncc])
  let best=null
  const limit=model==='auto'?8:dofs[model]||8
  for(const n of [2,4,6,8]){
    if(n>limit)break
    if(model!=='auto'&&n<limit&&n!==4)continue
    const r=consensus(data,n,tol/s)
    if(!r)continue
    const cost=r.cost+.29*n
    if(!best||model!=='auto'&&n===limit||cost<best.loss)best={...r,loss:cost}
  }
  if(!best)return null
  return {h:normH(mm(mm(to,best.h),from)),n:best.n}
}
const sample=(image,x,y)=>{
  const {w,data}=image,a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b,i=b*w+a
  return (data[i]*(1-dx)+data[i+1]*dx)*(1-dy)+(data[i+w]*(1-dx)+data[i+w+1]*dx)*dy
}
function support(path,holes,w,h){
  const region=bounds(path)
  const accept=(x,y)=>inside(path,x,y)&&!holes.some(poly=>inside(poly,x,y))
  return {bounds:region,accept,w,h}
}
function textureSamples(image,mask,k,local,limit){
  const {w,h,data}=image,{x,y,u,v}=mask.bounds
  const points=[]
  const stride=Math.max(1,Math.sqrt((u-x)*(v-y)/limit)/k)
  for(let b=Math.max(1,y/k);b<=Math.min(h-2,v/k);b+=stride){
    const j=Math.floor(b)
    for(let a=Math.max(1,x/k);a<=Math.min(w-2,u/k);a+=stride){
      const i=Math.floor(a),index=j*w+i
      const px=(i+.5)*k-.5,py=(j+.5)*k-.5
      if(!mask.accept(px,py))continue
      const gx=.5*(data[index+1]-data[index-1]),gy=.5*(data[index+w]-data[index-w])
      if(gx*gx+gy*gy<3)continue
      const X=(px-local.cx)/local.s,Y=(py-local.cy)/local.s
      const z=-gx*X-gy*Y
      points.push({x:px,y:py,t:data[index],g2:[gx,gy],g4:[-z,gy*X-gx*Y,gx,gy],g8:[gx*X,gx*Y,gx,gy*X,gy*Y,gy,z*X,z*Y]})
    }
  }
  return {points,values:new Float32Array(points.length)}
}
function photometry(ref,next,h,k){
  const {points,values}=ref
  let sx=0,sy=0,sxx=0,syy=0,sxy=0,n=0
  for(let i=0;i<points.length;i++){
    const {x,y,t}=points[i],z=h[6]*x+h[7]*y+h[8]
    const a=((h[0]*x+h[1]*y+h[2])/z+.5)/k-.5,b=((h[3]*x+h[4]*y+h[5])/z+.5)/k-.5
    if(!(a>=0&&a<next.w-1&&b>=0&&b<next.h-1)){values[i]=-1;continue}
    const v=sample(next,a,b)
    values[i]=v
    sx+=t;sy+=v;sxx+=t*t;syy+=v*v;sxy+=t*v;n++
  }
  const vx=n*sxx-sx*sx,vy=n*syy-sy*sy
  if(!n||Math.min(vx,vy)<n*n*1.2)return null
  const gain=clamp(Math.sqrt(vx/vy),.58,1.75)
  return {gain,bias:clamp((sx-sy*gain)/n,-65,65),ncc:(n*sxy-sx*sy)/Math.sqrt(vx*vy),coverage:n/points.length}
}
function residual(ref,stats,index){
  return ref.values[index]*stats.gain+stats.bias-ref.points[index].t
}
// Inverse compositional alignment against the original texture, not the last
// optical-flow estimate. Robust residual weights limit moving foreground bias.
function align(template,pyr,initial,n,local,coarse,detailed){
  const {to,from,s}=local
  let h=initial
  for(let level=Math.min(coarse,pyr.length-1);level>=0;level--){
    const k=1<<level,ref=template[level],points=ref.points
    if(points.length<Math.max(24,n*5))continue
    for(let pass=0;pass<(detailed?8:5);pass++){
      const stats=photometry(ref,pyr[level],h,k)
      if(!stats||stats.coverage<.22||stats.ncc<.06)break
      const ls=normal(n),cut=pass===0?24:pass<3?13:8
      for(let i=0;i<points.length;i++){
        if(ref.values[i]<0)continue
        const d=residual(ref,stats,i)
        const w=1/(1+(d/cut)**2)
        const pt=points[i]
        ls.add(n===2?pt.g2:n===4?pt.g4:pt.g8,d*k/s,w*w)
      }
      const v=ls.solve(.00025)
      if(!v||!v.every(Number.isFinite))break
      const step=Math.hypot(...v)*s/k
      if(step<.002||step>22)break
      const inv=inv3(modelMatrix(v))
      if(!inv)break
      const update=normH(mm(h,mm(mm(to,inv),from)))
      if(!update)break
      h=update
      if(step<.018)break
    }
  }
  return h
}
function checkPose(h,ref,next,area,points,detail){
  if(!h)return null
  const poly=applyH(h,area)
  if(!convex(poly)||poly.some(([x,y])=>x<-next.w*2||x>next.w*3||y<-next.h*2||y>next.h*3))return null
  const ratio=areaOf(poly)/areaOf(area)
  if(ratio<.018||ratio>35)return null
  const stats=photometry(ref,next,h,1)
  if(!stats||stats.coverage<.18)return null
  let good=0,sq=0
  for(let i=0;i<ref.points.length;i++)if(ref.values[i]>=0){
    const r=Math.abs(residual(ref,stats,i))
    if(r<18)good++
    sq+=Math.min(r,25)**2
  }
  const near=points.flatMap(p=>{
    const d=errorH(h,p)
    return d<(detail?1.5:2)?[d]:[]
  })
  const rms=near.length?Math.sqrt(near.reduce((sum,v)=>sum+v*v,0)/near.length):0
  const fraction=good/ref.points.length,match=near.length/Math.max(8,points.length)
  const photo=clamp((stats.ncc-.1)/.85,0,1)*.55+fraction*.45
  const score=clamp((photo*.72+match*.14+Math.min(1,near.length/24)*.14)*Math.sqrt(stats.coverage),0,1)
  return {h,score,rms,inliers:near.length,photo,quality:score-.035*Math.sqrt(sq/ref.points.length)/25,
    viable:stats.ncc>.26&&fraction>.22&&(photo>.64||near.length>=5&&score>.4)}
}
// Coarse texture search is a fallback for a first-frame jump or a cover.
// It never promotes a match without checking the full-resolution reference.
function relocate(ref,next,h,k){
  const {points}=ref
  const stride=Math.max(1,Math.floor(points.length/98)),points2=[]
  for(let i=0;i<points.length;i+=stride){
    const {x,y,t}=points[i],q=warp(h,x,y)
    points2.push([(q[0]+.5)/k-.5,(q[1]+.5)/k-.5,t])
  }
  if(points2.length<18)return null
  let best=.24,guess
  const r=clamp(Math.round(next.w*.19),6,36)
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    let n=0,sx=0,sy=0,sxx=0,syy=0,sxy=0
    for(let a=0;a<points2.length;a++){
      const q=points2[a],x=q[0]+i,y=q[1]+j,t=q[2]
      if(x<0||x>=next.w-1||y<0||y>=next.h-1)continue
      const v=sample(next,x,y)
      sx+=t;sy+=v;sxx+=t*t;syy+=v*v;sxy+=t*v;n++
    }
    if(n<points2.length*.42)continue
    const gain=(n*sxy-sx*sy)/Math.sqrt((n*sxx-sx*sx)*(n*syy-sy*sy)+1)
    if(gain>best){best=gain;guess=mm(shift(i*k,j*k),h)}
  }
  return guess
}
function interpolateLost(rows,quad){
  for(let i=0;i<rows.length;){
    if(!rows[i].lost){i++;continue}
    const from=i-1
    while(i<rows.length&&rows[i].lost)i++
    const a=rows[from]?.h||rows[i]?.h||I3(),b=rows[i]?.h||a
    const left=applyH(a,quad),right=applyH(b,quad)
    for(let j=from+1;j<i;j++){
      rows[j].h=a===b?a.slice():between(quad,mixPath(left,right,(j-from)/(i-from)))||a
    }
  }
}
function insideMargin(mask,x,y,k){
  return mask.accept(x,y)&&mask.accept(x-k,y)&&mask.accept(x+k,y)&&mask.accept(x,y-k)&&mask.accept(x,y+k)
}
export function trackPlanar(frames,w,h,opts){
  const {area,holes=[],surface,model='auto',detailed=false,onProgress}=opts
  const ref=clamp(Math.round(opts.reference||0),0,frames.length-1)
  if(frames.length<2||frames.some(a=>a?.length!==w*h))throw Error('需要至少两帧完整画面')
  const px=a=>a.map(([x,y])=>[w*x,h*y])
  const path=px(area),quad=px(surface),region=localFrame(path),mask=support(path,holes.map(px),w,h)
  if(Math.abs(areaOf(path))<160||!convex(quad))throw Error('跟踪区域过小或角点交叉，请重新框选有纹理的平面')
  const levels=Math.max(2,Math.min(4,Math.floor(Math.log2(Math.min(mask.bounds.width,mask.bounds.height)/18))+1))
  const base=buildPyramid(frames[ref],w,h,levels)
  const template=base.map((layer,i)=>textureSamples(layer,mask,1<<i,region,detailed?3100:1800))
  if(template[0].points.length<36)throw Error('选区纹理太少，请扩大范围，包含图案、文字或清晰的边角')
  const density=detailed?156:98
  const initial=detectCorners(frames[ref],w,h,{bounds:mask.bounds,accept:(x,y)=>insideMargin(mask,x,y,2),
    grid:true,border:5,quality:.004,minDist:clamp(region.s/29,3,11),max:density})
  if(initial.length<3)throw Error('没有足够的稳定特征点，请扩大选区或换一个清晰的参考帧')
  const seeds=initial.map(({x,y},id)=>({x,y,id}))
  const rows=Array(frames.length)
  rows[ref]={h:I3(),score:1,inliers:seeds.length,rms:0,points:seeds.slice(0,48).flatMap(pt=>[pt.x/w,pt.y/h])}
  let done=1
  const options={win:detailed?5:4,iters:10,bidirectional:true,fbThreshold:detailed?1:1.45,minNcc:detailed?.61:.53}
  const spanOK=(a,b,max)=>{
    const pts=applyH(a,quad),last=applyH(b,quad)
    return pts.every(([x,y],i)=>Math.hypot(x-last[i][0],y-last[i][1])<max)
  }
  for(const dir of [1,-1]){
    let last=I3(),delta=I3(),prev=base,features=seeds,missed=0
    for(let i=ref+dir;i>=0&&i<frames.length;i+=dir){
      const next=buildPyramid(frames[i],w,h,levels)
      const predicted=missed<4?normH(mm(delta,last))||last:last
      const invLast=inv3(last),motion=mm(predicted,invLast)
      const match=(from,pts,move)=>trackPoints(from,next,pts,{...options,predict:pt=>{
        const [x,y]=warp(move,pt.x,pt.y)
        return {dx:x-pt.x,dy:y-pt.y,maxStep:2}
      }})
      const flow=match(prev,features,motion)
      const pairs=flow.map(p=>[...warp(invLast,p.x0,p.y0),p.x1,p.y1,p.ncc])
      const fit=estimate(pairs,model,region,detailed?1.15:1.65)
      let best=null
      const tryPose=(guess,n,coarse,ps=pairs)=>{
        if(!guess||!inv3(guess))return
        const pose=align(template,next,guess,n,region,coarse,detailed)
        for(const h of [pose,guess]){
          const check=checkPose(h,template[0],next[0],quad,ps,detailed)
          if(!check||!check.viable||best&&check.quality<=best.quality)continue
          if(!spanOK(check.h,last,Math.max(w*.42,region.s*.9)*(1+missed)))continue
          best={...check,ps}
        }
      }
      let family=fit?.n||dofs[model]||4
      if(model==='auto'&&family<4)family=4
      if(fit)tryPose(fit.h,family,detailed?1:0)
      if(!best?.viable||best.photo<.63){
        tryPose(predicted,family,Math.min(levels-1,2))
      }
      if(!best?.viable){
        let level=levels-1
        while(level>1&&template[level].points.length<32)level--
        const wide=relocate(template[level],next[level],predicted,1<<level)
        if(wide){
          const direct=match(base,seeds,wide).map(p=>[p.x0,p.y0,p.x1,p.y1,p.ncc])
          const fresh=estimate(direct,model,region,1.7)
          tryPose(fresh?.h||wide,fresh?.n||family,level,direct)
        }
      }
      if(best?.viable){
        const pose=best.h
        const keepers=best.ps.filter(p=>errorH(pose,p)<(detailed?1.5:2))
        rows[i]={h:scaleSpace(pose,1/w,1/h),score:round(best.score,4),inliers:best.inliers,rms:round(best.rms,3),
          points:keepers.slice(0,48).flatMap(p=>[p[2]/w,p[3]/h])}
        // Measure a new inter-frame velocity only across consecutive observations.
        delta=missed||!spanOK(pose,last,w*.11)?I3():normH(mm(pose,invLast))||I3()
        last=pose;prev=next;missed=0
        features=keepers.map((q,id)=>({x:q[2],y:q[3],id}))
        // Re-seed original texture points, never adopt an occluder's corners.
        if(features.length<seeds.length*.60||Math.abs(i-ref)%9===0){
          features=seeds.map(({x,y,id})=>{
            const v=warp(last,x,y)
            return {x:v[0],y:v[1],id}
          }).filter(({x,y})=>x>3&&x<w-3&&y>3&&y<h-3)
        }
      }else{
        missed++
        rows[i]={score:0,rms:0,inliers:0,lost:true,points:[]}
      }
      onProgress?.({phase:'plane',index:++done,total:frames.length,frame:i,score:rows[i].score})
    }
  }
  if(!rows.some((r,i)=>i!==ref&&!r.lost))throw Error('没有找到下一帧中的同一平面。请框入更多纹理，或缩短范围以避开切镜')
  interpolateLost(rows,surface)
  return rows
}

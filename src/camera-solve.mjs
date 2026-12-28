// A calibrated, monocular structure-from-motion solver. The first frame fixes
// the world origin and orientation. Median point distance fixes the arbitrary
// scale of a reconstruction. Pixel precision is measured on observed tracks.
import {dot,unit,cross,sub,clamp} from './math.mjs'
import {I3,mm,mv,transpose,normal,so3,axesOf,quantile,cameraEuler,robustH,errorH,warp} from './vision.mjs'

const times=(a,s)=>a.map(v=>v*s)
const plus=(a,b)=>a.map((v,i)=>v+b[i])
const ray=(o,w,h,f)=>[(o.x-w/2)/f,(o.y-h/2)/f,1]
const cameraCenter=cam=>mv(transpose(cam.R),times(cam.t,-1))
const view=(cam,X)=>plus(mv(cam.R,X),cam.t)
const zero=()=>({R:I3(),t:[0,0,0]})
const err=(cam,X,q)=>{
  const [x,y,z]=view(cam,X)
  return z<=.01?Infinity:Math.hypot(x/z-q[0],y/z-q[1])
}

// Jacobi eigensystem of a small real symmetric matrix, ascending eigenvalues.
function eigen(A,n){
  const v=new Float64Array(n*n)
  for(let i=0;i<n;i++)v[i*n+i]=1
  for(let sweep=0;sweep<32;sweep++){
    let moved=false
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const p=i*n+i,q=j*n+j,r=i*n+j
      if(Math.abs(A[r])<1e-14*(1+Math.abs(A[p])+Math.abs(A[q])))continue
      const tau=(A[q]-A[p])/(2*A[r])
      const t=(tau<0?-1:1)/(Math.abs(tau)+Math.sqrt(1+tau*tau)),c=1/Math.sqrt(1+t*t),s=c*t
      A[p]-=t*A[r];A[q]+=t*A[r];A[r]=A[j*n+i]=0
      moved=true
      for(let k=0;k<n;k++){
        const a=k*n+i,b=k*n+j
        if(k!==i&&k!==j){
          const x=A[a],y=A[b]
          A[a]=A[i*n+k]=c*x-s*y;A[b]=A[j*n+k]=s*x+c*y
        }
        const x=v[a],y=v[b];v[a]=c*x-s*y;v[b]=s*x+c*y
      }
    }
    if(!moved)break
  }
  return Array.from({length:n},(_,i)=>({val:A[i*n+i],vec:Array.from({length:n},(_,j)=>v[j*n+i])})).sort((a,b)=>a.val-b.val)
}
function essential(rows){
  const M=new Float64Array(81)
  for(const {a:[x,y],b:[u,v]} of rows){
    const d=[u*x,u*y,u,v*x,v*y,v,x,y,1]
    for(let i=0;i<9;i++)for(let j=0;j<=i;j++)M[i*9+j]+=d[i]*d[j]
  }
  for(let i=0;i<9;i++)for(let j=0;j<i;j++)M[j*9+i]=M[i*9+j]
  return eigen(M,9)[0].vec
}
function epipolarError(E,Et,p){
  const a=mv(E,p.a),b=mv(Et,p.b)
  return Math.abs(dot(p.b,a))/Math.max(1e-10,Math.hypot(a[0],a[1],b[0],b[1]))
}
function ransacE(rows,tol){
  if(rows.length<12)return null
  let seed=215411,score=Infinity,best=null
  for(let it=-1;it<128;it++){
    let group=rows
    if(it>=0){
      group=[]
      while(group.length<8){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0
        const p=rows[Math.floor(seed*rows.length/4294967296)]
        if(!group.includes(p))group.push(p)
      }
    }
    const E=essential(group),Et=transpose(E)
    let loss=0
    for(const q of rows){loss+=Math.min(1,(epipolarError(E,Et,q)/tol)**2);if(loss>score)break}
    if(loss<score){score=loss;best=E}
    if(score<rows.length*.06)break
  }
  if(!best)return null
  for(let it=0;it<3;it++){
    const Et=transpose(best),inliers=rows.filter(p=>epipolarError(best,Et,p)<tol)
    if(inliers.length<10)return null
    best=essential(inliers)
  }
  return best
}
function decompose(E){
  const ev=eigen(mm(transpose(E),E),3)
  const Vt=axesOf(ev[2].vec,ev[1].vec)
  const Ut=axesOf(mv(E,ev[2].vec),mv(E,ev[1].vec))
  const U=transpose(Ut),W=[0,-1,0,1,0,0,0,0,1]
  return [W,transpose(W)].map(w=>({R:mm(mm(U,w),Vt),t:Ut.slice(6)}))
}
function triangulate(cam,a,b){
  // Intersect the two rays in a least-squares sense, in reference coordinates.
  const u=mv(cam.R,a),v=b,t=cam.t,uu=dot(u,u),uv=dot(u,v),vv=dot(v,v)
  const det=uu*vv-uv*uv
  if(det<1e-9)return null
  const z=(uv*dot(v,t)-vv*dot(u,t))/det,d=(uu*dot(v,t)-uv*dot(u,t))/det
  if(z<.05||d<.05||z>1000)return null
  return times(plus(times(a,z),mv(transpose(cam.R),sub(times(b,d),t))),.5)
}
function refineRelative(initial,rows,tol){
  let {R,t}=initial
  for(let it=0;it<18;it++){
    const ls=normal(5),u=unit(cross(t,Math.abs(t[0])>.8?[0,1,0]:[1,0,0])),v=cross(t,u)
    for(const q of rows){
      const a=mv(R,q.a),b=q.b,n=cross(a,b),w=cross(b,t),g=cross(a,w)
      const den=Math.max(.03,Math.hypot(w[0],w[1])),r=dot(t,n),e=r/den
      const robust=1/(1+(e/(tol*(it<4?8:2)))**2)
      ls.add([...g,dot(u,n),dot(v,n)],-r,robust/(den*den))
    }
    const d=ls.solve(1e-6)
    if(!d||Math.hypot(...d)>.65)break
    R=mm(so3(d),R);t=unit(plus(t,plus(times(u,d[3]),times(v,d[4]))))
    if(Math.hypot(...d)<1e-8)break
  }
  return {R,t}
}
function relativePose(rows,f){
  const tol=1.1/f,E=ransacE(rows,tol)
  if(!E)return null
  const candidates=decompose(E)
  let best=null
  for(const candidate of candidates){
    if(candidate.R[8]<-.2)continue
    const refined=refineRelative(candidate,rows,tol)
    for(const sign of [1,-1]){
      const cam={R:refined.R,t:times(refined.t,sign)},good=[]
      for(const p of rows){
        const X=triangulate(cam,p.a,p.b)
        if(!X)continue
        const e=Math.max(err(cam,X,p.b),err(zero(),X,p.a))*f
        if(e<1.6)good.push({id:p.id,X,e})
      }
      if(good.length<(Math.max(12,.48*rows.length)))continue
      const med=quantile(good.map(p=>p.X[2]))
      const pts=good.filter(p=>p.X[2]>.12*med&&p.X[2]<med*8)
      const spread=quantile(pts.map(p=>p.X[2]),.8)/Math.max(1e-6,quantile(pts.map(p=>p.X[2]),.2))
      const score=pts.length-quantile(pts.map(p=>p.e))*rows.length*.25
      if(!best||score>best.score)best={score,cam:{R:cam.R,t:times(cam.t,1/med)},points:new Map(pts.map(p=>[p.id,times(p.X,1/med)])),spread}
    }
  }
  return best
}

// Robust Gauss-Newton resection. Use a camera-frame rotation increment, so the
// derivatives are valid for all roll angles, including near a vertical camera.
function resect(initial,rows,points,f,steps=9){
  let cam=initial
  for(let it=0;it<steps;it++){
    const ls=normal(6)
    let n=0
    for(const {id,q} of rows){
      const X=points.get(id)
      if(!X)continue
      const [x,y,z]=view(cam,X)
      if(z<.03)continue
      const u=x/z,v=y/z,dx=q[0]-u,dy=q[1]-v
      const loss=(dx*dx+dy*dy)*f*f,weight=1/(1+loss/(it<2?64:2.25))
      ls.add([-u*v,1+u*u,-v,1/z,0,-u/z],dx,weight)
      ls.add([-1-v*v,u*v,u,0,1/z,-v/z],dy,weight)
      n++
    }
    if(n<7)return null
    const d=ls.solve(1e-6)
    if(!d||Math.hypot(...d)>.8)return null
    const delta=so3(d)
    cam={R:mm(delta,cam.R),t:plus(mv(delta,cam.t),d.slice(3))}
    if(Math.hypot(...d)<1e-8)break
  }
  const errs=rows.filter(o=>points.has(o.id)).map(o=>err(cam,points.get(o.id),o.q)*f)
  const n=errs.filter(e=>e<2.2).length
  return n>=Math.max(7,errs.length*.45)?{...cam,inliers:n,median:quantile(errs)}:null
}
function refinePoint(initial,obs,cams,f){
  let X=initial
  for(let iter=0;iter<3;iter++){
    const ls=normal(3)
    let n=0
    for(const o of obs){
      const cam=cams[o.f]
      if(!cam)continue
      const R=cam.R,[x,y,z]=view(cam,X)
      if(z<.05)continue
      const u=x/z,v=y/z,dx=o.q[0]-u,dy=o.q[1]-v
      const w=1/(1+(dx*dx+dy*dy)*f*f/2.25)
      ls.add([R[0]-u*R[6],R[1]-u*R[7],R[2]-u*R[8]],dx*z,w/(z*z))
      ls.add([R[3]-v*R[6],R[4]-v*R[7],R[5]-v*R[8]],dy*z,w/(z*z))
      n++
    }
    if(n<2)return X
    const d=ls.solve(1e-7)
    if(!d||Math.hypot(...d)>.7*Math.hypot(...X))break
    X=plus(X,d)
    if(Math.hypot(...d)<1e-7)break
  }
  return X
}

function newPoint(obs,cams,f){
  const usable=obs.filter(o=>cams[o.f])
  if(usable.length<3)return null
  const first=usable[0],a=cams[first.f],ca=cameraCenter(a)
  let end=null,dist=0
  for(const o of usable){
    const d=Math.hypot(...sub(cameraCenter(cams[o.f]),ca))
    if(d>dist){end=o;dist=d}
  }
  if(!end||dist<.009)return null
  const b=cams[end.f],R=mm(b.R,transpose(a.R)),t=sub(b.t,mv(R,a.t))
  const firstX=triangulate({R,t},first.q,end.q)
  if(!firstX)return null
  const X=mv(transpose(a.R),sub(firstX,a.t))
  if(X[2]<.1||X[2]>7)return null
  if(quantile(usable.map(o=>err(cams[o.f],X,o.q)*f))>2.5)return null
  return X
}

function pairCandidates(cloud,n,w,h,f){
  const initial=cloud.filter(t=>t.obs[0]?.f===0&&t.obs.length>=3)
  const frames=new Set([n-1,Math.min(n-1,6),Math.min(n-1,12),Math.min(n-1,24)])
  for(let i=1;i<=10;i++)frames.add(Math.round((n-1)*i/10))
  const candidates=[]
  for(const j of frames){
    if(j<2)continue
    const rows=[],pairs=[]
    for(const t of initial){
      const o=t.obs[j]?.f===j?t.obs[j]:t.obs.find(q=>q.f===j)
      if(!o)continue
      const a=ray(t.obs[0],w,h,f),b=ray(o,w,h,f)
      rows.push({id:t.id,a,b})
      pairs.push([a[0]*f/w,a[1]*f/w,b[0]*f/w,b[1]*f/w])
    }
    if(rows.length<14)continue
    const H=robustH(pairs,2.1/w,48,h/w)
    const residual=H?quantile(pairs.map(p=>errorH(H.h,p)*w),.65):4
    const score=Math.min(7,residual)*Math.sqrt(rows.length)
    candidates.push({j,rows,score,residual})
  }
  return candidates.sort((a,b)=>b.score-a.score)
}

function cameraKeys(cams,focalMm,w,h){
  const D=w*focalMm/36,out=[]
  for(let i=0;i<cams.length;i++){
    const c=cams[i],t=cameraCenter(c),angles=cameraEuler(c.R,out[i-1])
    out.push({x:w*.5+D*t[0],y:h*.5+D*t[1],z:D*(t[2]-1),...angles,focal:focalMm})
  }
  return out
}

// Refit a shared focal length over separated view pairs. The Fundamental
// matrix is estimated only once per pair, then converted at each trial focal.
// Fit Sampson distances with a robust loss. Flat minima are ambiguous
// (e.g. pure translation) so these shots keep their supplied focal instead.
function rescaleRows(rows,ratio){
  const adjust=([x,y])=>[x*ratio,y*ratio,1]
  return rows.map(p=>({id:p.id,a:adjust(p.a),b:adjust(p.b)}))
}
function estimateFocal(candidates,w,base,n,minParallax,onProgress){
  const fallback={estimated:false,mm:base,reason:'焦距约束不足，采用 '+base+' mm'}
  const pairs=[]
  for(const c of candidates){
    if(c.residual<minParallax||c.rows.length<26||pairs.some(p=>Math.abs(p.j-c.j)<Math.min(6,Math.max(2,n*.07))))continue
    const rows=c.rows.slice(0,200),E=ransacE(rows,1.1/(w*base/36))
    if(!E)continue
    const Et=transpose(E),filtered=rows.filter(p=>epipolarError(E,Et,p)*w*base/36<1.15)
    if(filtered.length<22)continue
    pairs.push({rows:filtered,E,j:c.j})
    if(pairs.length===4)break
  }
  if(pairs.length<2)return fallback
  const cache=new Map()
  function evaluate(lens){
    if(cache.has(lens))return cache.get(lens)
    const r=lens/base,f=w*lens/36,loss=[]
    for(const {rows,E} of pairs){
      const scaled=rescaleRows(rows,1/r)
      const A=E.map((x,i)=>x*(i%3<2?r:1)*(i<6?r:1))
      let min=Infinity
      for(const pose of decompose(A)){
        if(pose.R[8]<.15)continue
        const {R,t}=refineRelative(pose,scaled,.55/f)
        const [x,y,z]=t,M=mm([0,-z,y,z,0,-x,-y,x,0],R),Mt=transpose(M)
        const quality=scaled.reduce((total,p)=>total+Math.log1p((epipolarError(M,Mt,p)*f/.45)**2),0)/scaled.length
        if(quality<min)min=quality
      }
      if(Number.isFinite(min))loss.push(min)
    }
    const cost=loss.length<pairs.length?Infinity:loss.reduce((a,b)=>a+b,0)/loss.length
    cache.set(lens,cost)
    onProgress?.(cache.size,25)
    return cost
  }
  const trials=[12,16,20,24,28,35,43,52,65,80,100,135,180]
  let best=trials.reduce((a,b)=>evaluate(a)<evaluate(b)?a:b),idx=trials.indexOf(best)
  if(!idx||idx===trials.length-1)return fallback
  let low=trials[idx-1],high=trials[idx+1]
  for(let it=0;it<5;it++){
    const a=(low*2+high)/3,b=(low+high*2)/3
    if(evaluate(a)<evaluate(best))best=a
    if(evaluate(b)<evaluate(best))best=b
    if(evaluate(a)<evaluate(b))high=b
    else low=a
  }
  const loss=evaluate(best),gap=Math.min(evaluate(best*.7),evaluate(best*1.43))-loss
  if(!Number.isFinite(loss)||!Number.isFinite(gap)||gap<Math.max(.006,.075*loss))return fallback
  return {estimated:true,mm:Math.round(best*10)/10}
}
export function solveStructure(cloud,n,w,h,options={}){
  let mm=clamp(options.focalMm??35,8,300),f=w*mm/36
  if(n<3)return {reason:'至少需要 3 帧可跟踪画面'}
  const candidates=pairCandidates(cloud,n,w,h,f)
  if(!candidates.length)return {reason:'跨帧重合点不足 14 个，请缩短分析范围或启用精细分析'}
  const minParallax=Math.max(.78,w*.0016)
  if(candidates[0].residual<minParallax)return {reason:'画面接近平面或纯旋转，视差不足，无法确定深度'}
  let calibration=null
  if(options.estimateFocal){
    calibration=estimateFocal(candidates,w,mm,n,minParallax,options.onCalibration)
    if(calibration.estimated){
      for(const c of candidates)c.rows=rescaleRows(c.rows,mm/calibration.mm)
      mm=calibration.mm;f=w*mm/36
    }
  }
  let seed=null,anchor=0
  for(const c of candidates.slice(0,5)){
    if(c.residual<minParallax)continue
    const r=relativePose(c.rows,f)
    if(!r||r.spread<1.085||Math.hypot(...r.cam.t)<.008||r.points.size<12)continue
    seed=r;anchor=c.j;break
  }
  if(!seed)return {reason:'无法从静态背景建立稳定的三维基准，请避开移动前景或转场'}
  const tracks=cloud.filter(t=>t.obs.length>=3).map(t=>({id:t.id,obs:t.obs.map(o=>({f:o.f,id:t.id,q:ray(o,w,h,f)}))}))
  const frames=Array.from({length:n},()=>[])
  for(const t of tracks)for(const o of t.obs)frames[o.f]?.push(o)
  const cams=new Array(n),points=seed.points
  cams[0]=zero();cams[anchor]=seed.cam
  function extend(i,neighbor){
    if(cams[i])return true
    if(!cams[neighbor])return false
    const pose=resect(cams[neighbor],frames[i],points,f,12)
    if(pose)cams[i]=pose
    return !!pose
  }
  function extendPoints(i){
    for(const t of tracks){
      if(points.has(t.id)||t.obs[0].f>i||t.obs.at(-1).f<i||t.obs[0].f>=i-2)continue
      const X=newPoint(t.obs,cams,f)
      if(X)points.set(t.id,X)
    }
  }
  for(let i=1;i<n;i++){
    if(i>anchor&&(i%6===0||frames[i].filter(o=>points.has(o.id)).length<16))extendPoints(i-1)
    extend(i,i-1)
    if(!cams[i]&&i<anchor)extend(i,anchor)
    if(!cams[i]&&i>1)extend(i,i-2)
  }
  for(let i=n-2;i>0;i--)if(!cams[i])extend(i,i+1)
  if(Array.from(cams).some(c=>!c))return {reason:'中途丢失了背景轨迹，请在丢点或切镜前分段求解'}
  // Alternating robust point and camera updates over all valid observations.
  for(let round=0;round<(options.detailed?5:3);round++){
    for(const t of tracks){
      let X=points.get(t.id)
      if(!X&&round===0)X=newPoint(t.obs,cams,f)
      if(X)points.set(t.id,refinePoint(X,t.obs,cams,f))
    }
    for(let i=1;i<n;i++)cams[i]=resect(cams[i],frames[i],points,f,4)||cams[i]
    options.onProgress?.(round+1,options.detailed?5:3)
  }
  const measured=[],world=[],byFrame=Array.from({length:n},()=>({count:0,square:0})),depths=[]
  for(const t of tracks){
    const X=points.get(t.id)
    if(!X||X[2]<=.1||X[2]>8)continue
    const errors=t.obs.map(o=>err(cams[o.f],X,o.q)*f)
    if(quantile(errors,.75)>1.8)continue
    let count=0,square=0
    for(let i=0;i<t.obs.length;i++){
      const e=errors[i]
      if(e>2.8)continue
      const d=byFrame[t.obs[i].f]
      d.count++;d.square+=e*e
      measured.push(e);count++;square+=e*e
    }
    if(count>=3){
      world.push({id:t.id,X,rms:Math.sqrt(square/count),count})
      if(t.obs[0].f===0)depths.push(X[2])
    }
  }
  if(depths.length<10||byFrame.some(b=>b.count<6))return {reason:'三维内点覆盖不足，建议分段或重新选择特征区域'}
  const ref=quantile(depths)
  for(const cam of cams)cam.t=times(cam.t,1/ref)
  const keys=cameraKeys(cams,mm,w,h)
  if(keys.some(k=>Object.values(k).some(x=>!Number.isFinite(x))))return {reason:'镜头解算退化'}
  const D=f
  for(const pt of world){
    const [x,y,z]=times(pt.X,1/ref)
    pt.X=[w/2+D*x,h/2+D*y,D*(z-1)]
    pt.relDepth=z-1;pt.x=w/2+D*x/z;pt.y=h/2+D*y/z
  }
  return {kind:'structure',keys,world,anchor,focalMm:mm,calibration,frames:byFrame.map(b=>({count:b.count,rms:Math.sqrt(b.square/b.count)})),rms:Math.sqrt(measured.reduce((s,x)=>s+x*x,0)/measured.length)}
}

// Decompose a plane-induced homography. Unlike full reconstruction this
// explicitly assumes the reference plane is fronto-parallel at unit depth.
export function planeCamera(H,width,height,mm,previous,tripod=false){
  const f=mm/36
  const a=[H[0],H[3],f*H[6]],b=[H[1],H[4],f*H[7]],c=[H[2]/f,H[5]/f,1]
  const s=2/(Math.hypot(...a)+Math.hypot(...b))
  const R=tripod?transpose(axesOf(unit(sub(a,times(c,dot(a,c)/dot(c,c)))),cross(c,a))):transpose(axesOf(a,b))
  const t=tripod?[0,0,0]:sub(times(c,s),[R[2],R[5],R[8]])
  const C=cameraCenter({R,t}),D=width*f
  return {x:width/2+D*C[0],y:height/2+D*C[1],z:D*(C[2]-1),...cameraEuler(R,previous),focal:mm}
}


import test from 'node:test'
import assert from 'node:assert/strict'
import {rotate,inverse,pos,translate,mul} from '../src/math.mjs'
import {solveStructure,planeCamera} from '../src/camera-solve.mjs'
import {robustH,warp,errorH,quantile} from '../src/vision.mjs'

export function sceneTracks({w=512,h=288,n=44,noise=.08,planar=false,tripod=false,nPoints=132,lens=35,noPan=false}={}){
  const f=w*lens/36
  let seed=222
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>0)/4294967296
  const keys=Array.from({length:n},(_,i)=>{
    const t=i/(n-1)
    const x=tripod?0:74*t,y=tripod?0:6*Math.sin(t*4),z=tripod?0:20*t
    const [rx,ry,rz]=noPan?[0,0,0]:[1.7*Math.sin(t*4),-5*t,3*Math.sin(t*5)]
    const m=mul(translate(w/2+x,h/2+y,-f+z),rotate(rx,ry,rz))
    return {x:w/2+x,y:h/2+y,z:-f+z,rx,ry,rz,mat:inverse(m)}
  })
  const cloud=[]
  for(let i=0;i<nPoints;i++){
    const depth=planar?1:.62+rand()*.76,px=(rand()-.5)*w*.82,py=(rand()-.5)*h*.8
    const X=[w/2+px*depth,h/2+py*depth,(depth-1)*f]
    const obs=keys.map((k,j)=>{
      const [x,y,z]=pos(k.mat,...X)
      return {f:j,x:w/2+f*x/z+noise*(2*rand()-1)+(i%11===0?j*.66:0),y:h/2+f*y/z+noise*(2*rand()-1)+(i%11===0?-j*.39:0),inlier:true}
    })
    cloud.push({id:i+1,obs,depth})
  }
  return {cloud,keys,w,h,n}
}
test('Calibrated structure from motion fits parallax, rejects independent movement, recovers camera and depth',()=>{
  const {cloud,w,h,n,keys}=sceneTracks()
  const sol=solveStructure(cloud,n,w,h,{detailed:true})
  assert.equal(sol.kind,'structure',sol.reason)
  const depths=cloud.map(p=>p.depth),med=quantile(depths)
  const angular=sol.keys.map((k,i)=>Math.hypot(k.rx-keys[i].rx,k.ry-keys[i].ry,k.rz-keys[i].rz))
  const relative=sol.world.map(p=>Math.abs(1+p.relDepth-depths[p.id-1]/med))
  const translation=sol.keys.map((k,i)=>Math.hypot(k.x-keys[i].x,k.y-keys[i].y,k.z-keys[i].z))
  console.log('geometry',sol.anchor,sol.world.length,'reprojection',sol.rms,'angle',Math.max(...angular),'median depth error',quantile(relative),'translation',Math.max(...translation))
  assert.ok(sol.rms<.22)
  assert.ok(sol.world.length>=106)
  assert.ok(Math.max(...angular)<.35)
  assert.ok(quantile(relative)<.045)
  assert.ok(Math.max(...translation)<8)
})
test('No invented point depth for planar or rotation-only shots',()=>{
  for(const opts of [{planar:true},{tripod:true}]){
    const {cloud,n,w,h}=sceneTracks(opts)
    const sol=solveStructure(cloud,n,w,h)
    assert.ok(sol.reason)
    assert.ok(!sol.world)
  }
})
test('Homography consensus is stable with 25% false matches',()=>{
  const H=[1.02,-.05,.03,.03,.94,-.03,.12,-.08,1]
  const pairs=Array.from({length:80},(_,i)=>{
    const x=(i%10-4.5)*.08,y=(Math.floor(i/10)-3.5)*.07
    const [u,v]=warp(H,x,y)
    return [x,y,u+(i%4===0?.26:0),v]
  })
  const r=robustH(pairs,.003)
  assert.equal(r.inliers,60)
  assert.ok(Math.max(...pairs.filter((p,i)=>i%4!==0).map(p=>errorH(r.h,p)))<1e-6)
})
test('Plane and nodal camera recover the projected reference plane and orientation',()=>{
  for(const tripod of [false,true]){
    const {cloud,keys,w,h}=sceneTracks({planar:true,tripod,noise:0})
    const pairs=cloud.filter((t,i)=>i%11!==0).map(t=>[...([t.obs[0],t.obs.at(-1)].flatMap(o=>[o.x/w-.5,(o.y-h/2)/w]))])
    const H=robustH(pairs).h,k=planeCamera(H,w,h,35,null,tripod),last=keys.at(-1)
    for(const name of ['x','y','z','rx','ry','rz'])assert.ok(Math.abs(k[name]-last[name])<.001,name+' '+k[name]+' vs '+last[name])
  }
})


import {trackGrayFrames,posesToSamples,buildStabilizer,buildCameraTrack} from '../src/tracking.mjs'
import {warpCoord,containsFrame} from '../src/warp-field.mjs'
import {sceneAt,empty,layer} from '../src/project.mjs'
test('Pixel-to-camera test with rendered textured landmarks at varying depths',()=>{
  const {cloud,n,w,h}=sceneTracks({n:36,w:400,h:225,nPoints:170,noise:0})
  const frames=Array.from({length:n},(_,i)=>{
    const a=new Uint8ClampedArray(w*h).fill(16)
    for(const t of cloud){
      const {x,y}=t.obs[i],r=3+t.id%3
      for(let v=Math.max(0,Math.floor(y-r));v<=Math.min(h-1,y+r+1);v++)for(let u=Math.max(0,Math.floor(x-r));u<=Math.min(w-1,x+r+1);u++){
        const dx=u-x,dy=v-y
        const wt=Math.max(0,Math.min(1,r+.5-Math.max(Math.abs(dx),Math.abs(dy))))
        if(wt)a[v*w+u]=16+(90+((t.id*53)%120)+35*Math.sin(dx*.8+t.id)*Math.cos(dy*.9))*wt
      }
    }
    return a
  })
  const {poses,structure,stats}=trackGrayFrames(frames,w,h,{detailed:true})
  console.log('pixel solve',structure?.kind,structure?.reason,structure?.world?.length,structure?.rms,stats.avgInliers)
  assert.equal(structure?.kind,'structure',structure?.reason)
  assert.ok(structure.rms<1)
  const f=poses.map((_,i)=>i),W=w*3,H=h*3,p=empty()
  p.width=W;p.height=H;p.frames=n
  const samples=posesToSamples(poses,f,w/W,h/H,W,H)
  const cam=buildCameraTrack(samples,p,{solveMode:'auto',structure,analysisWidth:w,analysisHeight:h})
  assert.equal(cam.solved,true)
  const errors=[]
  for(const key of cam.keys){
    const c=layer(p,'camera',0,{...key,end:n})
    p.layers=[c]
    const sc=sceneAt(p,key.f)
    for(const pt of structure.world){
      const [x,y,z]=pos(sc.view,...pt.X.map(x=>x*3))
      const q=cloud.map(t=>t.obs[key.f])
      const d=quantile(q.map(o=>Math.hypot((W*.5+x*sc.focal/z)/3-o.x,(H*.5+y*sc.focal/z)/3-o.y)),0)
      errors.push(d)
    }
  }
  console.log('rendered feature to marker distance',quantile(errors))
  assert.ok(quantile(errors)<7)
})
test('Stabilizer perspective and local inverse map match the original motion at the reference plane',()=>{
  const w=1280,h=720,m=[1.04,-.025,.004,.008,1.02,-.006,.07,-.05,1],I=[1,0,0,0,1,0,0,0,1]
  const raw=[{f:0,s:1,rot:0,tx:0,ty:0,H:I},{f:1,s:1.03,rot:.016,tx:7,ty:-5,H:m,field:Array(70).fill(.0005)}]
  for(const method of ['subspace','perspective']){
    const plan=buildStabilizer(raw,{result:'noMotion',method,framing:'autoScale',rollingShutter:0},{width:w,height:h})
    const k=plan.keys[1]
    assert.ok(containsFrame(k,k.crop,w,h))
    for(const [x,y] of [[83,-240],[0,0],[566,214]]){
      const [u,v]=warp(m,x/w,y/w),[xx,yy]=warpCoord(k,x,y,w,h)
      const off=method==='subspace'?.0005*w:0
      assert.ok(Math.hypot(u*w+off-xx,v*w+off-yy)<.005)
    }
  }
})


test('Shared focal fit with moving outliers, wide and telephoto views; ambiguity reported for pure translation',()=>{
  for(const lens of [21,48,68,0]){
    const {cloud,n,w,h}=sceneTracks({lens:lens||30,noise:.055,noPan:!lens})
    const s=solveStructure(cloud,n,w,h,{estimateFocal:true})
    console.log('calibration',lens,s.calibration,s.reason,s.rms)
    assert.equal(s.kind,'structure',s.reason)
    assert.equal(s.calibration.estimated,!!lens)
    if(lens)assert.ok(Math.abs(s.focalMm-lens)/lens<.1)
  }
})


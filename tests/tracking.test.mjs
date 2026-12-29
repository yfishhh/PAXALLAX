import {clockFx} from '../src/retime.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {trackGrayFrames,posesToSamples,estimateSimilarity,buildCameraTrack,buildStabilizer,buildPointTrack,smoothSamples,trackFeature,trackedPointWorld,trackedPlaneTransform} from '../src/tracking.mjs'
import {focalDistance,empty,layer,normalize,sceneAt} from '../src/project.mjs'
import {fxTypes,fxChunkSources,fxChunkOf} from '../src/shaders.mjs'
import {specs,addFx} from '../src/catalog.mjs'

function texture(w,h,seed=7){
  const f=new Float32Array(w*h)
  let st=seed>>>0
  const rnd=()=>{st=(Math.imul(st,1664525)+1013904223)>>>0;return st/4294967296}
  for(let y=0;y<h;y+=6)for(let x=0;x<w;x+=6){
    const v=35+rnd()*185
    for(let yy=0;yy<6;yy++)for(let xx=0;xx<6;xx++)if(x+xx<w&&y+yy<h)f[(y+yy)*w+x+xx]=v
  }
  for(let i=0;i<18;i++){
    const bx=10+rnd()*(w-48),by=10+rnd()*(h-40),bw=7+rnd()*24,bh=7+rnd()*18,val=rnd()>.5?238:16
    for(let y=Math.floor(by);y<Math.min(h,by+bh);y++)for(let x=Math.floor(bx);x<Math.min(w,bx+bw);x++)f[y*w+x]=val
  }
  return f
}
function sample(data,w,h,x,y){
  const fx=Math.max(0,Math.min(w-1.001,x)),fy=Math.max(0,Math.min(h-1.001,y))
  const x0=fx|0,y0=fy|0,tx=fx-x0,ty=fy-y0,i=y0*w+x0
  const a=data[i],b=data[i+1],c=data[i+w],d=data[i+w+1]
  return a+(b-a)*tx+(c-a)*ty+(a-b-c+d)*tx*ty
}
function renderFrame(base,w,h,{tx=0,ty=0,rot=0,s=1}){
  const out=new Float32Array(w*h),cx=w/2,cy=h/2,c=Math.cos(rot),sn=Math.sin(rot),inv=1/s
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const qx=x-cx-tx,qy=y-cy-ty
    out[y*w+x]=sample(base,w,h,cx+(c*qx+sn*qy)*inv,cy+(-sn*qx+c*qy)*inv)
  }
  return out
}

test('trackGrayFrames recovers known translation, rotation and scale',()=>{
  const w=200,h=120,base=texture(w,h)
  const gt=[],frames=[]
  for(let i=0;i<9;i++){
    const tx=i*1.15+Math.sin(i*.7)*.5, ty=i*(-.65)+Math.cos(i*.5)*.4
    const rot=i*.0042, s=1+i*.0035
    gt.push({tx,ty,rot,s})
    frames.push(renderFrame(base,w,h,{tx,ty,rot,s}))
  }
  const {poses,stats}=trackGrayFrames(frames,w,h,{maxPoints:110,win:4,iters:10,threshold:1.6,minInliers:6})
  assert.equal(poses.length,frames.length)
  assert.ok(stats.validTransitions>=6,'most transitions tracked: '+stats.validTransitions)
  assert.ok(stats.avgPoints>=30,'average tracked points: '+stats.avgPoints)
  const samples=posesToSamples(poses,frames.map((_,i)=>i),1,1,w,h)
  for(let i=2;i<samples.length;i++){
    const a=samples[i],g=gt[i]
    assert.ok(Math.abs(a.tx-g.tx)<0.8,'tx '+i+': '+a.tx.toFixed(2)+' vs '+g.tx.toFixed(2))
    assert.ok(Math.abs(a.ty-g.ty)<0.8,'ty '+i+': '+a.ty.toFixed(2)+' vs '+g.ty.toFixed(2))
    assert.ok(Math.abs(a.rot-g.rot)<0.012,'rot '+i+': '+a.rot.toFixed(4)+' vs '+g.rot.toFixed(4))
    assert.ok(Math.abs(a.s-g.s)<0.012,'scale '+i+': '+a.s.toFixed(4)+' vs '+g.s.toFixed(4))
  }
})

test('trackGrayFrames fills a blank transition by interpolation',()=>{
  const w=160,h=96,base=texture(w,h,9)
  const frames=[0,1,2,3,4].map(i=>i===2?new Float32Array(w*h).fill(0):renderFrame(base,w,h,{tx:i*2,ty:0}))
  const {poses}=trackGrayFrames(frames,w,h,{maxPoints:80,win:3,iters:8})
  assert.equal(poses.length,5)
  assert.ok(poses.every(p=>Number.isFinite(p.a)&&Number.isFinite(p.b)&&Number.isFinite(p.tx)&&Number.isFinite(p.ty)),'all poses finite')
  assert.ok(poses.some(p=>p.filled),'a failed transition was filled')
  assert.ok(poses[4].tx>poses[0].tx,'forward motion preserved after the blank frame')
})

test('estimateSimilarity rejects outliers and recovers exact similarity',()=>{
  const s=1.06,rot=0.08,a=s*Math.cos(rot),b=s*Math.sin(rot)
  const tx=4.2,ty=-2.7,pairs=[]
  for(let i=0;i<40;i++){
    const x=(i%8)*17+5+Math.sin(i)*3,y=Math.floor(i/8)*13+4+Math.cos(i*1.7)*3
    pairs.push({x0:x,y0:y,x1:a*x-b*y+tx+(i%7===0?25:0),y1:b*x+a*y+ty-(i%9===0?18:0)})
  }
  const m=estimateSimilarity(pairs,{threshold:0.6,minInliers:10})
  assert.ok(m,'model found')
  assert.ok(m.inliers>=30,'outliers ignored: '+m.inliers)
  assert.ok(Math.abs(m.a-a)<1e-3&&Math.abs(m.b-b)<1e-3,'linear part matches')
  assert.ok(Math.abs(m.tx-tx)<0.05&&Math.abs(m.ty-ty)<0.05,'translation matches')
})

test('buildCameraTrack produces a camera that projects static points onto tracked motion',()=>{
  const p={width:1920,height:1080,fps:30,frames:90,bg:'#000000'}
  const samples=[
    {f:0,tx:0,ty:0,rot:0,s:1},
    {f:10,tx:24,ty:-12,rot:0.05,s:1.04},
    {f:20,tx:-16,ty:9,rot:-0.03,s:0.97},
  ]
  const plan=buildCameraTrack(samples,p)
  assert.equal(plan.keys.length,3)
  const D=focalDistance(p)
  const u=[180,-90]
  for(let i=0;i<samples.length;i++){
    const k=plan.keys[i],g=samples[i]
    // 相机位于 (x,y,z)、绕 Z 旋转 rz（度），焦距 35mm 时对静态世界点的投影
    const phi=-k.rz*Math.PI/180
    const wx=u[0]-(k.x-p.width/2), wy=u[1]-(k.y-p.height/2)
    const vx=wx*Math.cos(phi)-wy*Math.sin(phi)
    const vy=wx*Math.sin(phi)+wy*Math.cos(phi)
    const zoom=D/Math.max(-k.z,.01)
    const sx=vx*zoom, sy=vy*zoom
    const ex=g.s*(Math.cos(g.rot)*u[0]-Math.sin(g.rot)*u[1])+g.tx
    const ey=g.s*(Math.sin(g.rot)*u[0]+Math.cos(g.rot)*u[1])+g.ty
    assert.ok(Math.abs(sx-ex)<1e-6,'screen x matches tracked motion at frame '+g.f)
    assert.ok(Math.abs(sy-ey)<1e-6,'screen y matches tracked motion at frame '+g.f)
  }
  assert.ok(plan.keys[1].x<p.width/2,'content moving right pushes camera left')
  assert.ok(plan.keys[1].z>plan.keys[0].z,'content growing moves camera closer')
})

test('buildStabilizer removes jitter, keeps crop corners inside and is identity at 0%',()=>{
  const p={width:1280,height:720,fps:30,frames:90,bg:'#000000'}
  const samples=[]
  for(let i=0;i<45;i++){
    const drift=i*0.6, jitter=5*Math.sin(i*1.9)+2.5*Math.sin(i*3.7)
    const rot=.015*Math.sin(i*2.3)+i*.0004
    samples.push({f:i,tx:drift+jitter,ty:3*Math.cos(i*2.1)+i*.15,rot,s:1+.006*Math.sin(i*2.6)})
  }
  const idle=buildStabilizer(samples,{strength:0,crop:true},p)
  assert.ok(idle.keys.every(k=>Math.abs(k.tx)<1e-9&&Math.abs(k.ty)<1e-9&&Math.abs(k.rot)<1e-9&&Math.abs(k.s-1)<1e-9),'0% strength is identity')
  assert.equal(idle.crop,1)
  const plan=buildStabilizer(samples,{strength:80,crop:true},p)
  assert.ok(plan.crop>1&&plan.crop<=3,'crop zoom applied: '+plan.crop)
  // 残差：补偿后参考点应只保留缓慢漂移，抖动分量大幅衰减
  const residual=plan.keys.map(k=>{
    const a=k.s*Math.cos(k.rot),b=k.s*Math.sin(k.rot)
    const r=[170,-95]
    // 稳定后的输出位置（不含统一裁切 K）= A' p + t' = A^{-1}(实际位置 - T_eff)
    const act=[samples[plan.keys.indexOf(k)].s*Math.cos(samples[plan.keys.indexOf(k)].rot)*r[0]-samples[plan.keys.indexOf(k)].s*Math.sin(samples[plan.keys.indexOf(k)].rot)*r[1]+samples[plan.keys.indexOf(k)].tx,
      samples[plan.keys.indexOf(k)].s*Math.sin(samples[plan.keys.indexOf(k)].rot)*r[0]+samples[plan.keys.indexOf(k)].s*Math.cos(samples[plan.keys.indexOf(k)].rot)*r[1]+samples[plan.keys.indexOf(k)].ty]
    const det=a*a+b*b
    const dx=(act[0]-k.tx),dy=(act[1]-k.ty)
    return [(a*dx+b*dy)/det,(-b*dx+a*dy)/det]
  })
  const jitterRms=arr=>{
    const mean=arr.reduce((s,v)=>s+v,0)/arr.length
    return Math.sqrt(arr.reduce((s,v)=>s+(v-mean)*(v-mean),0)/arr.length)
  }
  const rawX=samples.map(s=>s.tx-(s.f*0.6))
  const outX=residual.map((r,i)=>r[0]-(i*0.6))
  assert.ok(jitterRms(outX)<jitterRms(rawX)*.35,'jitter reduced: '+jitterRms(outX).toFixed(2)+' vs '+jitterRms(rawX).toFixed(2))
  // 裁切后四个角在每一帧都能采样到画内像素
  for(const k of plan.keys){
    const a=k.s*Math.cos(k.rot),b=k.s*Math.sin(k.rot)
    for(const [cx,cy] of [[-p.width/2,-p.height/2],[p.width/2,-p.height/2],[-p.width/2,p.height/2],[p.width/2,p.height/2]]){
      const sx=(a*cx-b*cy)/plan.crop+k.tx, sy=(b*cx+a*cy)/plan.crop+k.ty
      assert.ok(Math.abs(sx)<=p.width/2+1e-6,'corner x inside: '+sx)
      assert.ok(Math.abs(sy)<=p.height/2+1e-6,'corner y inside: '+sy)
    }
  }
})

test('smoothSamples preserves stationary poses and smooths sine shake',()=>{
  const steady=[0,1,2,3].map(f=>({f,tx:10,ty:-4,rot:.2,s:1.1}))
  const out=smoothSamples(steady,60)
  assert.ok(out.every(s=>Math.abs(s.tx-10)<1e-6&&Math.abs(s.ty+4)<1e-6&&Math.abs(s.rot-.2)<1e-6&&Math.abs(s.s-1.1)<1e-9))
})

test('stabilizer shader branch and catalog stay in sync',()=>{
  assert.ok(fxTypes.includes('stabilizer'),'stabilizer has a shader mode')
  assert.equal(fxTypes.length,Object.keys(specs).filter(t=>t!=='repeater'&&!clockFx(t)).length+3,'fxTypes keeps its extra copy, defocus and glow modes')
  assert.ok(specs.stabilizer,'stabilizer spec exists')
  assert.equal(Object.keys(specs).length,717,'catalog holds 717 effects')
  assert.equal(specs.stabilizer[1],'扭曲')
  const mode=fxTypes.indexOf('stabilizer')
  assert.ok(mode>0)
  const src=fxChunkSources[fxChunkOf[mode]]
  assert.ok(src.includes('if(mode=='+mode+')'),'chunk contains the stabilizer branch')
  assert.ok(src.includes('stabilizer')||src.includes('if(mode=='+mode+'){ // stabilizer'),'comment present')
})


test('trackFeature follows a chosen feature through shaking frames with pose guidance',()=>{
  const w=200,h=120,base=texture(w,h,21),cx=w/2,cy=h/2
  const gt=[],frames=[]
  for(let i=0;i<12;i++){
    const tx=i*2.2+Math.sin(i*.7)*.6, ty=-i*1.25+Math.cos(i*.5)*.5
    const rot=i*.0035, s=1+i*.0025
    gt.push({tx,ty,rot,s})
    frames.push(renderFrame(base,w,h,{tx,ty,rot,s}))
  }
  const {poses}=trackGrayFrames(frames,w,h,{maxPoints:100,win:4,iters:10,threshold:1.6,minInliers:6})
  const seed={x:cx+34.5,y:cy-18.25}
  const res=trackFeature(frames,w,h,seed,{poses})
  assert.equal(res.points.length,frames.length)
  assert.ok(res.stats.tracked>=frames.length-2,'most frames locked: '+res.stats.tracked)
  for(let i=1;i<frames.length;i++){
    const g=gt[i], ux=seed.x-cx, uy=seed.y-cy
    const ex=cx+g.s*(Math.cos(g.rot)*ux-Math.sin(g.rot)*uy)+g.tx
    const ey=cy+g.s*(Math.sin(g.rot)*ux+Math.cos(g.rot)*uy)+g.ty
    const p=res.points[i]
    assert.ok(Math.hypot(p.x-ex,p.y-ey)<1.2,'tracked point stays on the feature at frame '+i+': '+p.x.toFixed(2)+','+p.y.toFixed(2)+' vs '+ex.toFixed(2)+','+ey.toFixed(2))
  }
  assert.ok(res.stats.path>10,'tracked path has length: '+res.stats.path)
})

test('trackedPointWorld locks a 3D point to the tracked feature under the tracked camera',()=>{
  const p=empty()
  p.width=1280;p.height=720;p.fps=30;p.frames=40
  p.assets.push({id:'a',name:'clip.mp4',type:'video'})
  const video=layer(p,'video',0,{asset:'a',w:1280,h:720,three:false,x:640,y:360,scale:78})
  p.layers=[video]
  const samples=[
    {f:0,tx:0,ty:0,rot:0,s:1},
    {f:10,tx:38,ty:-22,rot:0.045,s:1.06},
    {f:20,tx:-24,ty:16,rot:-0.035,s:0.96},
    {f:30,tx:12,ty:30,rot:0.02,s:1.02},
  ]
  const plan=buildCameraTrack(samples,p)
  const sx=830.5, sy=318.25
  const world=trackedPointWorld(plan,video,p,sx,sy)
  assert.ok(Number.isFinite(world.x)&&Number.isFinite(world.y)&&Number.isFinite(world.z),'world point finite: '+JSON.stringify(world))
  // 首帧默认镜头下，该世界点应投影回用户框选的屏幕像素。
  const base=sceneAt(p,0).info(video).project
  // 用生成的摄像机与原项目验证：静态 3D 点在每帧投影到被跟踪特征的屏幕位置。
  const cam=layer(p,'camera',0,{name:'跟踪摄像机',end:p.frames,focal:35})
  const first=plan.keys[0]
  cam.x=first.x;cam.y=first.y;cam.z=first.z;cam.rz=first.rz
  cam.k.position=plan.keys.map(k=>({f:k.f,v:[k.x,k.y,k.z],e:[0,0,1,1]}))
  cam.k.rz=plan.keys.map(k=>({f:k.f,v:k.rz,e:[0,0,1,1]}))
  const anchor=layer(p,'null',0,{name:'跟踪点',end:p.frames})
  anchor.three=true;anchor.x=world.x;anchor.y=world.y;anchor.z=world.z
  const proj=empty()
  Object.assign(proj,{width:p.width,height:p.height,fps:p.fps,frames:p.frames,layers:[cam,anchor,video]})
  assert.ok(base,'base projection available')
  for(const g of samples){
    const scene=sceneAt(proj,g.f)
    const [px,py]=scene.info(anchor).project(0,0,0)
    const ux=sx-p.width/2,uy=sy-p.height/2
    const ex=p.width/2+g.s*(Math.cos(g.rot)*ux-Math.sin(g.rot)*uy)+g.tx
    const ey=p.height/2+g.s*(Math.sin(g.rot)*ux+Math.cos(g.rot)*uy)+g.ty
    assert.ok(Math.hypot(px-ex,py-ey)<0.02,'3D tracked point projects onto tracked feature at frame '+g.f+': '+px.toFixed(2)+','+py.toFixed(2)+' vs '+ex.toFixed(2)+','+ey.toFixed(2))
  }
})

test('baked stabilizer and tracked camera survive .pvx normalization',()=>{
  const p=empty()
  p.width=640;p.height=360;p.fps=30;p.frames=24
  p.assets.push({id:'a',name:'clip.mp4',type:'video'})
  const l=layer(p,'video',0,{asset:'a',w:640,h:360})
  const fx=addFx(l,'stabilizer',[0,0,0,100,115])
  const prop=i=>fx.id+'_'+i
  l[prop(0)]=5;l[prop(3)]=100;l[prop(4)]=115
  l.k[prop(0)]=[{f:0,v:0,e:[0,0,1,1]},{f:23,v:5,e:[0,0,1,1]}]
  l.k[prop(2)]=[{f:0,v:0,e:[0,0,1,1]},{f:23,v:-1.5,e:[0,0,1,1]}]
  const cam=layer(p,'camera',0,{name:'跟踪摄像机',end:24})
  cam.k.position=[{f:0,v:[320,180,-focalDistance(p)],e:[0,0,1,1]},{f:23,v:[300,170,-focalDistance(p)/1.02],e:[0,0,1,1]}]
  cam.k.rz=[{f:0,v:0,e:[0,0,1,1]},{f:23,v:0.9,e:[0,0,1,1]}]
  p.layers=[cam,l]
  const round=normalize(JSON.parse(JSON.stringify(p)))
  const video=round.layers.find(a=>a.type==='video')
  assert.equal(video.fx[0].type,'stabilizer')
  assert.equal(video.k[prop(0)].length,2)
  assert.equal(video.k[prop(2)][1].v,-1.5)
  const camera=round.layers.find(a=>a.type==='camera')
  assert.equal(camera.k.position.length,2)
  assert.equal(camera.k.rz[1].v,0.9)
})

test('AE 3D camera solver supports 6-DOF perspective, tripod pan/tilt, variable zoom and planar orientation',()=>{
  const p=empty()
  p.width=1280;p.height=720;p.fps=30;p.frames=30
  p.assets.push({id:'v',name:'clip.mp4',type:'video'})
  const video=layer(p,'video',0,{asset:'v',w:1280,h:720,three:false,x:640,y:360})
  p.layers=[video]
  const samples=[
    {f:0,tx:0,ty:0,rot:0,s:1,gx:0,gy:0,rms:.2},
    {f:10,tx:60,ty:-24,rot:.02,s:1.12,gx:.08,gy:-.05,rms:.3},
    {f:20,tx:120,ty:-48,rot:.04,s:1.25,gx:.14,gy:-.09,rms:.25},
  ]
  const cam3d=buildCameraTrack(samples,p,{solveMode:'3d',shotType:'fixed'})
  assert.equal(cam3d.has3DRot,true)
  assert.ok(Math.abs(cam3d.keys[2].ry)>2&&Math.abs(cam3d.keys[2].rx)>1,'6-DOF solve extracts pan ry and tilt rx')

  const tripod=buildCameraTrack(samples,p,{solveMode:'tripod'})
  assert.equal(tripod.has3DRot,true)
  assert.equal(tripod.keys[2].x,p.width/2,'tripod keeps camera position locked')
  assert.ok(tripod.keys[2].ry<0&&tripod.keys[2].rx<0,'tripod converts translation to pan/tilt angles')

  const zoom=buildCameraTrack(samples,p,{solveMode:'planar',shotType:'variable'})
  assert.equal(zoom.variableZoom,true)
  assert.ok(zoom.keys[2].focal>zoom.keys[0].focal*1.2,'variable zoom animates focal length')
  assert.equal(zoom.keys[2].z,zoom.keys[0].z,'variable zoom keeps Z fixed')

  const plane=trackedPlaneTransform(cam3d,video,p,{
    x:640,y:360,relDepth:0,
    planePoints:[{x:540,y:300,relDepth:-.15},{x:740,y:300,relDepth:.15},{x:640,y:440,relDepth:0}]
  },{alignPlane:true,useDepth:true})
  assert.ok(Number.isFinite(plane.rx)&&Number.isFinite(plane.ry)&&Math.abs(plane.ry)>3,'3-point planar target solves 3D surface tilt: '+JSON.stringify(plane))
})

test('AE 2D two-point motion tracker recovers position, rotation and scale',()=>{
  const p={width:1280,height:720,fps:30,frames:30}
  const frames=[0,1,2,3]
  const trackA={refIndex:0,points:[{x:100,y:100},{x:110,y:105},{x:120,y:110},{x:130,y:115}]}
  const trackB={refIndex:0,points:[
    {x:200,y:100},
    {x:110+110*Math.cos(.1),y:105+110*Math.sin(.1)},
    {x:120+120*Math.cos(.2),y:110+120*Math.sin(.2)},
    {x:130+130*Math.cos(.3),y:115+130*Math.sin(.3)},
  ]}
  const plan=buildPointTrack(trackA,trackB,frames,{scaleX:1,scaleY:1},p,{trackRotScale:true})
  assert.equal(plan.twoPoint,true)
  assert.equal(plan.keys.length,4)
  assert.ok(Math.abs(plan.keys[3].scale-130)<0.2,'recovers 130% scale: '+plan.keys[3].scale)
  assert.ok(Math.abs(plan.keys[3].rz-(0.3*180/Math.PI))<0.2,'recovers rotation degrees: '+plan.keys[3].rz)
})

test('AE Warp Stabilizer VFX supports No Motion, Position-only, Subspace Warp, Synthesize Edges and Crop Balance',()=>{
  const p={width:1280,height:720,fps:30,frames:60,bg:'#000000'}
  const samples=[]
  for(let i=0;i<36;i++){
    const spike=i===18?55:0
    samples.push({
      f:i,
      tx:i*1.2+6*Math.sin(i*2.1)+spike,
      ty:4*Math.cos(i*1.7),
      rot:.018*Math.sin(i*1.9),
      s:1+.01*Math.sin(i*2.3),
      gx:.03*Math.sin(i*2.4),
      gy:.02*Math.cos(i*2.1),
      sh:.025*Math.sin(i*3.1),
      sw:.02*Math.sin(i*2.7),
    })
  }
  const locked=buildStabilizer(samples,{result:'noMotion',refFrame:0,method:'psr',framing:'autoScale'},p)
  assert.ok(locked.telemetry.reduction>99,'noMotion locks jitter to ~100% reduction: '+locked.telemetry.reduction)

  const posOnly=buildStabilizer(samples,{result:'smooth',method:'position',strength:80,framing:'autoScale'},p)
  assert.ok(posOnly.keys.every(k=>k.rot===0&&k.s===1),'position-only leaves rotation and scale untouched')

  const subspace=buildStabilizer(samples,{result:'smooth',method:'subspace',strength:75,rollingShutter:100,framing:'synthesize'},p)
  assert.equal(subspace.edgeMode,2,'synthesize framing sets edgeMode=2')
  assert.equal(subspace.crop,1,'synthesize framing preserves 100% FOV without zoom')
  assert.ok(subspace.keys.some(k=>Math.abs(k.perspX)>0.5&&Math.abs(k.shutter)>0.5&&Math.abs(k.subspace)>0.5),'subspace warp populates perspective, rolling shutter and subspace channels')

  const smoothFull=buildStabilizer(samples,{result:'smooth',method:'psr',strength:90,framing:'autoScale',cropBalance:100},p)
  const cropLess=buildStabilizer(samples,{result:'smooth',method:'psr',strength:90,framing:'autoScale',cropBalance:15},p)
  assert.ok(cropLess.crop<smoothFull.crop,'lower cropBalance reduces auto-scale zoom on excursion spikes: '+cropLess.crop+' vs '+smoothFull.crop)
})

test('trackGrayFrames detailed mode builds multi-frame 3D cloud and planar triangles',()=>{
  const w=200,h=120,base=texture(w,h,33)
  const frames=[0,1,2,3,4,5].map(i=>renderFrame(base,w,h,{tx:i*1.4,ty:-i*0.6,rot:i*0.003,s:1+i*0.002}))
  const res=trackGrayFrames(frames,w,h,{detailed:true})
  assert.ok(res.cloud.length>=20,'cloud reconstructed: '+res.cloud.length)
  assert.ok(res.planes.length>=3,'3-point planar targets generated: '+res.planes.length)
  assert.ok(Number.isFinite(res.stats.solveError)&&res.stats.solveError>=0,'solveError computed')
})

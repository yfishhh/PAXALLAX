import {test} from 'node:test'
import assert from 'node:assert/strict'
import {trackPlanar} from '../src/planar-solve.mjs'
import {I3,warp,mm,inv3} from '../src/vision.mjs'
import {applyH,between,quadMap,rectangle,unitQuad,convex,solvePins,surfaceFor,correctedSegment,validatePlanePin,motionAt,matrixOfFrame,scaleSpace,stabilizeMap} from '../src/plane-geometry.mjs'
import {empty,layer,sceneAt,normalize,shiftLayer} from '../src/project.mjs'
import {holdCuts} from '../src/ahead-plan.mjs'

const W=352,H=224,region=rectangle(.246,.223,.709,.764),surface=rectangle(.255,.23,.69,.749)
function movie(maps,obscure=()=>false){
  let s=273
  const random=()=>((s=Math.imul(s,1664525)+1013904223>>>0)>>>0)/4294967296
  const paper=Uint8Array.from({length:W*H},()=>18+Math.floor(210*random()))
  const backdrop=Uint8Array.from({length:W*H},()=>Math.round(80*random()+45))
  return maps.map((map,i)=>{
    const pixels=new Uint8ClampedArray(W*H),inv=inv3(map)
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const [u,v]=warp(inv,x,y),idx=y*W+x
      if(obscure(i,x,y)){pixels[idx]=29;continue}
      if(u<73||u>260||v<38||v>181){pixels[idx]=backdrop[idx];continue}
      pixels[idx]=paper[Math.floor(v/4)*W+Math.floor(u/4)]*.68+paper[Math.floor(v)*W+Math.floor(u)]*.15+22*Math.sin((u-v)*.12)+i*1.1
    }
    return pixels
  })
}
const error=(h,k)=>Math.max(...surface.map(([x,y])=>{
  const a=warp(h,x,y),b=warp(k,x*W,y*H)
  return Math.hypot(a[0]*W-b[0],a[1]*H-b[1])
}))
const shift=(x,y)=>[1,0,x,0,1,y,0,0,1]
const near=(a,b,t=.00001)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b)

test('local plane tracks perspective in both directions, with a crossing occluder and a static background',()=>{
  const reference=9
  const maps=Array.from({length:23},(_,i)=>{
    const t=i-reference,c=Math.cos(.016*t),s=Math.sin(.016*t)
    return mm(mm(shift(170+3.3*t,111+1.7*t),[c+t*.004,-s,0,s,c-t*.002,0,t*.000049,-t*.000041,1]),shift(-170,-111))
  })
  const frames=movie(maps,(i,x,y)=>i>=12&&i<=17&&x>112+11*(i-12)&&x<151+11*(i-12)&&y<160)
  const rows=trackPlanar(frames,W,H,{area:region,surface,holes:[rectangle(.32,.45,.43,.65)],reference,model:'perspective',detailed:true})
  const errors=rows.map((r,i)=>error(r.h,maps[i]))
  console.log('perspective max, mean error (px)',Math.max(...errors),errors.reduce((a,b)=>a+b,0)/errors.length)
  assert.deepEqual(rows[reference].h,I3())
  assert.ok(Math.max(...errors)<1.2)
  assert.ok(rows.every(r=>r.score>.37&&r.inliers>10&&!r.lost))
})
test('a full cover marks missing frames, interpolates, relocks, and rejects a new shot',()=>{
  const maps=Array.from({length:19},(_,i)=>shift(3*i,1*i))
  const frames=movie(maps,(i,x,y)=>i===6||i===7)
  frames.push(new Uint8ClampedArray(W*H).fill(93))
  const rows=trackPlanar(frames,W,H,{area:region,surface,reference:0,model:'auto'})
  assert.deepEqual(rows.flatMap((row,i)=>row.lost?[i]:[]),[6,7,19])
  const e=maps.map((m,i)=>error(rows[i].h,m))
  console.log('relock max error',Math.max(...e))
  assert.ok(Math.max(...e)<.9)
  assert.deepEqual(rows.at(-1).h,rows.at(-2).h)
})
test('large initial jump and independently restricted motion models',()=>{
  for(const model of ['position','similarity','affine','perspective']){
    const maps=[I3(),shift(-33,16),shift(-42,12),shift(-46,8)]
    const rows=trackPlanar(movie(maps),W,H,{area:region,surface,model,reference:0})
    assert.ok(rows.every((r,i)=>!r.lost&&error(r.h,maps[i])<1.05),model+' '+rows.map((r,i)=>error(r.h,maps[i])).join(','))
    if(model==='position')near(rows[2].h[0],1)
  }
})
test('insufficient texture and invalid regions stop before producing unreliable tracks',()=>{
  const blank=Array.from({length:3},()=>new Uint8ClampedArray(W*H).fill(100))
  assert.throws(()=>trackPlanar(blank,W,H,{area:region,surface}),/纹理/)
  assert.throws(()=>trackPlanar(blank,W,H,{area:rectangle(0,0,.001,.001),surface}),/过小/)
})
const take=()=>({area:region,surface,holes:[],smooth:0,model:'auto',ref:4,start:2,end:8,pins:[],
  rows:Array.from({length:7},(_,i)=>({h:shift((i-2)*.01,0),score:.8,inliers:46,rms:.2}))})
test('normalized quads, corrections and inverse stabilization remain exact between frames',()=>{
  const t=take()
  const quad=[[.3,.21],[.68,.22],[.65,.69],[.33,.76]]
  const a=between(surface,quad)
  assert.ok(convex(quad)&&a)
  assert.equal(quadMap([quad[0],quad[2],quad[1],quad[3]]),null)
  t.pins.push({f:6,quad})
  t.smooth=46
  const matrices=solvePins(t)
  assert.deepEqual(matrices[2],I3())
  applyH(matrices[4],surface).forEach(([x,y],i)=>{near(x,quad[i][0]);near(y,quad[i][1])})
  const inverse=stabilizeMap(a)
  applyH(inverse,quad).forEach(([x,y],i)=>{near(x,surface[i][0]);near(y,surface[i][1])})
  const pin={mode:'follow',base:I3(),source:'v',offset:2,fps:30,take:take(),enabled:true,amount:100,zoom:100}
  near(motionAt(pin,0,4.5,30)[2],.005)
  near(motionAt(pin,5,14,60)[2],.005)
})
test('the actual composition projects all 4 corners and the center through trims and reloads',()=>{
  const p={...empty(),width:1920,height:1080,fps:30},l=layer(p,'shape',0,{w:512,h:370,x:660,y:415,three:false})
  p.layers=[l]
  const quad=[[.19,.3],[.54,.15],[.65,.6],[.28,.82]]
  const before=matrixOfFrame(sceneAt(p,4).info(l),l.w,l.h,p)
  const base=mm(quadMap(quad),inv3(before))
  l.planePin={mode:'fit',base,source:'v',offset:2,fps:30,take:take(),enabled:true,amount:100,zoom:100}
  validatePlanePin(l)
  assert.equal(holdCuts(p),null)
  for(const start of [0,30]){
    if(start)shiftLayer(l,start)
    const copy=normalize(structuredClone(p))
    const sc=sceneAt(copy,start+6),info=sc.info(sc.map.get(l.id))
    for(const [x,y] of [...unitQuad,[.5,.5],[.27,.37]]){
      const [u,v]=info.project((x-.5)*l.w,(y-.5)*l.h)
      const [a,b]=warp(quadMap(quad),x,y)
      near(u/p.width,a+.02);near(v/p.height,b)
    }
  }
  l.planePin.take.rows[0].h=[1,0,0,0,1,0,0,0,0]
  assert.throws(()=>validatePlanePin(l),/平面跟踪/)
})

test('four clicks from any start, either direction, yield the same upright surface',()=>{
  const q=[[.23,.18],[.72,.2],[.78,.82],[.16,.86]]
  for(let i=0;i<4;i++){
    const path=q.map((_,j)=>q[(i+j)%4])
    assert.deepEqual(surfaceFor(path),q)
    assert.deepEqual(surfaceFor(path.reverse()),q)
  }
})
test('partial re-solves apply corner corrections once, including when crossing the original reference',()=>{
  const t=take(),frame=6
  const quad=[[.3,.21],[.68,.22],[.65,.69],[.33,.76]]
  t.pins=[{f:frame,quad}]
  const pose=solvePins(t)[frame-t.start]
  const step=[1.01,-.08,.01,.07,1.01,-.04,.002,.001,1]
  const track=(from,to,h)=>Array.from({length:to-from+1},(_,i)=>({...t.rows[0],h:h(i+from)}))
  const updated=track(frame,t.end,f=>f===6?I3():f===7?step:mm(step,step))
  const next=correctedSegment(t,updated,frame,t.end,pose,frame)
  const solved=solvePins(next)
  assert.deepEqual(solved.slice(0,5),solvePins(t).slice(0,5))
  for(let i=0;i<updated.length;i++){
    const target=applyH(updated[i].h,quad)
    applyH(solved[frame+i-t.start],surface).forEach(([x,y],k)=>{near(x,target[k][0]);near(y,target[k][1])})
  }
  const backward=track(t.start,frame,f=>shift((f-frame)*.01,0))
  const prev=correctedSegment(t,backward,t.start,frame,pose,frame)
  const solved2=solvePins(prev)
  assert.deepEqual(solved2[t.ref-t.start],I3())
  assert.deepEqual(solved2[frame+1-t.start],solvePins(t)[frame+1-t.start])
  near(solved2[0][2],-.02)
  assert.deepEqual(prev.pins,t.pins)
})

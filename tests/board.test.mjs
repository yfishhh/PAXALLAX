
import test from 'node:test'
import assert from 'node:assert/strict'
import {createBoard,pack,unpack,matteAt,stamp,validateBoard} from '../src/board/data.mjs'
import {morph,soften,finishMatte,paintMask,colorRegion,cleanIslands,bounds,iou} from '../src/board/mask.mjs'
import {guidance,attachEdge} from '../src/board/edge.mjs'
import {MatteTracker} from '../src/board/tracker.mjs'
import {empty,layer,normalize} from '../src/project.mjs'
const w=320,h=180
function target(f,hidden=false,obstacle=false){
  const rgba=new Uint8ClampedArray(w*h*4),truth=new Uint8Array(w*h)
  const cx=67+f*6,cy=95+27*Math.sin(f*.18),s=1+.12*Math.sin(f*.15)
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const u=((x-cx)*Math.cos(.051*f)+(y-cy)*Math.sin(.051*f))/s
    const v=((y-cy)*Math.cos(.051*f)-(x-cx)*Math.sin(.051*f))/s
    const bg=Math.round(12*Math.sin((x+f)*.12)*Math.sin(y*.09))
    const hit=!hidden&&(Math.hypot(u,v)<25||Math.abs(u-25)<14&&Math.abs(v)<7+4*Math.cos(f*.3))
    const covered=obstacle&&x>140&&x<158
    let R=hit?Math.round(222+u*.52):42+bg,G=hit?Math.round(94+v*.5):62+bg,B=hit?38:112+bg
    if(covered){R=32;G=26;B=42}
    rgba.set([R,G,B,255],i*4)
    truth[i]=hit&&!covered?255:0
  }
  return {rgba,truth}
}
test('board lossless mask runs, sparse time keys, reverse, source-time lookup and project round trip',()=>{
  for(const n of [1,2,133,4500,65537]){
    for(let k=1;k<36;k+=7){
      const a=Uint8Array.from({length:n},(_,i)=>i%k===0?255:0)
      assert.deepEqual(unpack(pack(a),n,1),a)
    }
  }
  const p={...empty(),assets:[{type:'video',width:w,height:h,duration:2,id:'clip',name:'A'}]}
  const b=createBoard(w,h),l=layer(p,'video',0,{asset:'clip',end:60,board:b})
  p.layers=[l]
  b.cut.frames={0:{map:pack(target(0).truth),manual:true},100000:{map:pack(target(15).truth)}}
  validateBoard(l)
  const m=normalize(JSON.parse(JSON.stringify(p))).layers[0]
  m.reversed=true
  assert.equal(stamp(p,m,29),100000)
  assert.equal(matteAt(b.cut,stamp(p,m,49)).manual,true)
  assert.equal(matteAt({...b.cut,outside:'clear'},140000).empty,true)
  assert.equal(matteAt({...b.cut,outside:'off'},140000),null)
  assert.throws(()=>unpack('z',w,h))
})
test('manual correction, lasso, pigment region, shrink, feather and island removal',()=>{
  const {rgba,truth}=target(0)
  assert.ok(iou(colorRegion(rgba,w,h,67,95,22),truth)>.98)
  const points=guidance(truth,w,h)
  assert.ok(points.length>4)
  for(const [x,y,a] of points)assert.equal(truth[Math.floor(y)*w+Math.floor(x)],a?255:0)
  const lasso=paintMask(truth,w,h,[[0,0],[20,0],[20,20],[0,20]],1,255,'lasso')
  assert.equal(lasso[10*w+10],255)
  const corrected=paintMask(lasso,w,h,[[10,10],[40,10]],3,0)
  assert.equal(corrected[10*w+10],0)
  assert.notDeepEqual(corrected,lasso)
  assert.ok(bounds(morph(truth,w,h,4),w,h).n>bounds(truth,w,h).n)
  assert.ok(bounds(morph(truth,w,h,-3),w,h).n<bounds(truth,w,h).n)
  const noisy=truth.slice();noisy[23*w+1]=255
  assert.deepEqual(cleanIslands(noisy,w,h,2),truth)
  const c=createBoard(w,h).cut
  const a=finishMatte({...c,feather:3},{map:pack(truth)})
  assert.ok(a.some(x=>x>0&&x<255))
  assert.ok(iou(attachEdge(rgba,morph(truth,w,h,2),w,h,5),truth)>.98)
})
test('follow rotation, changing scale and articulated movement in both directions',()=>{
  for(const dir of [1,-1]){
    const r=new MatteTracker(w,h,1),f=dir>0?0:29,start=target(f),result=[]
    r.seed(start.rgba,start.truth)
    for(let i=1;i<30;i++){
      const v=target(f+dir*i)
      const step=r.step(v.rgba)
      assert.ok(!step.stop,step.stop)
      result.push(iou(v.truth,step.mask))
    }
    console.log({dir,mean:result.reduce((a,b)=>a+b,0)/result.length,min:Math.min(...result)})
    assert.ok(Math.min(...result)>.89)
  }
})
test('detect occlusion, resume same subject and stop on shot change',()=>{
  const r=new MatteTracker(w,h,1)
  const a=target(0);r.seed(a.rgba,a.truth)
  for(let f=1;f<=17;f++){
    const hide=f>=6&&f<=8,b=target(f,hide)
    const step=r.step(b.rgba)
    assert.ok(!step.stop,step.stop)
    if(hide)assert.ok(step.occluded,'missed occlusion at '+f)
    else assert.ok(iou(step.mask,b.truth)>.85,'bad reappearance '+f+' '+iou(step.mask,b.truth))
  }
  assert.match(r.step(new Uint8ClampedArray(w*h*4).fill(255)).stop,/切镜/)
})


test('recover both sides of a subject crossing behind a stationary foreground post',()=>{
  const r=new MatteTracker(w,h,1),a=target(0,false,true)
  r.seed(a.rgba,a.truth)
  const matches=[]
  for(let f=1;f<=25;f++){
    const v=target(f,false,true),q=r.step(v.rgba)
    assert.ok(!q.stop,q.stop)
    matches.push(iou(v.truth,q.mask))
  }
  console.log('Partial occlusion IoU',Math.min(...matches),matches.reduce((a,b)=>a+b)/matches.length)
  assert.ok(Math.min(...matches)>.91)
})
test('flow without distinctive colours handles subject with interior patterns on a similar background',()=>{
  const r=new MatteTracker(w,h,1)
  const image=f=>{
    const frame=target(f)
    for(let y=0,j=0;y<h;y++)for(let x=0;x<w;x++,j++){
      const on=frame.truth[j],tone=on?128+52*Math.sin((x-f*6)*.39)+53*Math.cos((y-27*Math.sin(f*.18))*.36):126+57*Math.cos(x*.125)+56*Math.sin(y*.12)
      for(let c=0;c<3;c++)frame.rgba[4*j+c]=tone
    }
    return frame
  }
  const a=image(0)
  r.seed(a.rgba,a.truth)
  assert.equal(r.color,null)
  const matches=[]
  for(let f=1;f<=17;f++){
    const v=image(f),q=r.step(v.rgba)
    assert.ok(!q.stop,q.stop)
    matches.push(iou(v.truth,q.mask))
  }
  console.log('Similar palette IoU',Math.min(...matches),matches.reduce((a,b)=>a+b)/matches.length)
  assert.ok(matches.reduce((a,b)=>a+b)/matches.length>.83)
})


test('Paint exposure holds a full frame on high FPS output and in nested time samples',()=>{
  const p={...empty(),fps:24,assets:[{id:'s',type:'video',duration:3}]}
  for(const type of ['shape','image','video'])for(const reversed of [true,false]){
    const l=layer(p,type,0,{asset:'s',end:48,reversed})
    const now=stamp(p,l,7)
    for(const off of [0,.25,.5,.75,.999])assert.equal(stamp(p,l,7+off),now)
    assert.notEqual(stamp(p,l,8),now)
    if(type==='video')assert.notEqual(stamp(p,l,7.5,true),now)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize,sceneAt,key,value} from '../src/project.mjs'
import {addPin,removePin,puppetPoses,pinName,warpPoint,validatePuppet} from '../src/puppet.mjs'
import {installFigure,removeFigure,alignFigure,figureBounds,moveBind,layoutPoints,solveLimb,figureState,liveFigure,
  joints,armature,dragControls,applyControls,poseKeyTimes,poseValues,keyedParts,copyPose,storePose,mapPose,actions,motionPlan,applyMotion} from '../src/figure.mjs'
import {fitSilhouette} from '../src/figure-fit.mjs'
let i=2000
const token=()=>'pp'+(++i),near=(n,t,eps=1e-5)=>assert.ok(Math.abs(n-t)<eps,n+' vs '+t)
const close=(a,b,eps)=>{near(a[0],b[0],eps);near(a[1],b[1],eps)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function create(layout='full',scale=1){
  const p={...empty(),width:1100,height:900,frames:150}
  const l=layer(p,'image',4,{name:'Solo',w:650*scale,h:900*scale,asset:'a'})
  p.layers=[l]
  p.assets=[{id:'a',name:'Source.png',type:'image',width:l.w,height:l.h}]
  const base=layoutPoints(layout,figureBounds(l))
  assert.equal(installFigure(l,layout,base,token),true)
  return {p,l,base,id:l.puppet.actor.ids}
}
test('full and upper body are neutral at bind, including intermediate skin anchors',()=>{
  for(const layout of ['full','bust']){
    const {l,base,id}=create(layout)
    const state=figureState(l)
    assert.equal(Object.keys(id).length,layout==='full'?16:10)
    const pins=puppetPoses(l,0)
    assert.ok(pins.length>Object.keys(id).length&&pins.length<=48)
    for(const pin of pins){near(pin.dx,0);near(pin.dy,0);near(pin.sin,0);near(pin.cos,1)}
    for(const r of joints(layout))close(base[r],state.points[r])
    for(const [x,y] of [[20,18],[65,100],[210,-200],[-150,5]])close(warpPoint(pins,x,y,90),[x,y])
    assert.equal(pinName(l,id.rHand+'_pos'),'右手腕 · 位置')
  }
})
test('two-bone IK preserves both lengths through unreachable, folded, straight and degenerate goals',()=>{
  for(const [b,c] of [[[24,32],[10,90]],[[0,8],[0,0]],[[0,0],[0,0]],[[0,0],[0,90]],[[0,64],[0,96]],[[0,64],[0,64]]]){
    const a=[0,0],first=dist(a,b),second=dist(b,c)
    close(solveLimb(a,c,a,b,c).mid,b)
    for(let j=0;j<180;j++){
      const goal=[Math.sin(j*.1)*j,Math.cos(j*.1)*j]
      for(const sign of [0,1]){
        const {mid,end}=solveLimb(a,goal,a,b,c,sign,j%2?1:-1)
        near(dist(a,mid),first);near(dist(mid,end),second)
        near(dist(a,end),Math.max(Math.abs(first-second),Math.min(j,first+second)))
      }
    }
  }
})
test('moving a bound diamond translates the rig as one unit, mirrored edits preserve the bind source',()=>{
  const {l,base}=create()
  const test=moveBind(l,base,'root',[1024,-10000])
  for(const r of joints('full')){
    assert.ok(Math.abs(test[r][0])<=l.w*.5&&Math.abs(test[r][1])<=l.h*.5)
    near(dist(base.root,base[r]),dist(test.root,test[r]))
  }
  const symmetrical=moveBind(l,base,'rHand',[-23,17],true)
  assert.ok(alignFigure(l,symmetrical,false))
  const state=figureState(l)
  near(state.base.rHand[0],base.rHand[0]-23)
  near(state.base.lHand[0],base.lHand[0]+23)
  assert.deepEqual(l.k,{})
  assert.ok(!alignFigure(l,{...symmetrical,head:[0,Infinity]}))
})
test('effector keys use an XY track, mirror movement, pin feet, hold bends and survive document round-trip',()=>{
  const {p,l,base,id}=create()
  const mods=dragControls(l,figureState(l),'rHand',[29,-110],true)
  assert.equal(applyControls(l,mods,2),false)
  applyControls(l,mods,14)
  assert.deepEqual(l.k[id.rHand+'_pos'].map(k=>k.f),[4,14])
  close(l.k[id.lHand+'_pos'][1].v,[-29,-110])
  applyControls(l,{[id.lElbow+'_bend']:1,[id.root+'_pos']:[0,31]},25)
  assert.equal(value(l,id.lElbow+'_bend',24),0)
  assert.equal(value(l,id.lElbow+'_bend',25),1)
  const doc=normalize(JSON.parse(JSON.stringify(p)))
  for(const f of [25,4,11,20,8,13,26,21]){
    const rendered=figureState(sceneAt(doc,f).map.get(l.id)),state=figureState(liveFigure(l,f))
    for(const r of joints('full'))close(rendered.points[r],state.points[r])
    close(state.points.lFoot,base.lFoot)
    for(const [a,b,c] of armature(l.puppet.actor)){
      near(dist(state.points[a],state.points[b]),dist(base[a],base[b]))
      near(dist(state.points[b],state.points[c]),dist(base[b],base[c]))
    }
  }
  l.puppet.actor.plant=false
  near(figureState(liveFigure(l,25)).points.rFoot[1],base.rFoot[1]+31)
  const prop=id.rHand+'_pos'
  assert.deepEqual(Object.keys(dragControls(l,figureState(l),'rElbow',[10,0])),[prop])
  applyControls(l,poseValues(l,12),12,'keyed')
  assert.equal(keyedParts(l,12).length,16)
  assert.deepEqual(poseKeyTimes(l),[4,12,14,25])
})
test('pose transfer adapts to bone size and partial layouts, including a mirrored round trip',()=>{
  const {l,id}=create(),b=create('full',2),upper=create('bust')
  applyControls(l,{[id.rHand+'_pos']:[30,10],[id.chest+'_turn']:16,[id.lElbow+'_bend']:1},4,'base')
  assert.deepEqual(l.k,{})
  const pose=copyPose(l,12)
  assert.ok(storePose(l,'One',pose))
  applyControls(b.l,mapPose(b.l,pose,true),5)
  close(value(b.l,b.id.lHand+'_pos',5),[-60,20],.015)
  near(value(b.l,b.id.chest+'_turn',5),-16)
  assert.equal(value(b.l,b.id.rElbow+'_bend',5),1)
  const rec=mapPose(l,copyPose(b.l,5),true)
  close(rec[id.rHand+'_pos'],[30,10],.01)
  assert.equal(rec[id.chest+'_turn'],16)
  assert.equal(Object.keys(mapPose(upper.l,pose)).length,18)
  assert.ok(!(id.lFoot+'_pos' in mapPose(l,copyPose(upper.l,12))))
  pose.data.head.turn=23
  assert.equal(l.puppet.actor.poses[0].pose.data.head.turn,0)
  assert.throws(()=>mapPose(l,{data:{}}))
})
test('each motion loops, reports existing keys and leaves other properties and outer keys untouched',()=>{
  for(const act of Object.keys(actions)){
    const {l,id}=create()
    const plan=motionPlan(l,30,37,act,80,'both')
    assert.deepEqual(plan.conflicts,[])
    assert.deepEqual(plan.rows.at(-1).values,plan.rows[0].values)
    const prop=plan.props[0]
    for(const f of [12,44,80])key(l,prop,f,l[prop])
    key(l,'opacity',45,48)
    const change=motionPlan(l,30,37,act,80,'both')
    assert.ok(change.conflicts.includes(prop))
    assert.ok(applyMotion(l,change))
    assert.deepEqual(l.k[prop].map(k=>k.f),[12,...change.rows.map(r=>r.f),80])
    assert.equal(value(l,'opacity',45),48)
    assert.deepEqual(value(l,prop,30),value(l,prop,67))
    assert.ok(change.rows.some(row=>row.values[prop].toString()!==l[prop].toString()))
    assert.equal(l[id.root+'_turn'],0)
    assert.throws(()=>motionPlan(l,120,30,act))
  }
  assert.throws(()=>motionPlan(create('bust').l,10,27,'step'))
})
test('free pins coexist with a rig and cannot orphan its controls, removal leaves unrelated tracks alone',()=>{
  const {l,id}=create()
  const pin=addPin(l,0,0,'move',token())
  removePin(l,id.rHand)
  validatePuppet(l)
  key(l,pin.id+'_pos',6,[1,2])
  applyControls(l,poseValues(l,10),10,'keyed')
  while(l.puppet.pins.length<48)addPin(l,0,0,'hold',token())
  assert.equal(puppetPoses(l,0).length,48)
  l.expr[id.root+'_turn']='1'
  assert.ok(removeFigure(l))
  validatePuppet(l)
  assert.equal(l.puppet.pins.length,32)
  assert.equal(Object.keys(l.k).length,1)
  assert.equal(l.expr[id.root+'_turn'],undefined)
  assert.deepEqual(value(l,pin.id+'_pos',6),[1,2])
  addPin(l,10,20,'hold',token())
  assert.equal(installFigure(l,'full',layoutPoints('full',figureBounds(l)),token),false)
  assert.equal(l.puppet.pins.length,33)
})
test('invalid rigs are rejected at load and edits cannot silently create a duplicate',()=>{
  for(const corrupt of [
    a=>{a.ids.neck=a.ids.head},a=>{a.spread=Infinity},a=>{a.poses.push({})},a=>{a.layout='???'}
  ]){
    const {p,l,base}=create()
    assert.equal(installFigure(l,'full',base,token),false)
    corrupt(l.puppet.actor)
    assert.throws(()=>normalize(p),/布控/)
  }
})
test('alpha layout ignores detached specks and opaque plates, keeping hips between the hands',()=>{
  const data=new Uint8ClampedArray(128*128*4)
  const box=(x,y,w,h)=>{for(let a=x;a<x+w;a++)for(let b=y;b<y+h;b++)data[(128*b+a)*4+3]=255}
  box(1,1,1,1);box(51,8,26,58);box(27,27,74,8);box(27,31,6,41);box(95,31,6,41)
  box(51,63,9,58);box(68,63,9,58)
  const area={x:-64,y:-64,w:128,h:128}
  const points=fitSilhouette(data,128,128,area,'full')
  assert.equal(points.rHand[0],34)
  assert.ok(points.rHip[0]<10&&points.rHip[0]>3)
  assert.ok(points.head[1]<-44)
  data.fill(255)
  assert.equal(fitSilhouette(data,128,128,area,'full'),null)
  data.fill(0)
  assert.equal(fitSilhouette(data,128,128,area,'bust'),null)
})

test('wave brings both palms above elbows, crosses each bend at full extension and preserves editable tangents',()=>{
  const {l,id}=create()
  const plan=motionPlan(l,4,48,'wave',55,'both')
  applyMotion(l,plan)
  let continuous=false
  for(const side of ['l','r']){
    const elbow=side+'Elbow',hand=side+'Hand'
    const x=figureState(liveFigure(l,28)).points
    assert.ok(x[hand][1]<x[elbow][1]-10)
    const bend=l.k[id[elbow]+'_bend']
    if(bend)assert.ok(bend.length<=4,'only store bend changes and clip boundaries')
    if(bend)for(let i=1;i<bend.length;i++){
      if(bend[i].v===bend[i-1].v)continue
      const t=bend[i].f
      const current=liveFigure(l,t)
      const pos=figureState(current).points[elbow]
      current[id[elbow]+'_bend']=bend[i-1].v
      close(pos,figureState(current).points[elbow],.2)
    }
    const keys=l.k[id[hand]+'_pos']
    for(let j=0;j<keys.length-1;j++){
      const k=keys[j],next=keys[j+1]
      assert.ok(k.h[0]&&k.h[1])
      if(k.h[0][1])continuous=true
      for(let f=k.f;f<next.f;f++){
        const v=value(l,id[hand]+'_pos',f)
        for(let axis=0;axis<2;axis++){
          const a=k.v[axis],b=next.v[axis]
          assert.ok(v[axis]>=Math.min(a,b)-.0001&&v[axis]<=Math.max(a,b)+.0001)
        }
      }
    }
  }
  assert.ok(continuous)
})

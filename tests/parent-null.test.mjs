import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,key,layer,sceneAt,canParent} from '../src/project.mjs'
import {chain,translate,rotate,scale,pos} from '../src/math.mjs'
import {nullParentPlan} from '../src/parent-null.mjs'

function close(a,b,tol=1e-7){
  assert.equal(a.length,b.length)
  a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,'component '+i+' changed from '+v+' to '+b[i]))
}
function insert(p,l,frame,amp){
  const orig=structuredClone(p)
  const {control,apply}=nullParentPlan(p,l,frame,amp)
  const target={...l},next={...p,layers:p.layers.map(a=>a===l?target:a)}
  apply(next,target)
  assert.deepEqual(p,orig,'input snapshot must be immutable')
  assert.equal(target.parent,control.id)
  assert.equal(control.parent,l.parent)
  assert.equal(control.three,l.three)
  assert.deepEqual([control.start,control.end,control.origin],[l.start,l.end,l.start])
  assert.equal(canParent(next,control,target.id),false)
  assert.deepEqual({...target,parent:l.parent,bind:l.bind},l)
  return {next,control,target}
}
test('parent null matches the trimmed interval, active pivot and 2D state; moving it drives the child',()=>{
  const p=empty(),l=layer(p,'shape',12,{origin:-15,end:81,x:120,y:95,z:110,ax:-41,ay:17,rz:31,scale:129})
  p.layers=[layer(p,'text'),l,layer(p,'text')]
  key(l,'position',12,[150,119,45]);key(l,'position',51,[280,190,42])
  const f=31,world=sceneAt(p,f).world(l.id)
  const {next,control,target}=insert(p,l,f)
  assert.deepEqual(next.layers.map(a=>a.id),[p.layers[0].id,control.id,target.id,p.layers[2].id])
  close([control.x,control.y,control.z],pos(world))
  assert.equal(control.z,0)
  close(world,sceneAt(next,f).world(l.id))
  control.x+=45;control.y-=10
  close(pos(sceneAt(next,f).world(l.id)),[world[12]+45,world[13]-10,0])
  control.rz=67;control.scale=221
  close(pos(sceneAt(next,f).world(l.id)),[world[12]+45,world[13]-10,0])
})
for(const three of [false,true])test('animated 3D ancestors, non-identity bind and descendants survive insertion in '+(three?'3D':'2D'),()=>{
  const p=empty(),parent=layer(p,'null',0,{three:true,name:'orbit',rz:18,rx:47,scaleX:115,scaleY:73})
  const l=layer(p,'shape',11,{three,origin:2,end:96,ax:-80,ay:7,rx:63,ry:-18,parent:parent.id,
    bind:chain(translate(-500,-210,197),rotate(21,10,-14),scale(.65,.74,1.2))})
  const sub=layer(p,'text',8,{x:-43,y:22,z:86,three:true,parent:l.id})
  p.layers=[parent,l,sub]
  key(parent,'position',0,[540,235,-21]);key(parent,'position',103,[952,767,183])
  key(parent,'ry',0,-30);key(parent,'ry',103,110)
  key(l,'position',14,[186,334,-320]);key(l,'position',94,[605,432,87])
  key(l,'rz',12,-55);key(l,'rz',86,92)
  const {next,control}=insert(p,l,61)
  close(pos(sceneAt(p,61).world(l.id)),pos(sceneAt(next,61).world(control.id)))
  for(let f=0;f<=103;f+=.5){
    const a=sceneAt(p,f),b=sceneAt(next,f)
    for(const id of [parent.id,l.id,sub.id])close(a.world(id),b.world(id))
  }
})
test('off-clip playhead and fully edge-on parent use the closest active local pivot with no inverse',()=>{
  const p=empty(),parent=layer(p,'null',0,{three:true,ry:90})
  const l=layer(p,'text',30,{parent:parent.id,end:45,hidden:true})
  p.layers=[parent,l]
  key(l,'position',30,[100,200,440]);key(l,'position',44,[400,570,-18]);key(l,'position',65,[0,0,0])
  for(const [f,expect] of [[0,[100,200,0]],[93,[400,570,0]]]){
    const {next,control}=insert(p,l,f)
    close([control.x,control.y,control.z],expect)
    close(sceneAt(p,35).world(l.id),sceneAt(next,35).world(l.id))
  }
})
test('index and numbered-layer expressions keep their references, including audio-driven physics and cadence',()=>{
  const p=empty(),a=layer(p,'shape',0,{x:75,y:36})
  const l=layer(p,'shape',20,{end:71,three:true,physics:'layer',drift:23,spin:88,
    reactive:'dolly',strength:6,expr:{x:'value + index * 24',y:'layer(1).y + 89'},
    fx:[{type:'stepTime',id:'pick',enabled:true,mode:'interval'}],pick_1:8})
  p.layers=[a,l]
  const amp=()=>.8
  const {next,control}=insert(p,l,54,amp)
  assert.equal(next.layers.at(-1),control)
  close(pos(sceneAt(p,54,amp).world(l.id)),[control.x,control.y,control.z])
  for(let f=19;f<73;f++)close(sceneAt(p,f,amp).world(l.id),sceneAt(next,f,amp).world(l.id))
})
test('two-node camera, detached binds and repeated controls retain the original eye and focus',()=>{
  const p=empty(),l=layer(p,'camera',14,{nodeMode:'two',focusLock:true,end:20,bind:chain(translate(28,-164,64),rotate(0,-4,8))})
  p.layers=[l,layer(p,'null',0,{name:'controller'})]
  const original=sceneAt(p,16)
  const {next,control}=insert(p,l,16)
  const second=insert(next,control,16)
  assert.notEqual(control.name,second.control.name)
  for(const project of [next,second.next]){
    const s=sceneAt(project,16)
    close(original.eye,s.eye);close(original.poi,s.poi);close([original.focus],[s.focus])
  }
})
test('locked, audio, adjustment and stale selections never receive a parent; one-frame layers match exactly',()=>{
  const p=empty(),l=layer(p,'image',10,{end:11,three:true,z:-149})
  const rejected=[layer(p,'audio'),layer(p,'adjust'),layer(p,'text',0,{locked:true})]
  p.layers=[...rejected,l]
  for(const item of [...rejected,{...l},undefined])assert.equal(nullParentPlan(p,item,3),null)
  const {control}=insert(p,l,42)
  assert.equal(control.z,-149)
  assert.equal(control.end-control.start,1)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,trimRange,sourceTime,normalize} from '../src/project.mjs'
import {reverseClip,boundaryTime,mapTime} from '../src/retime.mjs'
import {trimSelection,trimPlan,trimCommand} from '../src/layer-trim.mjs'
import {compLayer} from '../src/comps.mjs'

function scene(){
  const p={...empty(),fps:30,frames:170,markers:[48,85,96]}
  p.layers=['a','b','c','d'].map((id,i)=>layer(p,'shape',10+i*10,{id,end:60+i*15,locked:i===1}))
  return p
}
function copy(p,plan,d){
  const q={...p,layers:p.layers.map(l=>plan.clones.get(l.id)?.(l)??l)}
  plan.apply(q,d)
  return q
}
const spans=p=>p.layers.map(l=>[l.start,l.end])
const pick=(p,ids=['a','b','c'])=>trimSelection(p,ids,p.layers.find(l=>l.id===ids.at(-1)))
test('both trim handles preserve the stagger, layer selection, animation times and original sources',()=>{
  const p=scene(),[a,b,c,d]=p.layers
  key(a,'opacity',14,14);key(a,'opacity',58,85);key(c,'x',55,350)
  a.fx=[{type:'flowSlow',framePicks:{13:'earlier'}}]
  a.slowSpan={start:4,end:60}
  const set=pick(p)
  assert.equal(set.rows.length,2)
  assert.equal(set.mixed,true)
  const start=trimPlan(p,set,'start',63,false),end=trimPlan(p,set,'end',63,false)
  assert.deepEqual([start.lo,start.hi,end.lo,end.hi],[-10,49,-49,80])
  const right=copy(p,end,-15)
  assert.deepEqual(spans(right),[[10,45],[20,75],[30,75],[40,105]])
  assert.equal(right.layers[0].origin,a.origin)
  assert.equal(right.layers[0].k,a.k)
  assert.equal(right.layers[0].fx,a.fx)
  assert.equal(right.layers[0].slowSpan,a.slowSpan)
  assert.equal(right.layers[1],b);assert.equal(right.layers[3],d)
  assert.deepEqual(spans(copy(right,end,0)),spans(p))
  const left=copy(p,start,18)
  assert.deepEqual(spans(left),[[28,60],[20,75],[48,90],[40,105]])
  assert.deepEqual(left.layers[0].k.opacity.map(k=>k.f),[14,58])
  assert.deepEqual(spans(copy(left,start,-50)),[[0,60],[20,75],[20,90],[40,105]])
  assert.equal(copy(left,start,100).layers[0].start,59)
  assert.equal(copy(right,end,-900).layers[0].end,11)
  assert.equal(copy(right,end,999).layers[2].end,170)
  assert.deepEqual(spans(p),[[10,60],[20,75],[30,90],[40,105]])
})
test('only moving ends snap, with a single offset from either edge, fixed layers, markers, tempo or playhead',()=>{
  const p=scene(),set=pick(p)
  const plan=trimPlan(p,set,'end',126,false)
  assert.equal(plan.delta(-6,3,true),-5) // c.end -> marker 85
  assert.equal(plan.delta(-6,3,false),-6)
  assert.equal(plan.delta(15.9,4,true),15) // c.end -> d.end
  assert.equal(plan.delta(35.1,4,true),36) // c.end -> playhead 126
  assert.equal(plan.delta(29,3,true),29) // a.end must not stick to c.end
  assert.equal(plan.delta(0,1,true),0)
  p.beatOffset=8
  const beat=trimPlan(p,set,'end',126,true)
  assert.equal(beat.delta(7,4,true),8)
  assert.equal(beat.delta(7,10,true),7)
  assert.equal(beat.delta(-200,1,true),-49)
  assert.equal(beat.delta(200,1,false),80)
})
test('an unselected edge handles only its layer and locked selections are never edited',()=>{
  const p=scene(),set=trimSelection(p,['a','c'],p.layers[3])
  assert.deepEqual(set.rows.map(r=>r.l.id),['d'])
  assert.equal(trimPlan(p,pick(p,['b']),'start',70,false),null)
  assert.equal(trimCommand(pick(p,['b']),'end',70),null)
  assert.equal(trimCommand(pick(p,['a']),'start',10),null)
  assert.equal(trimCommand(set,'duration',NaN),null)
  assert.equal(trimCommand(set,'end',35),null)
  assert.equal(trimCommand(set,'start',105),null)
  assert.equal(trimCommand(set,'start',-1),null)
  assert.equal(trimCommand(set,'end',170),null)
})
test('duration preserves all in points and uses the shortest available source, playhead trims include its frame',()=>{
  const p=scene()
  p.assets=[{id:'v',type:'video',duration:2.5}]
  p.layers[2]=layer(p,'video',30,{id:'c',asset:'v',source:.5,end:75})
  const set=pick(p)
  assert.equal(set.cap,60)
  assert.deepEqual(spans(copy(p,trimCommand(set,'duration',500))),[[10,70],[20,75],[30,90],[40,105]])
  assert.deepEqual(spans(copy(p,trimCommand(set,'duration',0))),[[10,11],[20,75],[30,31],[40,105]])
  assert.deepEqual(spans(copy(p,trimCommand(set,'start',35))),[[35,60],[20,75],[35,75],[40,105]])
  assert.deepEqual(spans(copy(p,trimCommand(set,'end',35))),[[10,36],[20,75],[30,36],[40,105]])
  assert.deepEqual(spans(copy(p,trimCommand(set,'start',9))),[[9,60],[20,75],[30,75],[40,105]])
  assert.deepEqual(spans(copy(p,trimCommand(set,'end',29))),[[10,30],[20,75],[30,75],[40,105]])
  assert.equal(trimCommand(set,'end',74).clones.size,1)
})
test('video and audio, including slow and reversed samples, keep source frames and audio boundaries through trims',()=>{
  for(const type of ['video','audio'])for(const reverse of [false,true])for(const speed of [.5,1,2]){
    const p=scene()
    p.assets=[{id:'media',type,duration:3}]
    const l=p.layers[2]=layer(p,type,35,{id:'c',asset:'media',source:.5,start:40,end:65,speed})
    if(reverse)reverseClip(l)
    const [lo,hi]=trimRange(p,l)
    for(const edge of ['start','end']){
      const plan=trimPlan(p,pick(p),edge,0,false)
      const deltas=edge==='start'?[3,plan.lo,plan.hi]:[-3,plan.lo,plan.hi]
      for(const d of deltas){
        const dest=copy(p,plan,d).layers[2]
        assert.ok(dest.start>=lo&&dest.end<=hi&&dest.start<dest.end)
        assert.deepEqual(trimRange(p,dest),[lo,hi])
        for(let f=Math.max(l.start,dest.start);f<Math.min(l.end,dest.end);f+=.5){
          assert.equal(sourceTime(p,dest,f),sourceTime(p,l,f))
          assert.equal(boundaryTime(p,dest,f),boundaryTime(p,l,f))
        }
      }
    }
    mapTime(p,l,true)
    const mapped=copy(p,trimCommand(pick(p),'end',53)).layers[2]
    assert.equal(mapped.origin,l.origin)
    assert.equal(mapped.k,l.k)
    assert.equal(sourceTime(p,mapped,49),sourceTime(p,l,49))
  }
})
test('nested comps use source frame rate, and a remapped layer can be extended to the comp boundary',()=>{
  const p=scene()
  const child={...empty(),id:'inner',fps:24,frames:48}
  p.comps.inner=child
  const l=p.layers[2]=compLayer(p,'inner',30)
  l.id='c';l.start=40;l.end=70
  let set=pick(p)
  assert.deepEqual(trimRange(p,l),[30,90])
  assert.equal(trimPlan(p,set,'start',0,false).lo,-10)
  assert.equal(trimPlan(p,set,'end',0,false).hi,20)
  reverseClip(l)
  assert.deepEqual(trimRange(p,l),[20,80])
  set=pick(p)
  assert.equal(trimPlan(p,set,'end',0,false).hi,10)
  mapTime(p,l,true)
  assert.equal(trimPlan(p,pick(p),'end',0,false).hi,100)
  const after=copy(p,trimCommand(pick(p),'duration',12))
  const saved=normalize(JSON.parse(JSON.stringify(after)))
  assert.deepEqual(spans(saved),spans(after))
})

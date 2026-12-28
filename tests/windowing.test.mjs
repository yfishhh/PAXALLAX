import test from 'node:test'
import assert from 'node:assert/strict'
import {shownProps,buildTracks,trackWindow,insertSlot,visitTrackKeys} from '../src/track-window.mjs'
import {restoreAssets} from '../src/asset-queue.mjs'
import {empty,layer,key} from '../src/project.mjs'

function tracks(n=140){
  const p=empty(),s={p,expanded:{},revealed:{},trackH:32}
  for(let i=0;i<n;i++){
    const l=layer(p,i%5===0?'audio':'shape',0,{id:'row'+i,asset:i%5===0?'src'+i:''})
    p.layers.push(l)
    if(i%4===0){s.expanded[l.id]=true;key(l,'opacity',2,15);key(l,'opacity',12,35)}
    if(i%6===0){s.revealed[l.id]={rz:true,scaleX:true};l.scaleLink=false}
    if(i%9===0)l.locked=true
  }
  return s
}
test('Expanded key rows, split scale, empty tracks and varying waveform heights contribute exactly once',()=>{
  const s=tracks()
  s.expanded.row1=true
  assert.deepEqual(shownProps(s.p.layers[0],true,{scale:true,scaleY:true,rz:true}),['opacity','scaleX','scaleY','rz'])
  for(const compact of [false,true]){
    const g=buildTracks(s,compact,id=>id==='src0')
    assert.equal(g.top[1],4*32+(compact?33:39))
    assert.equal(g.top[2]-g.top[1],32+(compact?28:32))
    for(let y=0;y<g.total;y+=29){
      const [a,b]=trackWindow(g,y,163)
      assert.ok(a>=0&&b<=140&&b-a<22)
      assert.ok(g.top[a]<=y&&g.top[b]>=Math.min(y+163,g.total))
    }
    const all=[]
    visitTrackKeys(g,k=>all.push(k))
    assert.equal(all.length,62)
    const chosen=[]
    visitTrackKeys(g,k=>chosen.push(k),8,20,g.top[30],g.top[100])
    assert.deepEqual(chosen,all.filter(k=>k.f===12&&g.indices.get(k.id)>=30&&g.indices.get(k.id)<100))
  }
})
test('Dragging a row in either direction uses absolute insertion slots, regardless of scroll slice',()=>{
  const s=tracks(63),g=buildTracks(s,true,()=>true)
  for(let i=0;i<63;i++)for(let y=-10;y<g.total+30;y+=13){
    const id='row'+i
    const remaining=s.p.layers.filter(l=>l.id!==id)
    const goal=remaining.findIndex(l=>{
      const j=g.indices.get(l.id)
      return (g.top[j]+g.top[j+1])/2>=y
    })
    const hit=insertSlot(g,id,y)
    const idx=goal===-1?remaining.length:goal
    assert.deepEqual(hit,{slot:idx,boundary:idx===remaining.length?g.total:g.top[g.indices.get(remaining[idx].id)]})
  }
})
test('Small timelines stay mounted and collapsed key lists are not selected',()=>{
  const s=tracks(15);s.expanded={};s.revealed={}
  const g=buildTracks(s,false,()=>false)
  assert.equal(g.virtual,false)
  assert.deepEqual(trackWindow(g,250,44),[0,15]);assert.equal(g.keys.length,0)
})
test('Restoring mixed assets bounds hardware use, visits all rows and reports broken links in document order',async()=>{
  const assets=Array.from({length:50},(_,i)=>({id:i,type:['model','audio','video','image','image','image'][i%6],name:'source'+i}))
  const seen=[],loads={all:0,model:0,movie:0},highest={all:0,model:0,movie:0}
  const failed=await restoreAssets(assets,async a=>{
    seen.push(a.id)
    const group=a.type==='image'?['all']:['all',a.type==='model'?'model':'movie']
    for(const k of group)highest[k]=Math.max(highest[k],++loads[k])
    await new Promise(r=>setTimeout(r,a.id===0?22:0))
    for(const k of group)loads[k]--
    if([0,4,6,14].includes(a.id))throw Error('unavailable')
  },()=>true,()=>{})
  assert.deepEqual(highest,{all:5,model:1,movie:2})
  assert.equal(seen.length,new Set(seen).size)
  assert.equal(seen.length,50)
  assert.deepEqual(failed.map(a=>a.id),[0,4,6,14])
})
test('Switching projects cancels queued opens, even with a long single-type list',async()=>{
  let alive=true,count=0
  await restoreAssets(Array(36).fill({type:'model'}),async()=>{count++;if(count===3)alive=false},()=>alive,()=>{})
  assert.equal(count,3)
})

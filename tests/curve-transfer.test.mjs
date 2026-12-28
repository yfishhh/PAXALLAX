import test from 'node:test'
import assert from 'node:assert/strict'
import {LINEAR,sample,part,speedAt} from '../src/keyframes.mjs'
import {shapeTargets,copyShape,pasteShape,validShape} from '../src/curve-shapes.mjs'

const refs=p=>p.layers.flatMap(l=>Object.entries(l.k).flatMap(([prop,track])=>track.map(key=>({id:l.id,prop,f:key.f}))))
const endpoints=p=>p.layers.map(l=>Object.values(l.k).map(track=>track.map(({f,v})=>[f,v])))
const make=(id,prop,frames,values)=>({id,k:{[prop]:frames.map((f,i)=>({f,v:values[i],e:LINEAR}))}})
const almost=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-7*Math.max(1,Math.abs(a),Math.abs(b)),a+' vs '+b)
function normalized(track,segment,channel,t,fps){
  const [a,b]=track.slice(segment,segment+2),v=part(a.v,channel),d=part(b.v,channel)-v
  const y=(sample(a,b,channel,t)-v)/d
  const slope=speedAt(a,b,channel,t,fps)*(b.f-a.f)/(fps*d)
  return [y,slope]
}

test('Across FPS, duration and direction, every pasted channel keeps its relative value and slope',()=>{
  let seed=77
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  for(let run=0;run<36;run++){
    const track=make('source','position',[0,29,37,141],[[11,15,100],[55,-2,17],[-3,100,19],[25,-63,-241]])
    for(const a of track.k.position.slice(0,-1)){
      a.h={}
      for(let j=0;j<3;j++)a.h[j]=[.02+.8*random(),random()*90-50,.13+.85*random(),random()*80-40]
    }
    if(run%3===1)track.k.position[1].h[0]='hold'
    const p={layers:[track]},c=JSON.parse(JSON.stringify(copyShape(p,refs(p).reverse(),2)))
    assert.ok(validShape(c))
    const to=make('target','breakCenter',[14,23,162,500],[[78,33,16],[2,71,-3],[32,-1,6],[9,5,18]])
    const q={layers:[to]},before=structuredClone(endpoints(q))
    assert.equal(pasteShape(q,shapeTargets(q,refs(q)),c),3)
    assert.deepEqual(endpoints(q),before)
    for(let j=0;j<3;j++)for(let s=0;s<3;s++)for(const t of [0,.08,.25,.43,.61,.77,.97,1]){
      const source=normalized(track.k.position,s,j,t,24)
      const target=normalized(to.k.breakCenter,s,j,t,60)
      almost(target[0],source[0]);almost(target[1],source[1])
    }
  }
})

test('A chosen XYZ component transfers to a scalar, then spreads to three independent axes',()=>{
  const from=make('m','breakCenter',[0,24],[[2,14,-9],[17,32,41]])
  from.k.breakCenter[0].h={0:[.16,1,.38,-9],1:[.73,12,.92,-2],2:[.31,70,.69,10]}
  const p={layers:[from]}
  const q={layers:[make('q','breakProgress',[77,83],[92,7])]}
  const r={layers:[make('r','position',[0,311],[[-43,911,66],[289,170,-490]])]}
  assert.equal(pasteShape(q,shapeTargets(q,refs(q)),copyShape(p,refs(p),2)),1)
  assert.equal(pasteShape(r,shapeTargets(r,refs(r)),copyShape(q,refs(q))),1)
  for(let j=0;j<3;j++)for(let i=0;i<=20;i++){
    const [u,du]=normalized(from.k.breakCenter,0,2,i/20,30)
    const [w,dw]=normalized(r.layers[0].k.position,0,j,i/20,48)
    almost(u,w);almost(du,dw)
  }
})

test('A large marquee survives storage and applies each track only to its intended destination',()=>{
  const frame=[0,8,16,32,44,85,122,168,230]
  const many=n=>Array.from({length:256},(_,i)=>make('layer-'+n+'-'+i,'scale',frame.map(f=>f*n+4),frame.map((_,j)=>j*n+i/7)))
  const p={layers:many(1)},q={layers:many(3)}
  p.layers.forEach((l,i)=>l.k.scale.forEach((k,j)=>{k.e=[(i+1)/301,.77,(j+1)/12,.13]}))
  const shape=JSON.parse(JSON.stringify(copyShape(p,refs(p).reverse())))
  assert.equal(shape.tracks.length,256)
  const before=structuredClone(endpoints(q))
  assert.equal(pasteShape(q,shapeTargets(q,refs(q).reverse()),shape),2048)
  assert.deepEqual(endpoints(q),before)
  for(let i=0;i<256;i++){
    for(let j=0;j<8;j++)assert.deepEqual(q.layers[i].k.scale[j].e,p.layers[i].k.scale[j].e)
    assert.deepEqual(q.layers[i].k.scale[8].e,LINEAR)
  }
  assert.deepEqual(copyShape(q,refs(q)),shape)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {empty,layer,normalize,key} from '../src/project.mjs'
import {fxKey,addFx,specs} from '../src/catalog.mjs'
import {matches} from '../src/fx3/browse.mjs'
import {beatPhase,pulseFrames} from '../src/fx3/beat.mjs'
import {impact} from '../src/preview-impact.mjs'
import {neutralGrade,cleanGrade,channelDefaults,flatCurve,curveWidth,gradeCurveTable,evaluator,insertRangePoint} from '../src/grade.mjs'

test('Legacy grades stay neutral and malformed secondary settings normalize without changing the input',()=>{
  const g=neutralGrade()
  assert.deepEqual(cleanGrade({}),g)
  const raw={mapMid:0,mapColors:['url(bad)','#facade',null],winW:-1,winY:10000,winSoft:NaN,
    windowMode:'unknown',channels:[[301,null,100,-500]],keepLuma:'on',relations:[[[0,.2],[.3,.1],[1,.7]],null,[],[[0,0],[1,1]]]}
  const a=cleanGrade(raw)
  assert.equal(a.windowMode,'off');assert.equal(a.winW,1);assert.equal(a.winY,200);assert.equal(a.mapMid,2)
  assert.deepEqual(a.channels,[[200,0,100,-100],...channelDefaults().slice(1)])
  assert.deepEqual(a.mapColors,[g.mapColors[0],'#facade',g.mapColors[2]])
  assert.equal(a.keepLuma,false)
  assert.equal(a.relations[0].at(-1)[1],.2);assert.equal(raw.relations[0].at(-1)[1],.7)
  assert.deepEqual(a.relations[1],flatCurve());assert.deepEqual(a.relations[3],[[0,0],[1,1]])
  assert.deepEqual(cleanGrade(a),a)
})
test('Sampled hue ranges wrap at red and the two rows carry eight distinct functions',()=>{
  const [points,i]=insertRangePoint(flatCurve(),.02,true)
  assert.equal(points[i][0],.02)
  assert.ok(points.some(([x])=>x>.9&&x<.99))
  const [zero,j]=insertRangePoint(flatCurve(),0,true)
  assert.equal(j,0);assert.equal(zero.length,4)
  const g=cleanGrade({relations:[[[0,.6],[.24,.7],[.9,.43],[1,.6]],[[0,.35],[1,.35]],[[0,.82],[1,.82]],[[0,.9],[1,.9]],[[0,.3],[1,.3]]]})
  const table=gradeCurveTable(g.curves,g.relations),f=evaluator(g.relations[0],true),d=1e-6
  assert.ok(Math.abs((f(d)-f(0))-(f(1)-f(1-d)))<1e-8)
  assert.equal(table.length,curveWidth*8)
  assert.deepEqual([...table.slice(0,4)].map(x=>+x.toFixed(3)),[0,0,0,.3])
  assert.deepEqual([...table.slice(-4)].map(x=>+x.toFixed(3)),[.6,.35,.82,.9])
  assert.ok(table.every(Number.isFinite))
})
test('Beat clock respects offset, fractional time, tempo, markers and detected accents, including silence outside markers',()=>{
  const p={...empty(),fps:60,bpm:120,beatOffset:10,markers:[6,86,14,14],beatTracks:[{beats:[6,14,86],accents:[6,86]}]}
  const at=(f,s=0,m=1,a=0)=>beatPhase(p,f,m,a,s)
  assert.equal(at(10),0);assert.equal(at(17.5),.25);assert.equal(at(25,0,2),0)
  assert.equal(at(40-1e-9),0);assert.equal(at(10,0,1,-90),.75)
  assert.equal(at(5,1),-1);assert.equal(at(10,1),.5);assert.equal(at(14,1),0)
  assert.equal(at(46,2),.5);assert.equal(at(86,2),0);assert.equal(at(117,1),-1)
  assert.deepEqual(pulseFrames(p,1),[6,14,86]);assert.deepEqual(pulseFrames(p,2),[6,86])
  assert.equal(beatPhase({...p,beatTracks:[]},17.5,1,0,2),.25)
})
test('All new effects are searchable, save keyframe parameters and survive project reload',()=>{
  const list=matches('','全部','','latest')
  assert.equal(list.length,32)
  assert.equal(new Set(list.map(x=>x.name)).size,32)
  assert.equal(new Set(list.map(x=>x.section)).size,4)
  for(const item of list){
    assert.ok(matches(item.name).some(x=>x.id===item.id))
    const p=empty(),l=layer(p,'shape')
    p.layers=[l]
    const e=addFx(l,item.id)
    const prop=fxKey(e,0)
    key(l,prop,0,0);key(l,prop,16,100)
    const restored=normalize(JSON.parse(JSON.stringify(p))).layers[0]
    assert.equal(restored.fx[0].type,item.id)
    assert.ok(specs[item.id][2].length<=10)
    assert.equal(restored.k[prop].length,2)
  }
})
test('Timing edits invalidate the beat effect coverage, not ordinary static graphics',()=>{
  const p=empty(),l=layer(p,'shape',8,{end:96})
  p.layers=[l]
  assert.deepEqual(impact(p,{...p,markers:[25]}).ranges,[])
  addFx(l,'pxBeatKick')
  for(const patch of [{markers:[5,25]},{bpm:125},{beatOffset:10}]){
    assert.deepEqual(impact(p,{...p,...patch}).ranges,[[l.start,l.end]])
  }
})

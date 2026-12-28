import test from 'node:test'
import assert from 'node:assert/strict'
import {stillIntervals,linearTrack,validLinearTable} from '../src/export-plan.mjs'
import {holdAt} from '../src/ahead-plan.mjs'
const still={type:'shape',start:0,end:100,k:{},expr:{},fx:[],masks:[]}
const plan=(layer,options={})=>stillIntervals({frames:100,layers:[{...still,...layer}]},options)
test('Export holds only reuse uninterrupted static spans, including fractional output times',()=>{
  const p={frames:100,layers:[still,{...still,start:10,end:17},{...still,start:17,end:25},{type:'audio',start:1,end:50}]}
  const cuts=stillIntervals(p,{})
  assert.deepEqual(cuts,[0,10,17,25,100])
  assert.deepEqual(holdAt(cuts,16.5),[10,17])
  assert.deepEqual(holdAt(cuts,17),[17,25])
  assert.equal(stillIntervals(p,{smooth:true}),null)
  for(const layer of [{k:{x:[{f:0},{f:1}]}},{expr:{y:'time'}},{fx:[{type:'glow'}]},
    {motionBlur:true},{masks:[{}]},{matteSource:'a'},{mask:'ellipse'},{board:{}},{paint:{}},{roto:true},{reactive:'beat'},
    {type:'particles'},{type:'comp'},{type:'video'},{type:'light'},{type:'model'},{planePin:{enabled:true}},
    {type:'text',anim:'none',out:'fade'},{type:'text',anim:'typing',out:'none'},{grade:{enabled:true,grain:.1}}
  ])assert.equal(plan(layer),null,JSON.stringify(layer))
  assert.deepEqual(plan({type:'text',anim:'none',out:'none'}),[0,100])
  for(const ext of ['png','apng','gif','webp','avif','bmp','jpg','JPEG']){
    const image={frames:100,layers:[{...still,type:'image',asset:'a'}],assets:[{id:'a',name:'x.'+ext}]}
    assert.equal(!!stillIntervals(image,{}),['bmp','jpg','JPEG'].includes(ext))
  }
})
test('Only a single progressive source clock can use the independent packet reader',()=>{
  const video={type:'video',asset:'a',speed:1,fx:[{type:'flowSlow',enabled:true}]}
  const comp={frames:100,layers:[still,video],assets:[{id:'a',name:'x.MP4'}]}
  assert.equal(linearTrack(comp),video)
  for(const add of [video,{type:'comp'},{...still,fx:[{type:'stepTime',enabled:true}]}])
    assert.equal(linearTrack({...comp,layers:[...comp.layers,add]}),null)
  for(const props of [{reversed:true},{hidden:true},{remapOn:true},{speed:0},{pathRetime:{}},{sampleSeconds:0},{surfaceTrack:{}},{planePin:{enabled:true}}])
    assert.equal(linearTrack({...comp,layers:[{...video,...props}]}),null)
  assert.equal(linearTrack({...comp,assets:[{id:'a',name:'X.webm'}]}),null)
})
test('Reject a packet table with mismatched timing, aspect, HDR metadata or unsupported format',()=>{
  const a={width:1920,height:1080,duration:1}
  const config={codec:'avc1.64002a',codedWidth:a.width,codedHeight:a.height,colorSpace:{matrix:'bt709',transfer:'bt709'}}
  const table={config,order:[0,2,1],pts:[0,660000,330000],duration:340000}
  assert.ok(validLinearTable(table,a))
  for(const value of [null,{}, {...table,order:[0]}, {...table,pts:[1000,660000,330000]}, {...table,duration:0}])
    assert.equal(validLinearTable(value,a),false)
  for(const update of [{width:1440},{height:720},{duration:2},{duration:0}])
    assert.equal(validLinearTable(table,{...a,...update}),false)
  for(const update of [{codec:'hev1'},{colorSpace:null},{colorSpace:{matrix:'bt709',transfer:'pq'}},{colorSpace:{matrix:'bt2020-ncl',transfer:'bt709'}}])
    assert.equal(validLinearTable({...table,config:{...config,...update}},a),false)
})


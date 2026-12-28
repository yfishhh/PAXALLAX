import assert from 'node:assert/strict'
import test from 'node:test'
import {empty,layer,key,evaluate} from '../src/project.mjs'
import {addFx,removeFx} from '../src/catalog.mjs'
import {repeatInstances,repeatRecipe,repeatRecipes,repeatFields,repeatIndex,readRepeat,repeatValues,repeatSpec} from '../src/repeater.mjs'
const params=(v={})=>Object.fromEntries(repeatValues(v).map((n,i)=>[repeatFields[i],n]))
const groups=(q,x,y)=>{
  const data=repeatInstances(params(q),x,y)
  return Array.from({length:data.length/8},(_,i)=>Array.from(data.slice(i*8,i*8+8)))
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<.0001,a+' ≠ '+b)
const origin=([a,b,x,o,c,d,y],u,v)=>[a*u+b*v+x,c*u+d*v+y]
test('Line order, subframes, offset and partial opacity',()=>{
  assert.equal(groups({copies:0}).length,0)
  assert.equal(groups({size:0}).length,0)
  const list=groups({copies:3.5,x:64,y:10,offset:-.25,start:100,end:40})
  assert.deepEqual(list.map(g=>g[7]),[3,2,1,0])
  near(list[0][3],.2);near(list[1][3],.52);near(list[3][3],1)
  near(list[3][2],-16);near(list[3][6],-2.5)
  const back=groups({copies:4,x:20,center:1,above:1})
  assert.deepEqual(back.map(g=>g[2]),[-30,-10,10,30])
  const fractional=groups({copies:.25,start:60,end:30})
  assert.equal(fractional.length,1);near(fractional[0][3],.15)
})
test('Rotation and anisotropic exponential scale respect a shifted anchor',()=>{
  const list=groups({copies:3,x:0,y:0,ax:7,ay:-13,sx:50,sy:200,angle:90,split:1,above:1},3,33)
  for(const g of list){const [x,y]=origin(g,10,20);near(x,10);near(y,20)}
  const [x,y]=origin(list[1],12,24)
  near(x,2);near(y,21);near(list[2][0],-.25);near(list[2][5],-4)
  const prev=groups({copies:2,offset:-1,above:1,sx:50})[0]
  near(prev[0],2);near(prev[5],2)
})
test('Circles do not duplicate the seam, arcs include both ends, grids stagger odd rows',()=>{
  const all=groups({mode:1,copies:4,radius:50,above:1})
  for(const [i,[x,y]] of [[0,-50],[50,0],[0,50],[-50,0]].entries()){near(all[i][2],x);near(all[i][6],y)}
  const arc=groups({mode:1,arc:-180,copies:3,radius:100,growth:12,orient:0,above:1})
  near(arc[1][2],-112);near(arc[2][6],124);near(arc[2][0],1)
  const grid=groups({mode:2,columns:3,copies:6,gapX:45,gapY:20,stagger:15,center:1,above:1})
  assert.deepEqual(grid.map(g=>[g[2],g[6]]),[[-45,-10],[0,-10],[45,-10],[-30,10],[15,10],[60,10]])
})
test('Limits stay finite, and all templates are valid on small shapes and oversized layers',()=>{
  assert.equal(repeatSpec[2].length,25)
  for(const edge of [2,3]){
    const s=Object.fromEntries(repeatSpec[2].map((v,i)=>['a_'+i,v[edge]]))
    const q=readRepeat({...s,a_0:999,a_9:100,a_10:100,a_20:100},{id:'a'})
    assert.equal(q.copies,256)
    for(const mode of [0,1,2])assert.ok(Array.from(repeatInstances({...q,mode})).every(Number.isFinite))
  }
  for(const [id] of repeatRecipes)for(const type of ['shape','image','adjust','model']){
    const p=empty(),l=layer(p,type)
    const values=repeatRecipe(id,p,l,{w:12800,h:12000})
    assert.ok(values.every((x,i)=>x>=repeatSpec[2][i][2]&&x<=repeatSpec[2][i][3]))
  }
})
test('Layer effects animate independently of legacy shape copies and clear keys on removal',()=>{
  const p=empty(),l=layer(p,'shape',0,{repeater:7})
  p.layers.push(l)
  const first=addFx(l,'repeater'),second=addFx(l,'repeater',[18])
  const k=first.id+'_'+repeatIndex.copies
  key(l,k,0,2,[0,0,1,1]);key(l,k,40,10)
  const view=evaluate(l,20,20,p,1)
  near(readRepeat(view,first).copies,6)
  assert.equal(readRepeat(view,second).copies,18)
  removeFx(l,first)
  assert.ok(!l.k[k]&&!(k in l));assert.equal(l.repeater,7)
  assert.equal(readRepeat(l,second).copies,18)
})


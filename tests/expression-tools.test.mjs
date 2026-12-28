import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize,sceneAt} from '../src/project.mjs'
import {evaluate} from '../src/keyframes.mjs'
import {motionRecipes,writeRecipe,readRecipe,makeLink,readConnector,sparkData} from '../src/expression-tools.mjs'
import {validateExpression,bakeExpression} from '../src/expressions.mjs'
function setup(){
  const p={...empty(),frames:110,fps:30},a=layer(p,'shape',0,{name:'轴',x:45,y:8,three:true}),b=layer(p,'text',0,{name:'副层',x:5,y:10})
  p.layers=[a,b]
  a.k.position=[[0,[45,8,0]],[30,[75,8,0]],[60,[75,38,0]]].map(([f,v])=>({f,v,e:[0,0,1,1]}))
  return {p,a,b}
}
test('all motion presets round-trip for scalars, grouped XYZ and bone axes',()=>{
  const {p,a}=setup()
  assert.equal(motionRecipes.length,30)
  for(const prop of ['position','j5T','opacity'])for(const r of motionRecipes){
    const code=writeRecipe(r,prop)
    const decoded=readRecipe(code,prop)
    assert.equal(decoded.id,r.id)
    assert.equal(readRecipe(code+' + 1',prop),null)
    a.expr={[prop]:code}
    assert.equal(sparkData(a,prop,p).error,undefined,code)
  }
})
test('refs by identifier survive rename, source code, keyframe samples, mute, save and loading',()=>{
  const {p,a,b}=setup()
  a.expr.position='value + [0, frame, 12]'
  const o={id:a.id,source:'position',axis:'y',dest:'z',gain:1.5,add:-4,delay:10}
  b.expr.position=makeLink(o)
  assert.deepEqual(readConnector(b.expr.position),o)
  a.name='新名字'
  const result=(p=p0)=>sceneAt(p,40).map.get(b.id).z
  const p0=normalize(structuredClone(p))
  assert.equal(result(),53)
  a.exprDisabled={position:true}
  assert.equal(result(normalize(structuredClone(p))),8)
  b.exprDisabled={position:true}
  assert.equal(result(normalize(structuredClone(p))),0)
  const v=code=>validateExpression(code,'position',a,45,p)
  assert.equal(v('layer(1).transform.position.y').value[0],23)
  assert.deepEqual(v('thisComp.layer("新名字").position').value,[75,23,0])
  assert.equal(v('key(2).value.x + nearestKey(time).index').value[0],77)
  assert.equal(v('framesToTime(timeToFrames(1.5))').value[0],1.5)
  assert.ok(Math.abs(v('speedAtTime(time)').value[0]-30)<.0001)
  assert.ok(Math.abs(v('velocity.y').value[0]-30)<.0001)
  assert.equal(v('normalize([0, 3, 4]).y').value[0],.6)
})
test('diagnostics, syntax, safe fallback on cyclic input, block invalid partial baking',()=>{
  const {p,a,b}=setup()
  const check=q=>validateExpression(q,'position',a,33,p)
  a.expr.position='link(2)'
  b.expr.position='link(1)'
  assert.match(check(a.expr.position).error,/循环/)
  assert.ok(Math.abs(evaluate(a,33,33,p).x-75)<1e-8)
  const d=check('const h = 2;\n  wigle(h, 2)')
  assert.equal(d.line,2);assert.equal(d.column,3);assert.match(d.error,/wiggle/)
  for(const code of ['/*missing','[1,2].constructor','thisComp.layer(1).expr','[ [1] ]','1 +\n','1e999','Math.__proto__','(a) => document'])assert.equal(check(code).ok,false,code)
  a.expr.position='frame != 58 ? value : missing'
  const before=structuredClone(a)
  assert.throws(()=>bakeExpression(p,a,'position'),/第 58 帧/)
  assert.deepEqual(a,before)
})

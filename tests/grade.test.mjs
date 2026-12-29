import {test} from 'node:test'
import assert from 'node:assert/strict'
import {unpackCube,checkCube,parseCube,cubeText} from '../src/grade-lut.mjs'
import {gradePresets} from '../src/grade-presets.mjs'
import {evaluator,linear,curveSamples,autoGrade,whitePoint,sampledTone,hasGrade,cleanGrade,neutralGrade} from '../src/grade.mjs'
test('3D input, 16-bit storage, file round trip and extended range',()=>{
  const rows=Array.from({length:8},(_,i)=>[(i&1)*1.5-.2,((i>>1)&1)*.75,i>>2])
  const base='\uFEFFTITLE "Glass" # note\r\nLUT_3D_SIZE 2\nLUT_3D_INPUT_RANGE -1 2\n'
  const cube=parseCube(base+rows.map(t=>t.join(' ')).join('\n'))
  assert.equal(cube.name,'Glass')
  assert.deepEqual(cube.min,[-1,-1,-1])
  assert.deepEqual(cube.max,[2,2,2])
  const out=unpackCube(checkCube(JSON.parse(JSON.stringify(cube))))
  for(const [i,row] of rows.entries()){
    for(let k=0;k<3;k++)assert.ok(Math.abs(out[i*4+k]-row[k])<1.3e-5)
    assert.equal(out[i*4+3],1)
  }
  const safe=parseCube(cubeText(out,2,'Example"\n# Invalid'))
  assert.equal(safe.lo,0)
  assert.equal(safe.hi,1)
  assert.match(safe.name,/^Example/)
  const flat=parseCube(base+'0.31 0.31 0.31\n'.repeat(8))
  assert.ok(Math.abs(unpackCube(flat)[10]-.31)<1e-5)
})
test('reject invalid tables, overflow, channel counts and bad domains',()=>{
  const rows='0 0 0\n'.repeat(8),header='LUT_3D_SIZE 2\n'
  for(const input of ['LUT_1D_SIZE 2\n'+rows,rows,header+rows+rows,header+rows.slice(6),header+header+rows,
    'DOMAIN_MIN 0 1 0\n'+header+rows,header+rows.replace('0','NaN'),header+rows.replace('0','1e200'),
    header+rows.replace('0','1 2'),'LUT_3D_SIZE 66\n','LUT_3D_SIZE 1\n'])assert.throws(()=>parseCube(input))
  const clean=parseCube(header+rows)
  assert.throws(()=>checkCube({...clean,data:'!'.repeat(clean.data.length)}))
  assert.throws(()=>checkCube({...clean,lo:4}))
})
test('Neutral identity and all shipped grades survive normalization',()=>{
  const g=neutralGrade()
  assert.deepEqual(cleanGrade(g),g)
  const table=curveSamples(g.curves)
  for(let i=0;i<table.length;i+=4){
    assert.ok(Math.abs(table[i]-i/(table.length-4))<1e-6)
    assert.equal(table[i+3],1)
  }
  assert.equal(gradePresets.length,48)
  assert.equal(new Set(gradePresets.map(a=>a.name)).size,gradePresets.length)
  for(const {grade} of gradePresets)assert.deepEqual(cleanGrade(grade),grade)
  assert.ok(hasGrade({grade:g})&&!hasGrade({grade:g,gradeMix:0})&&!hasGrade({grade:{...g,enabled:false}}))
})
test('grade editing clamps bad parameters and monotone cubic spans never overshoot',()=>{
  const g=cleanGrade({curves:[[[0,0],[.2,.3],[.2,.6],[1,1]]],wheels:[[95,-95,112]],bands:[[350,101,-120]],lumMin:45,lumMax:29,exposure:NaN})
  assert.deepEqual(g.curves[0],linear())
  assert.ok(Math.abs(Math.hypot(...g.wheels[0].slice(0,2))-100)<1e-6)
  assert.equal(g.wheels[0][2],100)
  assert.deepEqual(g.bands[0],[180,100,-100])
  assert.equal(g.lumMax,45);assert.equal(g.exposure,0)
  const nodes=[[0,.25],[.06,.91],[.4,.8],[.5,.8],[.6,.2],[.99,.8],[1,.01]],f=evaluator(nodes)
  for(let i=0;i<nodes.length-1;i++){
    const [[x,y],[u,v]]=nodes.slice(i,i+2)
    assert.ok(Math.abs(f(x)-y)<1e-8)
    for(let j=0;j<=100;j++){
      const z=f(x+(u-x)*j/100)
      assert.ok(z>=Math.min(y,v)-1e-8&&z<=Math.max(y,v)+1e-8)
    }
  }
})
test('sampled gray, hue, black levels and exposure are finite',()=>{
  assert.equal(sampledTone([0,0,255]).hue,240)
  assert.equal(sampledTone([255,0,0]).sat,1)
  assert.deepEqual(whitePoint([85,85,85]),{warmth:0,tint:0})
  assert.ok(whitePoint([90,120,176]).warmth>0)
  const bins=new Uint32Array(256)
  assert.deepEqual(autoGrade(bins),{})
  bins[8]=100
  assert.ok(autoGrade(bins).exposure>0)
  bins[246]=300
  assert.ok(autoGrade(bins).exposure<0)
})

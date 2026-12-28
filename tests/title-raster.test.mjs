import test from 'node:test'
import assert from 'node:assert/strict'
import {keepTitle,recallTitle,forgetTitles} from '../src/title-raster.mjs'
const raster=(sig,w=501,h=222)=>({sig,box:{w,h},canvas:{width:w,height:h}})
test('A glyph is reusable only with its exact document and signature',()=>{
  const p={},q={},a=raster('A')
  keepTitle(p,a)
  assert.equal(a.shared,true)
  assert.equal(recallTitle(p,'A').canvas,a.canvas)
  assert.equal(recallTitle(q,'A'),undefined)
  assert.equal(recallTitle(p,'B'),undefined)
  const b=raster('A')
  keepTitle(p,b)
  assert.equal(recallTitle(p,'A').box,b.box)
  forgetTitles(q)
  assert.equal(recallTitle(p,'A').canvas,b.canvas)
  forgetTitles(p)
  assert.equal(recallTitle(p,'A'),undefined)
})
test('Unstable glyphs are never retained. Budgets include other projects, and reusing an entry protects it.',()=>{
  const p={},q={},a=raster('A',2048,1024),b=raster('B',2048,1024),c=raster('C')
  for(const r of [raster(null),raster('tiny',0,2),raster('giant',4096,4096)]){
    keepTitle(p,r)
    assert.ok(!r.shared)
    assert.equal(recallTitle(p,r.sig),undefined)
  }
  keepTitle(q,b);keepTitle(p,a)
  assert.ok(recallTitle(q,'B'))
  keepTitle(p,c)
  assert.equal(recallTitle(p,'A'),undefined)
  assert.ok(recallTitle(q,'B'))
  for(let i=0;i<8;i++)keepTitle(p,raster('style'+i))
  assert.equal(recallTitle(q,'B'),undefined)
  assert.equal(recallTitle(p,'C'),undefined)
  for(let i=0;i<8;i++)assert.ok(recallTitle(p,'style'+i))
  forgetTitles(p);forgetTitles(q)
})


import test from 'node:test'
import assert from 'node:assert/strict'
import {lumaBins} from '../src/review-histogram.mjs'

test('whole-side luma ignores transparent pixels and unpremultiplies RGBA',()=>{
  const {bins,mean,total}=lumaBins(new Uint8Array([0,0,0,0,1,2,3,3,0,0,0,255,255,255,255,255,128,128,128,128,255,0,0,255]))
  assert.equal(total,4)
  assert.equal(bins[0],1)
  assert.equal(bins[54],1)
  assert.equal(bins[255],2)
  assert.equal(mean,141)
  assert.equal(lumaBins(new Uint8Array([0,0,0,0])).mean,null)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {CACHE_SIZES,FrameCache} from '../src/frame-cache.mjs'

test('24 GiB preview budget is retained, clamped and evicted using full-width byte counts',()=>{
  const saved=globalThis.localStorage
  const data=new Map()
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v))}
  try{
    const cache=new FrameCache(),gib=2**30,p={layers:[{}],fps:60,frames:3000}
    assert.equal(cache.limit,1536*2**20)
    assert.deepEqual(CACHE_SIZES.slice(-5),[8192,12288,16384,20480,24576])
    cache.setLimit(6144)
    assert.equal(new FrameCache().limit,6*gib)
    cache.setLimit(24576)
    assert.equal(cache.limit,24*gib)
    assert.equal(new FrameCache().limitMB,24576)
    data.set('tf-frame-cache-mb','65536')
    assert.equal(new FrameCache().limit,24*gib)
    cache.setLimit(65536)
    assert.equal(cache.limit,24*gib)
    const dropped=[]
    // Virtual 4K handles, no allocation of actual pixel buffers in CI.
    const bytes=3840*2160*4,count=Math.floor(cache.limit/bytes)
    for(let i=0;i<count+2;i++)cache.set(p,3840,2160,false,i,{bytes,dispose:()=>dropped.push(i)})
    assert.equal(cache.capacity(),Math.floor(.85*24*gib/bytes))
    assert.equal(cache.bytes,bytes*count)
    assert.equal(dropped.length,2)
    assert.ok(cache.bytes>23*gib)
    cache.setLimit(6144)
    assert.ok(cache.bytes<=6*gib&&cache.bytes>6*gib-bytes)
    assert.equal(new FrameCache().limit,6*gib)
    cache.clear()
    assert.equal(dropped.length,count+2)
    assert.equal(cache.bytes,0)
  }finally{if(saved===undefined)delete globalThis.localStorage;else globalThis.localStorage=saved}
})

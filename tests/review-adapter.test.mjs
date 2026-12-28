import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {adapterSummary,describeAdapter,interruptedLoop} from './review-adapter.mjs'

test('Adapter diagnostics include high load, incomplete samples are ignored and no identifying fields are copied',()=>{
  fs.mkdirSync('build',{recursive:true})
  const dir=fs.mkdtempSync(path.resolve('build','adapter-test-'))
  const file=path.join(dir,'adapter-20261226-165226-654.csv')
  try{
    assert.equal(adapterSummary(dir),null)
    assert.equal(describeAdapter(null),'')
    fs.writeFileSync(file,['private, P0, 2831, 35, 2243, 57, 66',
      'private, P0, 2831, 100, 6354, 57, 66','private, P0, 2831, 82, 4005, 57, 66',
      'private, P0, 2831, N/A, 7738, 57, 66','private, P0, 2831, 32, 8754'].join('\r\n'))
    const value=adapterSummary(dir)
    assert.deepEqual(value,{sessions:1,samples:3,median:82,p95:100,high:1,peakMiB:6354,interrupted:0})
    assert.doesNotMatch(JSON.stringify(value)+describeAdapter(value),/private/)
  }finally{
    if(fs.existsSync(file))fs.unlinkSync(file)
    fs.rmdirSync(dir)
  }
})

test('A loop deadline includes cold startup and never exposes error details',()=>{
  const name='28-old-20261227-155955-123.log'
  const fields={cold:16304.4,loops:0,updates:1,detail:{ready:24,other:'private'}}
  const log=(s,f)=>'15:56:41 '+JSON.stringify('ERR loop timeout '+s+' '+JSON.stringify(f)+' Error: private')
  const sample=interruptedLoop(name,log('optical',fields))
  assert.deepEqual(sample,{pass:28,side:'old',scene:'optical',cold:16304.4,loops:0,updates:1,ready:24})
  assert.equal(interruptedLoop(name,log('private',fields)),null)
  assert.equal(interruptedLoop(name,log('optical',{...fields,loops:'private'})),null)
  assert.equal(interruptedLoop(name,log('optical',fields).slice(0,-5)),null)
  assert.equal(interruptedLoop('unknown.log',log('optical',fields)),null)
  const message=describeAdapter({samples:1,median:93,p95:93,high:1,peakMiB:2000,interrupted:1,timeouts:[sample]})
  assert.match(message,/旧版光流慢放冷启动用时 16304.4 ms/)
  assert.doesNotMatch(message,/private/)
})

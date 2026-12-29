import assert from 'node:assert/strict'
import {fixture} from './psd-fixture.mjs'
import {runner} from './pv31.mjs'
import {empty,key} from '../src/project.mjs'
const p={...empty(),width:640,height:360,title:'PSD'}
await runner('psd',async({page,pick,press,wait,shot,open,save,upload,find,select})=>{
  await open(p)
  await upload(pick('导入素材'),fixture())
  await pick('分层导入').waitFor()
  await shot('import')
  await pick('分层导入').click()
  await find('.folderName').waitFor()
  await wait()
  assert.equal(await page.locator('.folderRow').count(),2)
  await shot('layers')
  const doc=await save()
  assert.deepEqual(doc.layers.map(l=>l.name),['形体','侧光','暗面','背景'])
  const [first,second,hidden]=doc.layers
  assert.deepEqual([first.x,first.y,first.w,first.h],[300,180,100,60])
  assert.equal(second.blend,'screen')
  assert.equal(Math.round(second.opacity),60)
  assert.ok(hidden.hidden)
  const alpha=await page.evaluate(async png=>{
    const i=new Image();i.src=png;await i.decode()
    const c=document.createElement('canvas'),ctx=c.getContext('2d');ctx.drawImage(i,0,0)
    return ctx.getImageData(10,10,1,1).data[3]
  },doc.assets[1].psd.png)
  assert.equal(alpha,128)
  key(first,'position',10,[303,177,0])
  await open(doc)
  await select(first.id)
  await upload(pick('同步 PSD'),fixture(true))
  await page.getByText('新名称',{exact:true}).first().waitFor()
  const updated=await save()
  assert.equal(updated.layers.length,4)
  assert.equal(updated.assets.length,4)
  assert.equal(updated.layers[0].id,first.id)
  assert.equal(updated.layers[0].x,310)
  assert.equal(updated.layers[0].k.position[0].v[0],313)
  await press('Control+z')
  assert.equal((await save()).layers[0].x,300)
  await open(p)
  await upload(pick('导入素材'),fixture())
  await find('select[aria-label="PSD 导入方式"]').selectOption('flat')
  await pick('导入合并图').click()
  await find('.folderName').waitFor()
  const merged=await save()
  assert.deepEqual(merged.layers.map(l=>[l.w,l.h]),[[400,300]])
})

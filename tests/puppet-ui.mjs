import assert from 'node:assert/strict'
import {runner} from './pv31.mjs'
import {fixture} from './psd-fixture.mjs'
import {empty} from '../src/project.mjs'
const p={...empty(),width:640,height:360,fps:30,title:'Puppet'}
await runner('puppet',async({page,pick,wait,open,press,shot,upload,find,save,select})=>{
  await open(p)
  await upload(pick('导入素材'),fixture())
  await pick('分层导入').click()
  await find('.folderName').waitFor()
  await pick('木偶变形').click()
  const el=find('svg.pinOverlay')
  const r=await el.boundingBox(),at=(x,y)=>[r.x+x/640*r.width,r.y+y/360*r.height]
  await page.keyboard.down('Shift')
  await page.mouse.click(...at(274,180))
  await page.keyboard.up('Shift')
  await page.mouse.click(...at(326,180))
  await wait()
  assert.equal(await page.locator('[data-pin]').count(),2)
  await press('Shift+ArrowRight')
  await page.mouse.move(...at(326,180))
  await page.mouse.down()
  await page.mouse.move(...at(337,168),{steps:12})
  await page.mouse.up();await wait()
  await pick('显示变形网格').click()
  await shot('pins')
  const doc=await save(),l=doc.layers[0],pins=l.puppet.pins
  assert.deepEqual(pins.map(a=>a.kind),['hold','move'])
  const k=l.k[pins[1].id+'_pos']
  assert.deepEqual(k.map(a=>a.f),[0,10])
  assert.equal(Math.round(k[1].v[0]),11)
  assert.equal(Math.round(k[1].v[1]),-12)
  await find('select[aria-label="控制钉类型"]').selectOption('hair')
  await wait()
  await press('Delete')
  assert.equal(await page.locator('[data-pin]').count(),1)
  await press('Control+z')
  assert.equal(await page.locator('[data-pin]').count(),2)
  await open(doc)
  await select(l.id)
  await pick('木偶变形').click()
  await pick('结束木偶编辑').click()
  await press('u')
  await find('[data-property="'+pins[1].id+'_pos"]').waitFor({state:'attached'})
  assert.equal(await page.locator('svg.pinOverlay').count(),0)
  await shot('keys')
})

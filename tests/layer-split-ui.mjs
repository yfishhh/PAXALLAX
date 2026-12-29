import assert from 'node:assert/strict'
import fs from 'node:fs'
import {empty,layer,key} from '../src/project.mjs'
import {compLayer} from '../src/comps.mjs'
import {launch} from './browser.mjs'

const p={...empty(),title:'Split group',width:1280,height:720,frames:3600,fps:60}
for(const id of ['pre6','pre4'])p.comps[id]={...empty(),id,title:'预合成 '+id.at(-1),frames:840,fps:60}
p.layers=Array.from({length:40},(_,i)=>layer(p,'shape',1,{id:'row'+(i+1),hidden:true,name:'Layer '+(i+1)}))
const ids=['a','b','c']
for(let i=0;i<3;i++){
  const l=p.layers[17+i]=compLayer(p,i?'pre4':'pre6',37+i)
  Object.assign(l,{id:ids[i],start:82+i,end:770,three:i===0})
  key(l,'position',120,[340,460,0]);key(l,'position',650,[450,560,76])
}
p.layers[16].locked=true
p.layers[20].start=458
const root=process.argv[2],out='build/model-undo/'+(process.argv[3]||(root?'release':'test'))+'/'
fs.mkdirSync(out,{recursive:true})
const {page,url,errors,close}=await launch(undefined,{width:1463,height:865})
const home=url+'/'+(root?root+'/ui':'build/test-ui')+'/index.html'
const pick=name=>page.getByRole('button',{name,exact:true}).first()
const rows=page.locator('.trackBlock[data-parent-target]')
const timeline=page.locator('.tlScroll')
let originalHeight,rowHeight
const count=async()=>40+Math.round(((await timeline.evaluate(el=>el.scrollHeight))-originalHeight)/rowHeight)
const row=id=>page.locator('[data-parent-target="'+id+'"]')
const label=id=>row(id).locator('.layerText')
const selected=()=>page.locator('.trackBlock.selected[data-parent-target]').evaluateAll(els=>els.map(e=>e.dataset.parentTarget))
const settle=()=>page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))))
const press=async chord=>{await page.keyboard.press(chord);await settle()}
const scissors=page.locator('.tlTools .splitMany')
const info=page.locator('.inspector .trimInfo')
const split=page.locator('.inspector .splitSelection')
const open=async data=>{
  await page.goto(home)
  const [box]=await Promise.all([page.waitForEvent('filechooser'),pick('打开项目').click()])
  await box.setFiles({name:'Split.pvx',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
  await page.locator('#composition').waitFor()
  await settle()
}
const save=async()=>{
  const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('header button[aria-label^="保存工程"]').click()])
  return JSON.parse(fs.readFileSync(await dl.path(),'utf8'))
}
async function expectGroup(n=3){
  await settle()
  assert.equal(await count(),40+n)
  const tails=await selected()
  assert.equal(tails.length,n)
  const order=await rows.evaluateAll(els=>els.map(e=>e.dataset.parentTarget))
  for(const [i,id] of ids.entries())assert.equal(order[order.indexOf(id)-1],tails[i])
  return tails
}
async function restore(){
  await press('Control+z')
  assert.equal(await count(),40)
  assert.deepEqual(await selected(),ids)
  assert.equal((await scissors.textContent()).trim(),'×3')
}
try{
  page.setDefaultTimeout(6200)
  await open(p)
  assert.equal(await page.locator('.labelTitle small').innerText(),'40')
  originalHeight=await timeline.evaluate(el=>el.scrollHeight)
  rowHeight=(await rows.first().boundingBox()).height
  assert.equal(await page.evaluate(()=>typeof window.testStudio),root?'undefined':'object')
  assert.equal(await count(),40)
  await page.locator('button.tc').click()
  await page.locator('input.inputTime').fill('00:00:07:38')
  await press('Enter')
  assert.equal(await page.locator('button.tc').getAttribute('aria-label'),'00:00:07:38')
  await timeline.evaluate((el,h)=>{el.scrollTop=16*h},rowHeight)
  await label('c').click()
  await label('a').click({modifiers:['Shift']})
  await settle()
  assert.deepEqual(await selected(),ids)
  assert.match(await info.innerText(),/批量裁剪\s*×\s*3/)
  assert.equal((await scissors.textContent()).trim(),'×3')
  assert.ok(await split.isVisible())
  await page.mouse.move(4,5)
  await page.screenshot({path:out+'split-ready.png'})
  await press('Control+Shift+d')
  const tails=await expectGroup()
  assert.equal((await scissors.textContent()).trim(),'×0')
  await page.screenshot({path:out+'split-done.png'})
  await restore()
  await press('Control+y')
  assert.deepEqual(await expectGroup(),tails)
  await restore()
  await scissors.click()
  await expectGroup()
  await restore()
  await label('b').click({button:'right'})
  await page.locator('.layerMenu button').filter({hasText:'分割所选图层'}).click()
  await expectGroup()
  await restore()
  await split.click()
  await expectGroup()
  await press('Delete')
  assert.equal(await count(),40)
  const clipped=await save()
  for(const id of ids)assert.equal(clipped.layers.find(l=>l.id===id).end,458)
  await press('Control+z')
  await expectGroup()
  await restore()
  await label('row21').click({modifiers:['Control']})
  await label('row17').click({modifiers:['Control']})
  assert.deepEqual(await selected(),['row17',...ids,'row21'])
  assert.equal((await scissors.textContent()).trim(),'×3')
  await press('Control+Shift+d')
  const finalTails=await expectGroup()
  const saved=await save()
  assert.equal(saved.layers.length,43)
  assert.equal(saved.layers[16].locked,true)
  assert.equal(saved.layers[23].start,458)
  for(const [i,id] of ids.entries()){
    const [tail,head]=saved.layers.slice(17+i*2,19+i*2)
    assert.equal(head.id,id)
    assert.equal(tail.id,finalTails[i])
    assert.deepEqual([head.start,head.end,tail.start,tail.end],[82+i,458,458,770])
    assert.equal(head.origin,tail.origin)
    assert.equal(tail.comp,head.comp)
    assert.deepEqual(head.k,tail.k)
  }
  await page.goto('about:blank')
  await open(saved)
  assert.equal(await count(),43)
  const reopened=await save()
  const snapshot=q=>q.layers.map(l=>[l.id,l.start,l.end,l.comp,l.origin,l.k])
  assert.deepEqual(snapshot(reopened),snapshot(saved))
  assert.deepEqual(errors,[])
  console.log('PASS · 40 → 43 rows at 00:00:07:38 · scissors / shortcut / inspector / menu · undo/redo · delete tails · skips · save/reopen')
}catch(e){
  await page.screenshot({path:out+'split-error.png'}).catch(()=>{})
  throw e
}finally{await close()}

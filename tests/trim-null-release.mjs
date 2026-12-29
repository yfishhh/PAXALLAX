// Packaged UI only. Exercise editing, saving and re-opening with no test bridge.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {launch} from './browser.mjs'
const {page,url,errors,close}=await launch(undefined,{width:1550,height:968})
const home=url+'/'+(process.argv[2]||'PAXALLAX3.2')+'/ui/index.html'
const dir='build/layer-trim/'+(process.argv[3]||'release')+'/'
fs.mkdirSync(dir,{recursive:true})
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const rows=page.locator('.trackLabel:not(.keyLabel) .layerText')
const clips=page.locator('.tlLane .clip')
const settle=()=>page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))))
const key=async chord=>{await page.keyboard.press(chord);await settle()}
const num=async(name,value)=>{
  await page.locator('.inspector button.num[aria-label="'+name+'"]').first().click()
  await page.locator('input.num.editing').fill(String(value))
  await key('Enter')
}
const duration=async n=>{
  const section=page.locator('.inspector .groupTitle').filter({hasText:'图层时间'})
  if(await section.getAttribute('aria-expanded')!=='true')await section.click()
  await num('持续帧数',n)
}
const add=async(name,frames)=>{
  await click('新建文字图层')
  const box=page.getByLabel('文字内容',{exact:true}).first()
  await box.fill(name);await box.blur()
  await duration(frames)
}
const save=async name=>{
  const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('header button[aria-label^="保存工程"]').click()])
  const file=dir+name+'.pvx'
  await dl.saveAs(file)
  const p=JSON.parse(fs.readFileSync(file,'utf8'))
  return {file,layers:p.layers}
}
const check=(layers,span,group=false)=>{
  assert.equal(layers.length,group?4:2)
  for(const layer of layers)assert.deepEqual([layer.start,layer.end],span,layer.name)
  for(const name of ['North','South']){
    const child=layers.find(l=>l.text===name)
    assert.ok(child)
    if(!group){assert.equal(child.parent,'');continue}
    const parent=layers.find(l=>l.id===child.parent)
    assert.equal(parent.type,'null')
    assert.equal(parent.three,child.three)
    assert.equal(parent.three,name==='South')
    assert.equal(parent.parent,'')
    assert.equal(parent.origin,span[0])
    assert.deepEqual([parent.x,parent.y,parent.z],[child.x,child.y,child.three?child.z:0])
    assert.equal(layers.indexOf(parent)+1,layers.indexOf(child))
    assert.equal(child.origin,0)
  }
}
try{
  page.setDefaultTimeout(7800)
  await page.goto(home)
  await click('新建项目')
  assert.equal(await page.evaluate(()=>typeof window.testStudio),'undefined')
  await page.getByLabel('合成名称').fill('Trim controls')
  await page.locator('dialog select').first().selectOption('1280×720')
  await click('创建项目')
  await add('North',70);await add('South',86)
  await rows.first().click()
  await rows.nth(1).click({modifiers:['Control']})
  assert.equal(await page.locator('.trackBlock.selected').count(),2)
  await duration(48)
  const clip=clips.first(),r=await clip.locator('.trim.right').boundingBox()
  const px=(await clip.boundingBox()).width/48
  const x=r.x+r.width/2,y=r.y+r.height/2
  await page.keyboard.down('Alt')
  await page.mouse.move(x,y);await page.mouse.down()
  await page.mouse.move(x-8*px,y,{steps:6});await settle()
  assert.match(await page.locator('.trimReadout').innerText(),/2 层\s*·\s*-8 帧/)
  await page.mouse.up();await page.keyboard.up('Alt')
  await key('Shift+ArrowRight');await key('Alt+BracketLeft')
  await key('Shift+ArrowRight');await key('Alt+BracketRight')
  check((await save('clipped')).layers,[10,21])
  await key('Control+z')
  check((await save('undo-trim')).layers,[10,40])
  console.log('Release group duration, pointer drag, both playhead shortcuts and single-step undo OK')
  await rows.first().click()
  await click('切换 2D / 3D 图层')
  await num('位置 X',506);await num('位置 Y',298);await num('位置 Z',-110)
  await click('新建空对象')
  await page.locator('.parentHint').getByText('South',{exact:true}).waitFor()
  await rows.last().click()
  await click('新建空对象')
  await page.locator('.parentHint').getByText('North',{exact:true}).waitFor()
  await key('Control+z');assert.equal(await rows.count(),3)
  await key('Control+y');assert.equal(await rows.count(),4)
  const saved=await save('created')
  check(saved.layers,[10,40],true)
  await page.goto('about:blank');await page.goto(home)
  const [box]=await Promise.all([page.waitForEvent('filechooser'),click('打开项目')])
  await box.setFiles(saved.file)
  await page.locator('#composition').waitFor()
  await rows.filter({hasText:'South'}).click()
  const south=saved.layers.find(l=>l.text==='South')
  assert.equal(await page.getByLabel('父级图层',{exact:true}).inputValue(),south.parent)
  await page.mouse.move(2,2)
  await page.screenshot({path:dir+'reopened.png'})
  const again=await save('reopened')
  check(again.layers,[10,40],true)
  assert.deepEqual(again.layers.map(l=>[l.id,l.parent,l.bind,l.k]),saved.layers.map(l=>[l.id,l.parent,l.bind,l.k]))
  assert.deepEqual(errors,[])
  console.log('Release 2D and 3D controls match trimmed spans, position and parenting after undo, redo, save and reopen')
}catch(e){
  await page.screenshot({path:dir+'failure.png'})
  console.error(errors.slice(0,3))
  throw e
}finally{await close()}

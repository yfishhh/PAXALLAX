import assert from 'node:assert/strict'
import {launch} from './browser.mjs'
import fs from 'node:fs'
const {page,url,errors,close}=await launch(undefined,{width:1520,height:918})
const root='build/layer-tripo/'
fs.mkdirSync(root,{recursive:true})
const pane=page.locator('dialog.grade')
const btn=(name,inPane=pane)=>inPane.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const state=()=>page.evaluate(()=>testStudio.get().p.layers[0])
const shot=async name=>{await page.mouse.move(20,25);await page.waitForTimeout(290);await page.screenshot({path:root+name+'.png'})}
const render=async()=>{await page.waitForTimeout(130);return pane.locator('.ccFrames canvas').last().evaluate(c=>c.toDataURL())}
const play=async(width,height)=>{
  await page.setViewportSize({width,height})
  await page.waitForTimeout(150)
  const issues=await pane.evaluate(el=>Array.from(el.querySelectorAll('.ccDesk,.ccViewer,.ccCompare,.ccSettings,.ccInner,.ccTabs,.ccCategories,.ccScopeBar,.ccLibrary,.ccCurveRead,.ccCaption,.ccChannels,.ccInk,.ccParam,.ccPair')).filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]))
  assert.deepEqual(issues,[])
}
async function slider(name,n){
  await pane.getByLabel(name,{exact:true}).evaluate((el,n)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,n);el.dispatchEvent(new Event('input',{bubbles:true}))},n)
}
async function drag(node,x,y,dx,dy){
  const r=await node.boundingBox(),sx=r.x+r.width*x,sy=r.y+r.height*y
  await page.mouse.move(sx,sy);await page.mouse.down()
  await page.mouse.move(sx+dx,sy+dy,{steps:6});await page.mouse.up()
  await page.waitForTimeout(100)
}
const open=async(name='调色')=>{
  await page.locator('.modeStrip').getByText(name,{exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.ccPreset canvas')?.width!==168&&document.querySelector('.ccPreset canvas')?.height>1&&!document.querySelector('.ccTip'))
}
try{
  page.setDefaultTimeout(6500)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await page.evaluate(async url=>{
    const t=testStudio
    await t.openProject({...t.empty(),width:1280,height:720,fps:30,frames:128,title:'AFTER LIGHT'})
    const a=await t.makeAsset({name:'Quartz.png',url:url+'/tests/fixtures/Quartz.png',type:'image'})
    t.edit(p=>p.assets.push(a));t.addMedia(a,0);t.patch({showHandles:false});t.seek(8)
  },url)
  await open()
  for(const name of ['人像','动画','舞台','映射']){
    await click(name)
    assert.equal(await pane.locator('.ccPreset').count(),6)
  }
  await click('应用调色预设「蓝晒海报」')
  const blue=await render()
  await click('混色');await click('晚霞')
  assert.notEqual(await render(),blue)
  await click('输出蓝');await slider('红分量滑杆',38)
  await pane.getByRole('switch',{name:'混色保持亮度'}).click()
  await slider('映射强度滑杆',65)
  await slider('拖动渐变中点',38)
  await click('反转渐变')
  await shot('grade-mixer')
  await play(1100,700)
  await play(1520,918)
  await click('曲线')
  for(let i=0;i<5;i++){
    await pane.getByLabel('曲线类型').selectOption(String(i))
    await drag(pane.locator('.ccCurve'),.52,.5,6,-27)
    assert.equal(await pane.locator('.ccCurve circle').count(),3)
  }
  await pane.getByLabel('曲线类型').selectOption('3')
  await click('取样定位');await pane.locator('.ccFrames').click({position:{x:100,y:90}})
  assert.ok(await pane.locator('.ccCurve circle').count()>3)
  await pane.getByLabel('曲线类型').selectOption('1')
  await drag(pane.locator('.ccCurve circle').first(),.5,.5,0,31)
  const ends=await pane.locator('.ccCurve circle').evaluateAll(el=>[el[0],el.at(-1)].map(x=>x.getAttribute('cy')))
  assert.equal(ends[0],ends[1]);await shot('grade-relations')
  await click('局部')
  const choose=v=>pane.getByLabel('区域形状').selectOption(v)
  await choose('ellipse')
  await drag(pane.locator('.ccArea'),.50,.50,29,-6)
  await drag(pane.locator('.ccArea [data-handle=w]').last(),.5,.5,-56,0)
  await drag(pane.locator('.ccArea [data-handle=turn]'),.5,.5,58,26)
  await click('查看选区')
  const oval=await render()
  await click('反转区域');assert.notEqual(oval,await render())
  await click('反转区域')
  await choose('box');assert.notEqual(oval,await render())
  await choose('linear');assert.notEqual(oval,await render())
  await choose('ellipse');await click('返回画面')
  await shot('grade-area')
  await click('保存调色预设')
  await pane.getByLabel('调色预设名称').fill('Ink 51')
  await pane.getByRole('alertdialog').getByRole('button',{name:'保存',exact:true}).click()
  await click('应用调色')
  const l=await state(),g=l.grade
  assert.equal(g.mapMix,65);assert.equal(g.mapMid,62);assert.equal(g.channels[2][0],38);assert.ok(g.keepLuma)
  assert.ok(g.winX>50&&g.winW<62&&g.winY<50&&g.winTurn>5,JSON.stringify([g.winX,g.winY,g.winW,g.winTurn]))
  assert.equal(g.windowMode,'ellipse');assert.ok(g.relations.every(row=>row.length>=3))
  await open()
  await click('重置全部调色');await click('我的')
  await click('应用调色预设「Ink 51」')
  await click('应用调色')
  assert.deepEqual((await state()).grade,g)
  await page.evaluate(()=>testStudio.selectLanguage('en'))
  await page.waitForTimeout(150)
  await page.evaluate(()=>testStudio.modal('grade'))
  await pane.waitFor()
  await click('Mixer')
  await play(1280,760);await shot('grade-en')
  await play(980,660)
  await click('Local');await play(1100,704)
  assert.equal(await pane.locator('.ccArea').count(),1)
  assert.deepEqual(errors,[])
  console.log('48 looks: mixer, gradient reverse, five curves, red wrap, sample point, three regions, drag, rotation, mask, preset reload and EN OK')
}catch(e){await shot('grade-ui-error');console.log(errors.slice(0,2));throw e}finally{await close()}

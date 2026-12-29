import {launch} from './browser.mjs'
import assert from 'node:assert/strict'

const {page,url,errors,close}=await launch(undefined,{width:1560,height:939})
const plot=page.locator('.curvePlot').first()
const center=async loc=>{const r=await loc.boundingBox();return [r.x+r.width/2,r.y+r.height/2]}
const byName=(name,where=page)=>where.getByRole('button',{name,exact:true})
const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
const input=()=>plot.locator('.armKnob[data-end="in"]').nth(1)
const speed=()=>page.evaluate(()=>{
  const t=testStudio,k=t.selected().k.rz
  return t.speedAt(k[3],k[4],0,1,60)
})
const reset=async()=>{await page.keyboard.press('Control+z');await settle()}
const move=async(x,y)=>{await page.mouse.move(x,y);await settle()}
const press=async loc=>{const [x,y]=await center(loc);await page.mouse.move(x,y);await page.mouse.down();return [x,y]}
try{
  page.setDefaultTimeout(7500)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await page.evaluate(async()=>{
    const t=testStudio,p={...t.empty(),width:300,height:300,fps:60,frames:720}
    const l=t.layer(p,'shape',0,{name:'Rotation',w:100,h:66})
    for(const [f,v] of [[5,-315],[68,-315],[77,-90],[121,0],[179,-90],[232,0]])t.key(l,'rz',f,v,[.42,0,.58,1])
    for(let f=240;f<710;f+=2)t.key(l,'rz',f,(f%8)*2,[.42,0,.58,1])
    p.layers=[l]
    await t.openProject(JSON.stringify(p))
    t.patch({selected:l.id,frame:121,tlZoom:3,graph:'speed',graphAxis:0,graphProp:'rz',snap:true,keySelection:[179,121].map(f=>({id:l.id,prop:'rz',f}))})
  })
  await input().waitFor();await settle()
  assert.ok(await page.evaluate(()=>testStudio.selected().k.rz.length)>200)
  assert.equal(Math.abs(await speed()),0)
  const [x,y]=await press(input())
  const zero=await plot.locator('.gridZero').first().boundingBox().catch(()=>null)
  const h=await plot.boundingBox()
  console.log('dense input',x,y,'zero',zero,'plot',h)
  await move(x-28,y)
  assert.equal(Math.abs(await speed()),0,'horizontal influence never jumps from 0 to -93.1')
  const readings=[]
  for(let dy=1;dy<=14;dy++){
    await move(x-28,y+dy)
    readings.push(await speed())
  }
  const base=-90*60/58
  assert.ok(readings.some(n=>Math.abs(n-base)<.01),'linear slope is available '+readings)
  assert.ok(readings.at(-1)<base-50,'does not latch to -93.1 for many pixels '+readings)
  await move(x-13,y)
  assert.equal(Math.abs(await speed()),0)
  assert.equal(await plot.locator('.snapRead').getAttribute('data-snap'),'flat')
  await move(x-20,y-7)
  assert.ok(await speed()>50)
  await page.keyboard.down('Shift');await move(x-22,y-9)
  assert.equal(Math.abs(await speed()),0)
  await page.keyboard.up('Shift')
  await page.mouse.up()
  assert.equal(await plot.locator('.snapRead').isVisible(),false)
  await reset()
  const [x2,y2]=await press(input())
  await page.keyboard.down('Alt');await move(x2-3,y2+3)
  const small=await speed()
  assert.ok(small<-.1&&small>base,'Alt permits subpixel adjustment, got '+small)
  await page.keyboard.up('Alt');await page.mouse.up();await reset()
  await page.keyboard.press('Shift+s');await settle()
  assert.equal(await page.evaluate(()=>testStudio.get().snap),false)
  const [x3,y3]=await press(input())
  await move(x3-23,y3+Math.max(1,readings.findIndex(n=>Math.abs(n-base)<.01)+1))
  assert.equal(await plot.locator('.snapRead').isVisible(),false)
  assert.ok(Math.abs(await speed()-base)>.001)
  await page.mouse.up();await reset()
  await byName('复制选中曲线').click()
  assert.equal(await byName('粘贴到选中曲线').isEnabled(),true)
  await byName('将选中曲线存为预设').click()
  const name=page.getByLabel('曲线预设名称')
  await name.fill('Dense 60');await name.press('Enter')
  await byName('Dense 60').waitFor()
  await byName('关闭自定义曲线').click()
  await byName('曲线预设').click()
  await byName('Dense 60').waitFor()
  await byName('关闭自定义曲线').click()
  await page.evaluate(()=>testStudio.patch({inspect:'曲线',keySelection:[]}))
  const before=await page.locator('.curveEditor .segments').innerText()
  await byName('复制当前段曲线').click()
  assert.equal(await page.locator('.curveEditor .segments').innerText(),before)
  await byName('粘贴到当前段').click()
  assert.equal(await page.locator('.curveEditor .segments').innerText(),before)
  await byName('打开曲线预设').click()
  assert.equal(await page.locator('.curveEditor .segments').innerText(),before)
  await byName('Dense 60').waitFor()
  await byName('关闭自定义曲线').click()
  for(const [width,height] of [[1560,939],[1280,800],[1100,782]]){
    await page.setViewportSize({width,height});await settle()
    const overflow=await page.locator('.tlTools,.graphSwitch,.curveTools,.curveTools button,.graphSwitch button').evaluateAll(els=>els.filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.textContent,e.scrollWidth,e.clientWidth]))
    console.log(width,'overflow',overflow)
    assert.deepEqual(overflow,[])
    if(width===1560)await page.screenshot({path:'build/layer-tripo/curves.png'})
  }
  console.log('Dense signed speed in deg/s over 14 px',readings.map(n=>+n.toFixed(1)))
  assert.deepEqual(errors,[])
}catch(e){await page.screenshot({path:'build/dense-curve-failure.png'});throw e}finally{await close()}

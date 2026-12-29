import {launch} from './browser.mjs'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const dir='build/32/guide/'
fs.mkdirSync(dir,{recursive:true})
const {page,errors,close}=await launch(undefined,{width:1460,height:910})
const target=pathToFileURL((process.argv[2]||'docs')+'/3.2-Guide.html')
const external=[]
page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))external.push(r.url())})
try{
  page.setDefaultTimeout(4200)
  await page.context().setOffline(true)
  await page.goto(target.href)
  const at=s=>page.locator(s),read=s=>at(s).innerText()
  const capture=name=>page.screenshot({path:dir+name+'.png',fullPage:true,animations:'disabled'})
  const picture=async()=>at('#image').evaluate(async img=>{await img.decode();return img.naturalWidth})
  assert.deepEqual(errors,[])
  assert.equal(await at('nav button').count(),6)
  assert.deepEqual(await at('#views button').allTextContents(),['轨道','速度曲线','手持'])
  await picture()
  const zh=await at('#image').getAttribute('src')
  await capture('rail')
  await at('#language').click()
  await picture()
  assert.ok((await at('#image').getAttribute('src'))!==zh)
  await at('#language').click()
  await at('#zoom').click()
  await capture('rail-zoom')
  await at('#zoom').click()
  await page.keyboard.press('ArrowRight')
  assert.ok(await at('#lab').isVisible())
  assert.equal(await read('#lensNumber'),'37 mm')
  await capture('controller')
  await at('#turn').press('End')
  assert.equal(await read('#angle'),'135°')
  assert.equal(await read('#lensNumber'),'37 mm')
  assert.match(await at('#rig').getAttribute('transform'),/135/)
  const fov=await at('#fov').getAttribute('d')
  await at('#pulse').press('Home')
  assert.notEqual(await at('#fov').getAttribute('d'),fov)
  assert.equal(await read('#angle'),'135°')
  assert.equal(await read('#lensNumber'),'33 mm')
  await at('#pulse').press('ArrowRight')
  assert.equal(await read('#power'),'0.5%')
  await at('#pulse').press('End')
  assert.deepEqual(await at('#lab dd').allTextContents(),['41 mm','23 px','22%','100%'])
  await at('#language').click()
  assert.equal(await at('html').getAttribute('lang'),'en')
  assert.equal(await read('#angle'),'135°')
  await capture('controller-en')
  await at('#views button').last().click()
  await picture()
  await at('#stage').press('Enter')
  await capture('value')
  assert.equal(await at('#zoom').getAttribute('aria-pressed'),'true')
  await page.keyboard.press('Escape')
  assert.equal(await at('#zoom').getAttribute('aria-pressed'),'false')
  await at('#next').click()
  assert.match(await read('#title'),/orbit/)
  for(const width of [1460,970,760,390,320]){
    await page.setViewportSize({width,height:800})
    let count=0
    for(const [i,btn] of (await at('nav button').all()).entries()){
      await btn.click()
      assert.equal(await btn.getAttribute('aria-current'),'step')
      for(const [j,b] of (await at('#views button').all()).entries()){
        await b.click()
        const lab=await at('#lab').isVisible()
        if(!lab){
          assert.ok(await picture()>=1280)
          count++
        }
        const description=await read('#caption')
        assert.ok(description.length>10&&!/[\u4e00-\u9fff]/.test(await read('main')),description)
        assert.match(await b.textContent(),/^[A-Za-z]/)
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
          [...document.querySelectorAll('button,#lab,.labControls')].every(el=>el.scrollWidth<=el.clientWidth+1)),'overflow '+width+' '+i+' '+j)
        if(lab&&width===390)await capture('small')
        if(i===3&&j===2&&width===970)await capture('template')
      }
    }
    assert.equal(count,17)
  }
  await page.reload()
  await picture()
  assert.equal(await at('html').getAttribute('lang'),'zh-CN')
  assert.match(await read('#title'),/立绘/)
  assert.equal(new URL(page.url()).hash,'#figure')
  await at('#views button').last().click()
  await picture()
  await page.setViewportSize({width:1480,height:940})
  await capture('character')
  await page.goto(target.href+'#controller')
  await page.reload()
  assert.ok(await at('#lab').isVisible())
  const count=await page.evaluate(async()=>{
    const imgs=Object.values(photos)
    for(const {url,width,height} of imgs){
      const img=new Image()
      img.src=url
      await img.decode()
      if(img.naturalWidth!==width||img.naturalHeight!==height)throw Error('Inconsistent image')
    }
    return imgs.length
  })
  assert.equal(count,34)
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
  console.log('PASS offline guide, 6 chapters, 34 photos, independent controls, 5 widths, 2 languages, deep links')
}finally{await close()}

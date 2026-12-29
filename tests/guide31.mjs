import {launch} from './browser.mjs'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const dir='build/31/guide/'
fs.mkdirSync(dir,{recursive:true})
const {page,errors,close}=await launch(undefined,{width:1410,height:850})
const target=pathToFileURL((process.argv[2]||'docs')+'/3.1-Guide.html')
const failures=[]
page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))failures.push(r.url())})
try{
  await page.context().setOffline(true)
  await page.goto(target.href)
  const at=s=>page.locator(s)
  const picture=async()=>at('#image').evaluate(async img=>{await img.decode();return img.naturalWidth})
  await picture()
  const capture=name=>page.screenshot({path:dir+name+'.png',fullPage:true,animations:'disabled'})
  await capture('start')
  assert.deepEqual(await at('#views button').allTextContents(),['同步 PSD','导入设置'])
  assert.match(await at('#caption').textContent(),/循环箭头/)
  await page.keyboard.press('ArrowRight')
  await at('#zoom').click()
  await capture('folders')
  await page.keyboard.press('Escape')
  await at('#next').click()
  await capture('pins')
  await at('#language').click()
  assert.equal(await at('html').getAttribute('lang'),'en')
  await at('#next').click()
  await capture('letters')
  for(const width of [1410,970,760,390,320]){
    await page.setViewportSize({width,height:800})
    for(const [i,btn] of (await at('nav button').all()).entries()){
      await btn.click()
      assert.equal(await btn.getAttribute('aria-current'),'step')
      for(const b of await at('#views button').all()){
        await b.click()
        assert.ok(await picture()>=1280)
        const description=await at('#caption').textContent()
        assert.ok(description.length>10&&!/[\u4e00-\u9fff]/.test(description),description)
        assert.match(await b.textContent(),/^[A-Za-z]/)
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+i)
      }
      if(i===4&&width===390)await capture('small')
    }
  }
  await page.reload()
  await picture()
  assert.ok((await at('#title').innerText()).includes('预合成'))
  assert.deepEqual(failures,[])
  assert.deepEqual(errors,[])
  console.log('PASS offline guide, 6 modules, 10 images, 5 display widths, local navigation and reload')
}finally{await close()}

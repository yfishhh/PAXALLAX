import assert from 'node:assert/strict'
import {launch} from './browser.mjs'
const {page,url,errors,close}=await launch(undefined,{width:1280,height:768})
const modal=page.locator('dialog.sourcePicker')
try{
  page.setDefaultTimeout(7500)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await page.evaluate(async()=>{
    const t=testStudio
    await t.openProject({...t.empty(),width:512,height:288})
    const artCanvas=document.createElement('canvas')
    artCanvas.width=32;artCanvas.height=18
    const list=Array.from({length:2501},(_,i)=>t.registerArt({
      id:'asset-'+i,name:'Card '+String(i).padStart(4,'0')+' · '+'A'.repeat(96),basis:'grid',artCanvas
    }))
    t.edit(p=>{p.assets=list})
    t.addMedia(list[0])
    t.selectLanguage('en')
  })
  const change=page.locator('.inspector .layerSource button')
  await change.click()
  await modal.waitFor()
  const query=modal.getByRole('combobox'),choice=modal.locator('[aria-selected=true]')
  await query.focus()
  const options=modal.getByRole('option')
  assert.equal(await options.first().getAttribute('aria-setsize'),'2500')
  assert.ok(await options.count()<=15)
  await query.press('ArrowUp')
  await choice.waitFor()
  assert.equal(await choice.getAttribute('aria-posinset'),'2500')
  await query.press('PageUp')
  await choice.waitFor()
  assert.ok(Number(await choice.getAttribute('aria-posinset'))<2500)
  await query.fill('card 2137')
  assert.equal(await options.count(),1)
  await query.press('ArrowDown')
  await choice.waitFor()
  assert.ok(await choice.evaluate(el=>el.parentElement.parentElement.scrollTop===0))
  for(const [width,height] of [[1024,650],[870,575],[668,490],[420,445]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(180)
    const bounds=await modal.evaluate(d=>{
      const box=d.getBoundingClientRect()
      const ok=el=>{
        const r=el.getBoundingClientRect()
        return r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1
      }
      return {overflow:d.scrollWidth-d.clientWidth,hidden:[...d.querySelectorAll('button,input,.sourceOption')].filter(el=>!ok(el))
        .map(el=>[el.className,el.getBoundingClientRect().bottom-box.bottom]),body:[d.clientHeight,d.scrollHeight]}
    })
    if(width===420)await modal.screenshot({path:'build/source-narrow.png'})
    assert.ok(bounds.overflow<=1&&!bounds.hidden.length,'Dialog clipping at '+width+' × '+height+' '+JSON.stringify(bounds))
  }
  await query.press('Enter')
  await modal.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>testStudio.selected().asset),'asset-2137')
  await page.keyboard.press('Control+z')
  assert.equal(await page.evaluate(()=>testStudio.selected().asset),'asset-0')
  assert.deepEqual(errors,[])
  console.log('PASS 2500 candidates, bounded list, keyboard, long names, narrow English layouts and undo')
}finally{await close()}

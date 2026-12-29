import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const {page,url,errors,close}=await launch(undefined,{width:1490,height:880})
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const last=()=>page.evaluate(()=>{const l=testStudio.selected(),fx=l.fx.at(-1);return {id:fx.type,source:l[fx.id+'_8'],keys:l.k[fx.id+'_8']}})
const shot=async name=>{await page.mouse.move(30,35);await page.waitForTimeout(250);await page.screenshot({path:'build/layer-tripo/effect-'+name+'.png'})}
try{
  page.setDefaultTimeout(8000)
  fs.mkdirSync('build/layer-tripo',{recursive:true})
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await page.evaluate(async()=>{
    const t=testStudio
    await t.openProject({...t.empty(),width:1280,height:720,fps:24,frames:120,title:'NEUTRAL',markers:[0,27,38,55]})
    t.addLayer('text',{name:'Onset',text:'ONSET',size:192,fill:'#eeeeee',tracking:4})
    t.patch({tab:'特效',showHandles:false});t.seek(1)
  })
  await btn('新增').click()
  const subs=page.getByLabel('特效细分类',{exact:true})
  const tiles=page.locator('.fxProof canvas')
  assert.equal(await tiles.count(),24)
  for(const label of ['节拍驱动','衍射与散光','字形与轮廓','玻璃折射']){
    await subs.selectOption({label})
    await page.waitForFunction(()=>document.querySelectorAll('.fxProof canvas').length===8)
    await page.waitForFunction(()=>[...document.querySelectorAll('.fxProof canvas')].slice(0,2).every(el=>el.getContext('2d').getImageData(17,17,1,1).data[3]))
    assert.equal(await page.locator('.fxProof .fxVideoTag').count(),0)
    if(label==='字形与轮廓'){
      await btn('应用「双色包边」').click()
      assert.equal((await last()).id,'pxLetterInline')
      await shot('type')
    }
  }
  await subs.selectOption({label:'节拍驱动'})
  await btn('应用「低频推镜」').click()
  assert.equal((await last()).id,'pxBeatKick')
  const clock=page.getByLabel('节奏来源',{exact:true})
  await clock.selectOption('1')
  assert.equal((await last()).source,1)
  await clock.selectOption('2')
  await page.getByText('未找到对应标记，当前使用工程 BPM。',{exact:true}).waitFor()
  await clock.selectOption('1')
  await btn('添加节奏来源关键帧').click()
  assert.equal((await last()).keys[0].v,1)
  await shot('beat')
  await btn('新增').click()
  await page.getByLabel('搜索特效',{exact:true}).fill('Fresnel Plate')
  assert.equal(await page.locator('.fxProof b').first().innerText(),'菲涅尔波片')
  await page.evaluate(()=>testStudio.selectLanguage('en'))
  await page.setViewportSize({width:1060,height:670})
  await btn('New').click()
  await page.waitForTimeout(140)
  const labels=await page.locator('.fxSearchRow,.fxSearchRow button,.fxSubRow,.fxBrowse').evaluateAll(list=>list.filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>x.className))
  assert.deepEqual(labels,[])
  await shot('en')
  assert.deepEqual(errors,[])
  console.log('PV effects shelf: four families, cards, applying, sync choices, key and English OK')
}catch(e){await shot('failed');console.log(errors.slice(0,2));throw e}finally{await close()}

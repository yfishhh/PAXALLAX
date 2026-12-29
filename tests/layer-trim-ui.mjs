import assert from 'node:assert/strict'
import fs from 'node:fs'
import {launch} from './browser.mjs'
const {page,url,close,errors}=await launch(undefined,{width:1500,height:960})
const path='build/layer-trim/'
fs.mkdirSync(path,{recursive:true})
const row=id=>page.locator('[data-parent-target="'+id+'"]')
const label=id=>row(id).locator('.layerText')
const clip=id=>row(id).locator('.clip').first()
const edge=(id,side)=>clip(id).locator('.trim.'+side)
const settle=()=>page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))))
const keys=async chord=>{await page.keyboard.press(chord);await settle()}
const undo=()=>keys('Control+z')
const picture=name=>page.screenshot({path:path+name+'.png'})
const snapshot=()=>page.evaluate(()=>{
  const t=testStudio,s=t.get()
  return {selected:s.selected,ids:s.layerIds,spans:s.p.layers.map(l=>[l.start,l.end]),frame:s.frame,
    keep:s.p.layers.slice(0,4).map(({id,k,origin,fx})=>({id,k,origin,fx}))}
})
const open=async(n=4)=>{
  await page.evaluate(async n=>{
    const t=testStudio,p={...t.empty(),width:960,height:540,fps:30,frames:160,markers:[102]}
    p.layers=Array.from({length:n},(_,i)=>t.layer(p,'shape',10+5*(i%4),{
      id:'id'+i,name:'Layer '+i,locked:i===1,origin:10+5*(i%4),end:90+8*(i%4),
      fill:'#cdcdcd',x:185+186*(i%4),y:225,w:120,h:90,three:false
    }))
    t.key(p.layers[0],'opacity',12,35);t.key(p.layers[0],'opacity',71,88)
    await t.openProject(JSON.stringify(p))
    t.patch({selected:'id0',frame:55,beats:false,snap:false,inspect:'属性',showHandles:false})
  },n)
  await label('id0').waitFor()
  await settle()
}
const add=(id,mod='Control')=>label(id).click({modifiers:[mod]})
const drag=async(id,side,frames,opts={})=>{
  const r=await edge(id,side).boundingBox(),c=await clip(id).boundingBox()
  const [a,b]=(await snapshot()).spans[+id.slice(2)]
  const px=c.width/(b-a)
  const x=r.x+r.width/2,y=r.y+r.height/2
  if(opts.alt)await page.keyboard.down('Alt')
  await page.mouse.move(x,y);await page.mouse.down()
  await page.mouse.move(x+frames*px,y,{steps:8})
  await settle()
  if(opts.check)await opts.check(px)
  if(opts.back){await page.mouse.move(x,y,{steps:4});await settle()}
  await page.mouse.up()
  if(opts.alt)await page.keyboard.up('Alt')
  await settle()
  assert.equal(await page.locator('.trimReadout,.tlScroll[data-trim-edge]').count(),0)
}
const timing=async()=>{
  const head=page.locator('.groupTitle').filter({hasText:'图层时间'})
  if(await head.getAttribute('aria-expanded')!=='true')await head.click()
  await page.locator('.inspector .num[aria-label="持续帧数"]').scrollIntoViewIfNeeded()
}
const num=()=>page.locator('.inspector .num[aria-label="持续帧数"]')
const setDuration=async(v,k='Enter')=>{
  await num().click()
  await page.locator('input.num.editing').fill(String(v))
  await keys(k)
}
try{
  page.setDefaultTimeout(7000)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await open()
  await label('id0').click();await add('id2','Shift')
  const first=await snapshot(),ids=['id0','id1','id2']
  assert.deepEqual(first.ids,ids)
  // Grabbing an edge on a non-primary member must keep the entire group.
  await drag('id0','right',-12,{check:async()=>{
    assert.equal(await page.locator('.tlScroll').getAttribute('data-trim-edge'),'end')
    assert.match(await page.locator('.trimReadout').innerText(),/2 层\s*·\s*-12 帧/)
    await picture('edge')
  }})
  const out=await snapshot()
  assert.deepEqual(out.ids,ids)
  assert.deepEqual(out.spans,[[10,78],[15,98],[20,94],[25,114]])
  assert.deepEqual(out.keep,first.keep)
  await undo()
  assert.deepEqual((await snapshot()).spans,first.spans)
  assert.deepEqual((await snapshot()).ids,ids)
  await keys('Control+y')
  assert.deepEqual((await snapshot()).spans,out.spans)
  await undo()
  await drag('id2','left',14)
  assert.deepEqual((await snapshot()).spans,[[24,90],[15,98],[34,106],[25,114]])
  assert.deepEqual((await snapshot()).keep,first.keep)
  await drag('id0','left',-36,{check:async()=>assert.match(await page.locator('.trimReadout').innerText(),/已到边界/)})
  assert.deepEqual((await snapshot()).spans,[[0,90],[15,98],[10,106],[25,114]])
  await undo()
  assert.equal((await snapshot()).spans[0][0],24)
  await undo()
  // Holding the edge without moving it does not collapse the group.
  await edge('id2','right').click()
  assert.deepEqual((await snapshot()).ids,ids)
  await drag('id2','right',-92)
  assert.deepEqual((await snapshot()).spans,[[10,11],[15,98],[20,27],[25,114]])
  await drag('id0','right',5)
  assert.deepEqual((await snapshot()).spans,[[10,16],[15,98],[20,32],[25,114]])
  await undo();await undo()
  assert.deepEqual((await snapshot()).spans,first.spans)
  await page.evaluate(()=>testStudio.patch({snap:true}))
  await drag('id0','right',-3.5)
  assert.deepEqual((await snapshot()).spans,[[10,86],[15,98],[20,102],[25,114]])
  await undo()
  await drag('id0','right',-3.4,{alt:true})
  assert.deepEqual((await snapshot()).spans,[[10,87],[15,98],[20,103],[25,114]])
  await undo()
  await drag('id0','right',6,{back:true})
  assert.deepEqual((await snapshot()).spans,first.spans)
  await keys('Alt+BracketLeft')
  assert.deepEqual((await snapshot()).spans,[[55,90],[15,98],[55,106],[25,114]])
  await undo()
  await keys('Alt+BracketRight')
  assert.deepEqual((await snapshot()).spans,[[10,56],[15,98],[20,56],[25,114]])
  await undo()
  await timing()
  assert.ok((await num().innerText()).includes('—'))
  await picture('inspector')
  await setDuration(12,'Escape')
  assert.deepEqual((await snapshot()).spans,first.spans)
  await num().click();await page.locator('input.num.editing').blur();await settle()
  assert.deepEqual((await snapshot()).spans,first.spans)
  await setDuration(80)
  assert.deepEqual((await snapshot()).spans,[[10,90],[15,98],[20,100],[25,114]])
  assert.ok((await num().innerText()).includes('80'))
  await undo()
  await setDuration(6000)
  assert.deepEqual((await snapshot()).spans,[[10,150],[15,98],[20,160],[25,114]])
  await undo()
  await page.locator('.inspector button').getByText('设为入点',{exact:true}).click()
  assert.deepEqual((await snapshot()).spans,[[55,90],[15,98],[55,106],[25,114]])
  await undo()
  await page.locator('.inspector button').getByText('设为出点',{exact:true}).click()
  assert.deepEqual((await snapshot()).spans,[[10,56],[15,98],[20,56],[25,114]])
  await undo()
  await drag('id3','left',4)
  assert.deepEqual((await snapshot()).ids,['id3'])
  assert.deepEqual((await snapshot()).spans,[[10,90],[15,98],[20,106],[29,114]])
  await undo()
  // With a locked primary the timing controls must still target its editable peers.
  await label('id0').click();await add('id2');await add('id1')
  assert.equal((await snapshot()).selected,'id1')
  await timing()
  assert.ok(await page.getByRole('button',{name:'图层开始帧',exact:true}).isDisabled())
  assert.ok(await num().isEnabled())
  assert.match(await page.locator('.trimInfo').innerText(),/140\s*帧/)
  await setDuration(32)
  assert.deepEqual((await snapshot()).spans,[[10,42],[15,98],[20,52],[25,114]])
  await undo()
  await keys('Alt+BracketRight')
  assert.deepEqual((await snapshot()).spans,[[10,56],[15,98],[20,56],[25,114]])
  await undo()
  await add('id2')
  await timing()
  assert.match(await num().innerText(),/80/)
  await setDuration(20)
  assert.deepEqual((await snapshot()).spans,[[10,30],[15,98],[20,106],[25,114]])
  await undo()
  // A short edge at the composition limit must remain inside the clipped lane.
  for(const side of ['left','right']){
    await open()
    await page.evaluate(side=>{
      const t=testStudio
      t.edit(p=>{
        const l=p.layers[0]
        l.start=side==='left'?0:p.frames-3;l.end=l.start+3
      })
    },side)
    await label('id0').click();await add('id2');await settle()
    assert.ok(await edge('id0',side).evaluate(el=>{
      const r=el.getBoundingClientRect()
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el
    }))
    await drag('id0',side,side==='left'?1:-1)
    const one=await snapshot()
    assert.deepEqual(one.spans[0],side==='left'?[1,3]:[157,159])
    assert.deepEqual(one.spans[2],side==='left'?[21,106]:[20,105])
    await undo()
  }
  await open(220)
  await page.evaluate(()=>testStudio.patch({selected:'id2',layerIds:['id2','id140','id219'],layerAnchor:'id2'}))
  await settle()
  assert.equal(await row('id219').count(),0)
  await drag('id2','right',-7)
  const far=await snapshot()
  assert.equal(far.spans[140][1],83);assert.equal(far.spans[219][1],107)
  assert.equal(far.spans[141][1],98)
  await undo()
  assert.equal((await snapshot()).spans[219][1],114)
  await page.evaluate(()=>testStudio.selectLanguage('en'))
  await page.setViewportSize({width:1120,height:740})
  const sec=page.locator('.groupTitle').filter({hasText:'Layer timing'})
  if(await sec.getAttribute('aria-expanded')!=='true')await sec.click()
  await page.getByRole('button',{name:'Duration in frames',exact:true}).scrollIntoViewIfNeeded()
  await page.waitForTimeout(180)
  await picture('english')
  assert.equal(await page.locator('.trimInfo').evaluate(n=>n.scrollWidth<=n.clientWidth+1),true)
  assert.equal(await page.locator('.trimInfo').evaluate(n=>/[\u4e00-\u9fff]/.test(n.innerText)),false)
  assert.deepEqual(errors,[])
  console.log('PASS drag any selected in/out point, limits, snapping, locks, short clips, undo/redo, shortcuts, duration, offscreen rows and English')
}catch(e){
  await picture('failure')
  console.error(JSON.stringify(await snapshot().then(x=>({...x,spans:x.spans.slice(0,5),keep:null})).catch(()=>null)),errors.slice(0,2))
  throw e
}finally{await close()}

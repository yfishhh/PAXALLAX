import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const {page,url,errors,close}=await launch(undefined,{width:1540,height:960})
const dir='build/layer-trim/'
fs.mkdirSync(dir,{recursive:true})
const button=name=>page.getByRole('button',{name,exact:true}).first()
const tool=page.locator('.createTools [data-tool=null]')
const label=id=>page.locator('[data-parent-target="'+id+'"] .layerText')
const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
const key=async chord=>{await page.keyboard.press(chord);await settle()}
const undo=()=>key('Control+z')
const read=()=>page.evaluate(()=>{
  const t=testStudio,s=t.get()
  return {frame:s.frame,selected:s.selected,ids:s.layerIds,hidden:s.handlesHidden,show:s.showHandles,
    layers:s.p.layers.map(({id,type,parent,three,bind,x,y,z,start,end,origin,k,locked})=>({id,type,parent,three,bind,x,y,z,start,end,origin,k,locked})),
    trail:s.trail.length,main:s.doc.layers.map(l=>l.id),inspect:s.inspect,tool:s.tool}
})
const open=async(three=false,frame=47)=>{
  await page.evaluate(async ({three,frame})=>{
    const t=testStudio,p={...t.empty(),width:960,height:540,fps:30,frames:160}
    const a=t.layer(p,'shape',12,{id:'hero',name:'Hero',three,start:23,end:90,x:390,y:226,z:-75,ax:-50,ay:25,w:160,h:100,fill:'#999999'})
    t.key(a,'position',23,[260,240,-80]);t.key(a,'position',71,[480,300,-20])
    p.layers=[t.layer(p,'shape',0,{id:'other',name:'Other',x:655,y:320,w:100,h:75}),a,
      t.layer(p,'text',0,{id:'locked',text:'Locked',locked:true,hidden:true}),t.layer(p,'adjust',0,{id:'adjust'})]
    await t.openProject(JSON.stringify(p))
    t.patch({frame,selected:'other',showHandles:false,handlesHidden:true,auto:false,tool:'select',snap:false})
  },{three,frame})
  await label('hero').waitFor()
  await label('hero').click();await settle()
}
const nullCheck=async(three,xyz,frame=47)=>{
  const s=await read()
  assert.equal(s.layers.length,5)
  const [other,n,child]=s.layers
  assert.equal(other.id,'other')
  assert.equal(n.type,'null')
  assert.equal(s.selected,n.id)
  assert.deepEqual(s.ids,[n.id])
  assert.equal(child.id,'hero')
  assert.equal(child.parent,n.id)
  assert.equal(n.parent,'')
  assert.equal(s.frame,frame)
  assert.equal(s.inspect,'属性')
  assert.equal(s.tool,'select')
  assert.equal(s.hidden,false)
  assert.equal(s.show,true)
  assert.deepEqual([n.three,n.start,n.end,n.origin],[three,23,90,23])
  assert.deepEqual([n.x,n.y,n.z].map(Math.round),xyz)
  assert.deepEqual(child.k.position.map(q=>q.f),[23,71])
  return n
}
try{
  page.setDefaultTimeout(5200)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await open()
  const before=await read()
  assert.ok((await tool.getAttribute('title')).includes('Alt'))
  await tool.click();await settle()
  const n=await nullCheck(false,[370,270,0])
  await undo()
  assert.deepEqual((await read()).layers,before.layers)
  assert.equal((await read()).selected,'hero')
  await key('Control+y')
  assert.equal((await nullCheck(false,[370,270,0])).id,n.id)
  await label('hero').click()
  assert.equal(await page.getByLabel('父级图层',{exact:true}).inputValue(),n.id)
  await tool.click();await settle()
  const again=await read()
  assert.equal(again.layers[2].parent,n.id)
  assert.equal(again.layers[3].parent,again.layers[2].id)
  await undo()
  assert.equal((await read()).layers[2].parent,n.id)
  console.log('2D toolbar, selection, keyframes, undo / redo and insertion under existing parent OK')

  await open(true)
  await key('Shift+A')
  await page.getByLabel('搜索组件').fill('空对象')
  await page.getByRole('menuitem',{name:'空对象',exact:true}).click();await settle()
  const rig=await nullCheck(true,[370,270,-50])
  await page.mouse.move(3,3)
  await page.screenshot({path:dir+'parent-3d.png'})
  await page.locator('button.num[aria-label="位置 X"]').first().click()
  await page.locator('input.num.editing').fill('448')
  await key('Enter')
  const x=await page.evaluate(()=>{const t=testStudio,s=t.get();return t.sceneAt(s.p,s.frame).world('hero')[12]})
  assert.ok(Math.abs(x-448)<.01)
  await undo();await undo()
  assert.equal((await read()).layers.some(l=>l.id===rig.id),false)
  await tool.click({modifiers:['Alt']});await settle()
  const manual=await read()
  assert.equal(manual.layers[0].type,'null')
  assert.deepEqual([manual.layers[0].start,manual.layers[0].end,manual.layers[0].three],[47,160,false])
  assert.equal(manual.layers[2].parent,'')
  console.log('3D component palette, position follows parent and Alt-click override OK')

  await open(true,131)
  await key('Control+,');await button('按键绑定').click()
  await page.getByLabel('搜索按键绑定').fill('新建空对象')
  await button('绑定新建空对象').click()
  await key('Control+Shift+j');await button('完成').click()
  await key('Control+Shift+j')
  await nullCheck(true,[480,300,-20],131)
  await undo()
  for(const mode of ['locked','adjust','multi','none']){
    if(mode==='multi'){await label('hero').click();await label('other').click({modifiers:['Control']})}
    else if(mode==='none')await page.evaluate(()=>testStudio.select(null))
    else await label(mode).click()
    await settle()
    const old=await read()
    if(mode==='multi')assert.equal(old.ids.length,2)
    if(['adjust','locked'].includes(mode))assert.equal(old.selected,mode)
    await tool.click();await settle()
    const after=await read()
    assert.deepEqual(after.layers.slice(1),old.layers,mode)
    assert.equal(after.layers[0].type,'null')
    assert.equal(after.layers[0].parent,'')
    assert.equal(after.layers[0].start,131)
    await undo()
  }
  console.log('Custom shortcut, off-span anchor and standalone fallbacks OK')
  await open(true,0)
  await key('Control+Shift+c');await button('创建预合成').click()
  const outer=await read()
  const comp=outer.layers.find(l=>l.type==='comp')
  await label(comp.id).dblclick()
  await page.locator('.compPath b').first().waitFor()
  const nested=await read(),item=nested.layers[0]
  await label(item.id).click()
  await tool.click();await settle()
  const result=await read(),[control,child]=result.layers
  assert.equal(result.trail,1)
  assert.deepEqual(result.main,outer.main)
  assert.deepEqual([control.type,control.start,control.end,control.three,child.parent],['null',item.start,item.end,item.three,control.id])
  await undo()
  assert.deepEqual((await read()).layers,nested.layers)
  assert.deepEqual(errors,[])
  console.log('Nested composition scope and undo OK')
}catch(e){
  await page.screenshot({path:dir+'parent-error.png'})
  throw e
}finally{await close()}

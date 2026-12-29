import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
const {page,url,errors,close}=await launch(undefined,{width:1500,height:950})
const row=id=>page.locator('[data-parent-target="'+id+'"]')
const label=id=>row(id).locator('.layerText')
const clip=id=>row(id).locator('.clip').first()
const center=async(el,u=.5,v=.5)=>{const r=await el.boundingBox();return [r.x+r.width*u,r.y+r.height*v]}
const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
async function drag([x,y],dx,dy,intermediate){
  await page.mouse.move(x,y);await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:10});await settle()
  if(intermediate)await intermediate()
  await page.mouse.up();await settle()
}
const read=()=>page.evaluate(()=>{
  const t=testStudio,s=t.get()
  return {ids:[...s.layerIds].sort(),selected:s.selected,order:s.p.layers.map(l=>l.id),frame:s.frame,
    ...Object.fromEntries(s.p.layers.map(l=>[l.id,{x:l.x,y:l.y,z:l.z,k:l.k,start:l.start,end:l.end,origin:l.origin}]))}
})
const undo=async()=>{await page.keyboard.press('Control+z');await settle()}
async function open(three=false){
  await page.evaluate(async three=>{
    const t=testStudio,p={...t.empty(),width:1000,height:600,fps:30,frames:160}
    p.layers=['a','b','c','d'].map((id,i)=>t.layer(p,'shape',0,{
      id,name:'Group '+id,w:120,h:112,x:165+i*225,y:270,fill:'#dddddd',locked:id==='b',
      three,start:6+6*i,end:105+i*8,origin:6+6*i
    }))
    t.key(p.layers[0],'opacity',18,35);t.key(p.layers[0],'opacity',49,80)
    await t.openProject(JSON.stringify(p))
    t.patch({frame:40,snap:false,beats:false,auto:false,showHandles:true,handlesHidden:false,tool:'select',selected:'d'})
  },three)
  await label('d').waitFor();await settle()
}
const add=id=>label(id).click({modifiers:['Control']})
try{
  page.setDefaultTimeout(5500)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await open()
  await label('a').click();await add('b');await add('c')
  const start=await read(),ids=['a','b','c']
  assert.deepEqual(start.ids,ids)
  const px=(await clip('a').boundingBox()).width/(start.a.end-start.a.start)
  await drag(await center(clip('a')),px*12,3)
  let moved=await read()
  assert.deepEqual(moved.ids,ids,'grabbing a non-primary clip keeps the selection')
  for(const id of ['a','c'])for(const field of ['start','end','origin'])assert.equal(moved[id][field],start[id][field]+12,id+field)
  assert.deepEqual(moved.a.k.opacity.map(k=>k.f),[30,61])
  assert.deepEqual(moved.b,start.b)
  assert.deepEqual(moved.d,start.d)
  await undo()
  assert.deepEqual((await read()).a,start.a)
  assert.deepEqual((await read()).c,start.c)
  await page.keyboard.press('Control+y');await settle()
  assert.deepEqual((await read()).a,moved.a)
  await undo()
  await drag(await center(clip('c')),-120,0)
  const edge=await read()
  assert.equal(edge.a.start,0)
  assert.equal(edge.c.start,start.c.start-start.a.start)
  await undo()
  const from=await center(label('a')),to=await center(label('d'),.5,.96)
  await drag(from,3,to[1]-from[1]+4,async()=>{
    assert.equal(await page.locator('.layerDropLine').getAttribute('data-count'),'2')
  })
  const sorted=await read()
  assert.deepEqual(sorted.order,['b','d','a','c'])
  assert.deepEqual(sorted.ids,ids)
  await undo()
  assert.deepEqual((await read()).order,start.order)
  const canvas=page.locator('#composition')
  await canvas.waitFor()
  const at=(x,y)=>center(canvas,x/1000,y/600)
  const size=await canvas.boundingBox(),dx=68*size.width/1000,dy=39*size.height/600
  await drag(await at(165,270),dx,dy)
  const shifted=await read()
  assert.deepEqual(shifted.ids,ids)
  for(const id of ['a','c']){
    assert.ok(Math.abs(shifted[id].x-start[id].x-68)<2.5,JSON.stringify(shifted))
    assert.ok(Math.abs(shifted[id].y-start[id].y-39)<2.5)
  }
  assert.deepEqual(shifted.b,start.b)
  assert.deepEqual(shifted.d,start.d)
  await undo()
  await page.mouse.click(...await at(165,270));await settle()
  assert.deepEqual((await read()).ids,['a'])
  await page.keyboard.down('Control');await page.mouse.click(...await at(615,270));await page.keyboard.up('Control');await settle()
  assert.deepEqual((await read()).ids,['a','c'])
  assert.equal(await page.locator('.peerBounds [data-peer="a"]').count(),1)
  await drag(await at(165,270),-dx,-dy)
  assert.ok(Math.abs((await read()).c.x-start.c.x+68)<2.5)
  await undo()
  await open(true);await label('a').click();await add('c')
  const before3=await read()
  const axis=k=>page.locator('[data-position-axis="'+k+'"]').first()
  await axis('X').waitFor()
  await drag(await center(axis('X')),30,0)
  const after3=await read()
  assert.ok(after3.c.x>before3.c.x+1)
  assert.ok(Math.abs((after3.a.x-before3.a.x)-(after3.c.x-before3.c.x))<.001)
  assert.deepEqual(after3.b,before3.b)
  assert.deepEqual(after3.d,before3.d)
  await undo()
  await drag(await center(axis('Z')),-28,23)
  const depth=await read()
  assert.ok(Math.abs(depth.a.z-before3.a.z)>1)
  assert.equal(depth.c.z,depth.a.z)
  await undo()
  assert.deepEqual((await read()).a,before3.a)
  assert.deepEqual(errors,[])
  console.log('Grouped clip offsets, range clamp, order, locks, Ctrl picks, canvas, 3D X/Z and undo/redo OK')
}catch(e){await page.screenshot({path:'build/layer-move-failure.png'});throw e}finally{await close()}

import {runner} from './pv32.mjs'
import assert from 'node:assert/strict'
import {empty,layer} from '../src/project.mjs'
import {addLink} from '../src/links.mjs'
import {railTiming} from '../src/cine.mjs'
import {attachPath} from '../src/path-flow.mjs'
const p={...empty(),title:'Lunar phases',width:960,height:540,fps:30,frames:120}
const camera=layer(p,'camera',0,{name:'Cam 01',dof:true,nodeMode:'two',rail:{points:[{p:[-130,25,25]},{p:[45,85,-60]},{p:[260,-20,50]}]}})
railTiming(camera,0,118)
const lens=layer(p,'camera',0,{name:'Cam 02'})
const guide=layer(p,'shape',0,{name:'Path',shape:'ellipse',w:550,h:320,hollow:true,stroke:2})
const star=layer(p,'shape',0,{name:'Eclipse',shape:'star',three:true,w:240,h:200})
const moon=layer(p,'text',0,{text:'MOONLIT  OVERSHADOW',size:24})
const field=layer(p,'particles',0,{name:'Swarm',count:160})
const ctl=layer(p,'null',0,{name:'Control',controls:[{name:'Flow',prop:'ctl_first'},{name:'Focus',prop:'ctl_second'}],ctl_first:80,ctl_second:42})
attachPath(moon,guide,'glyph',[moon.x,moon.y,0])
moon.pathFollow.fit=true;moon.followNormal=-20
camera.focusTarget=star.id
p.layers=[ctl,camera,lens,moon,guide,star,field]
for(const [l,prop] of [[camera,'travel'],[field,'count'],[moon,'followNormal']])addLink(l,ctl.id,'ctl_first',prop)
addLink(moon,ctl.id,'ctl_second','tracking')
await runner('locale32',async({page,pick,find,home,shot,press,upload,select,wait})=>{
  const validate=async(selector,name)=>{
    await wait()
    const issues=await page.locator(selector).evaluateAll(els=>{
      const errors=[]
      if(!els.length)errors.push('Missing section')
      for(const el of els){
        const root=el.getBoundingClientRect()
        if(root.width<=0)continue
        if(root.x<-.5||root.right>innerWidth+1)errors.push('Out of window '+root.right+' / '+innerWidth)
        for(const node of [el,...el.querySelectorAll('*')]){
          if(node.closest('[translate="no"],input,textarea,option')||!node.offsetWidth)continue
          const own=[...node.childNodes].filter(c=>c.nodeType===3).map(t=>t.textContent).join(' ')
          const text=[own,node.title,node.getAttribute('aria-label'),node.getAttribute('placeholder')].join(' ')
          if(/[\u4e00-\u9fff]/.test(text))errors.push('English '+text)
          if(node.matches('.p32Parts,fieldset,.p32Bar,button,summary,.modalBody,.row,.modalFoot,.p32Shot')&&node.scrollWidth>node.clientWidth+3&&!node.querySelector('.p32Ellipsis'))errors.push('Overflow '+node.className+' '+node.innerText?.slice(0,48)+' '+node.scrollWidth+'/'+node.clientWidth)
        }
      }
      return errors
    })
    await shot(name)
    if(issues.length)faults.push([name,issues.slice(0,8)])
  }
  const faults=[]
  await page.addInitScript(()=>localStorage.setItem('paxallax.language','en'))
  await page.goto(home)
  await upload(pick('Open project'),{name:'Motion.pvx',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))})
  await find('#composition').waitFor()
  await select(camera.id)
  await press('F1');await pick('New in 3.2').click()
  await validate('.guideRows','help');await press('Escape')
  await select(camera.id);await pick('Edit rail').click()
  const bar=await find('.p32RailBar').evaluate(el=>[el.clientWidth,el.scrollWidth,...[...el.querySelectorAll('button')].map(b=>b.scrollWidth-b.clientWidth)])
  assert.ok(bar[1]<=bar[0]+1&&bar.slice(2).every(x=>x<3),'Rail toolbar '+bar)
  await pick('Fit camera rail').click()
  await wait()
  assert.equal(await page.locator('.railOverlay [data-knot]').count(),3)
  assert.ok(await page.locator('.railOverlay').first().evaluate(svg=>{
    const box=svg.getBoundingClientRect()
    return [...svg.querySelectorAll('[data-knot]')].every(el=>{const a=el.getBoundingClientRect();return a.x>box.x&&a.right<box.right&&a.y>box.y&&a.bottom<box.bottom})
  }))
  await validate('.inspectorScroll .p32','camera');await press('Escape')
  await select(ctl.id)
  await find('.p32Binding summary').click()
  await find('.p32Add summary').click()
  await validate('.inspectorScroll .p32','linked')
  await select(moon.id)
  await pick('Linked properties').click()
  await validate('.inspectorScroll .p32','target')
  assert.equal(await find('[data-linked-value=followNormal]').innerText(),'-12')
  const second=page.locator('.p32LinkSource').last()
  await second.click();await wait()
  assert.equal(await find('input[aria-label="Slider name"]').inputValue(),'Focus')
  await select(moon.id);await pick('Motion').click()
  await validate('.inspectorScroll .p32','path')
  await pick('Props').click();await select(star.id)
  await validate('.inspectorScroll .p32','vector')
  await press('Control+m')
  await find('[aria-label="Export format"]').selectOption('pngseq')
  await validate('dialog','export')
  await press('Escape')
  await page.locator('.libraryModes button').filter({hasText:'Presets'}).first().click()
  await pick('Shot templates').click()
  await validate('dialog','empty')
  await pick('Save shot').click()
  await validate('dialog','save')
  await pick('Save template').click()
  await find('.p32Shot').waitFor()
  await validate('dialog','list')
  await find('.p32Shot button').click()
  await validate('dialog','slots')
  await page.setViewportSize({width:360,height:640})
  await validate('dialog','small')
  assert.deepEqual(faults,[])
},{width:1050,height:690})

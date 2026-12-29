// Synthetic guide scene only. Never registered as a sample or a user preset.
import assert from 'node:assert/strict'
import {runner} from './pv32.mjs'
import {empty,layer,key,normalize,setParent,sceneAt} from '../src/project.mjs'
import {addLink} from '../src/links.mjs'
import {attachPath} from '../src/path-flow.mjs'
import {railTiming,switchCamera} from '../src/cine.mjs'
import {shapePaths} from '../src/shape-style.mjs'
import {matchMorph} from '../src/vector-ops.mjs'
import {addFx} from '../src/catalog.mjs'
const p={...empty(),width:1280,height:720,fps:30,frames:120,bpm:120,title:'ODYSSEY'}
const make=(type,v={})=>{const l=layer(p,type,0,v);p.layers.push(l);return l}
const ctl=make('null',{name:'Orbit',three:true,controls:[{name:'Pulse',prop:'ctl_pulse',enabled:true}],ctl_pulse:0})
const cam=make('camera',{name:'01 · Drift',nodeMode:'two',dof:true,aperture:12,handheld:4,breathing:3,focusOffset:15,
  rail:{enabled:true,orient:'manual',points:[{p:[-210,15,-320]},{p:[-70,92,-100]},{p:[110,45,35]},{p:[285,-70,210]}]}})
const tight=make('camera',{name:'02 · Close',nodeMode:'two',focal:58,handheld:5})
setParent(p,cam,ctl.id,0)
railTiming(cam,0,92);switchCamera(p,70,tight.id);switchCamera(p,105,cam.id)
key(ctl,'ctl_pulse',0,0);key(ctl,'ctl_pulse',45,100);key(ctl,'ctl_pulse',110,15)
key(ctl,'ry',0,0);key(ctl,'ry',110,9)
const text=make('text',{text:'ODYSSEY',size:132,tracking:17,fill:'#f3f2ed',three:true,weight:800})
const line=make('text',{text:'A   S T U D Y   I N   M O T I O N         /         0 3',size:13,tracking:2,fill:'#d9d8d5',y:469,three:true})
const path=make('shape',{shape:'ellipse',w:545,h:545,stroke:2,hollow:true,outline:'#a3a3a3',name:'Contour',hidden:true})
const letters=make('text',{text:'PAXALLAX   /   ORBITAL   SYSTEM   /   PAXALLAX   /   ORBITAL   SYSTEM   /   ',size:13,fill:'#cbcbc7'})
attachPath(letters,path,'glyph',[letters.x,letters.y,0],3);letters.pathFollow.fit=true
const guide=make('shape',{name:'Guide',shape:'ellipse',w:605,h:605,hollow:true,stroke:1.4,outline:'#626260',three:true,z:40})
const dust=make('particles',{name:'Arc',count:180,particleSize:4.5,pTwinkle:20,pSizeVar:40,three:true,spreadZ:42,particle:'spark',wind:0,flow:0})
attachPath(dust,guide,'emit',[dust.x,dust.y,0]);Object.assign(dust.pathFollow,{depth:true,fit:true})
const morph=make('shape',{name:'Lens',shape:'ellipse',w:440,h:440,hollow:true,stroke:2,outline:'#c6c6c4',three:true,z:62,rz:18})
const dest=layer(p,'shape',0,{shape:'star',sides:6,innerRadius:63,w:450,h:450})
morph.morph=matchMorph(shapePaths(morph),shapePaths(dest))
morph.morphAmount=0;key(morph,'morphAmount',0,0);key(morph,'morphAmount',50,100)
for(let i=0;i<9;i++)make('shape',{name:'Halo '+(i+1),shape:'ellipse',three:true,w:490,h:480-i*40,hollow:true,stroke:1.2,outline:'#666664',rz:18+i*8,z:92+i*5,opacity:75})
make('particles',{name:'Field',count:320,particleSize:2,pTwinkle:10,pSizeVar:65,three:true,spreadZ:780,opacity:60})
cam.target=cam.focusTarget=tight.target=morph.id
const bind=(l,prop,a,b)=>{
  assert.ok(addLink(l,ctl.id,'ctl_pulse',prop))
  Object.assign(l.links.at(-1),{mode:'set',curve:'smooth',a,b})
}
bind(cam,'focal',33,41);bind(text,'tracking',9,23);bind(letters,'followProgress',0,22)
bind(dust,'pDensity',35,100)
addFx(line,'exposure')
const english=process.argv[3]==='en'
await runner(english?'workflow-en':'workflow',async({open,save,select,pick:button,find:locate,press,page,wait,shot})=>{
  const terms={'受控属性':'Linked properties','编辑轨道':'Edit rail','结束轨道编辑':'Finish editing the rail','手持与震动':'Handheld and shake','速度曲线':'Speed graph','动效':'Motion','分布方式':'Distribution','属性':'Props','预设':'Presets','镜头模板':'Shot templates','保存镜头':'Save shot','模板名称':'Template name','保存模板':'Save template','模板时间适配':'Template timing','插入镜头':'Insert shot'}
  const translate=s=>english?s.replace(/[\u4e00-\u9fff]+/g,k=>terms[k]||k):s
  const pick=s=>button(translate(s)),find=s=>locate(translate(s))
  await open(p)
  await select(ctl.id)
  for(let i=0;i<3;i++)await press('Shift+ArrowRight')
  await find('.p32LinkSummary').waitFor()
  assert.match(await find('.p32LinkSummary').innerText(),/4/)
  assert.match(await find('.parentHint').innerText(),/1/)
  await shot('rig')
  await find('[data-binding=focal] summary').click()
  await shot('lens')
  await select(cam.id)
  await pick('受控属性').click()
  const result=find('[data-linked-value="focal"]')
  const lensAt=f=>String(Math.round(sceneAt(p,f).map.get(cam.id).focal*100)/100)
  assert.equal(await result.innerText(),lensAt(30))
  assert.match(await find('.p32LinkSource b').innerText(),/39\.91\s*mm/i)
  await shot('linked')
  await press('ArrowRight')
  assert.equal(await result.innerText(),lensAt(31))
  await press('ArrowLeft');await pick('受控属性').click()
  await pick('编辑轨道').click()
  await find('.railOverlay [data-knot="2"] rect').click()
  await wait();await shot('flight')
  await pick('结束轨道编辑').click()
  await find('.p32 summary:has-text("手持与震动")').click()
  await shot('camera')
  await pick('速度曲线').click()
  await wait();await shot('graph')
  await open(p)
  await select(letters.id);await pick('动效').click()
  await find('[data-parameter=followNormal]').waitFor()
  await shot('letters')
  await select(dust.id)
  if(!await find('[aria-label="分布方式"]').count())await pick('动效').click()
  await shot('emitter')
  await pick('属性').click();await select(morph.id)
  for(let i=0;i<3;i++)await press('Shift+ArrowRight')
  await shot('morph')
  await page.locator('.libraryModes button').filter({hasText:translate('预设')}).first().click()
  await pick('镜头模板').click();await pick('保存镜头').click()
  await find('[aria-label="模板名称"]').fill('ODYSSEY   /   01')
  await shot('capture')
  await pick('保存模板').click()
  await find('.p32Shot').waitFor()
  await shot('library')
  await find('.p32Shot button').click()
  await find('[aria-label="模板时间适配"]').selectOption('beats')
  await find('.p32Slots textarea').fill('PHASE')
  await shot('slots')
  await pick('插入镜头').click()
  await find('.modal.shotLibrary32').waitFor({state:'hidden'})
  const doc=normalize(await save()),wrapper=doc.layers[0]
  assert.equal(wrapper.type,'comp')
  assert.equal(wrapper.end-wrapper.start,60)
  const inner=doc.comps[wrapper.compId]
  assert.equal(inner.layers.find(l=>l.id===text.id).text,'PHASE')
  assert.equal(inner.cameraCuts.length,2)
  assert.ok(inner.layers.find(l=>l.id===line.id).fx.length)
  assert.equal(sceneAt({...inner,assets:doc.assets,comps:doc.comps},72).camera.name,tight.name)
  await press('Control+z')
  assert.equal((await save()).layers.length,p.layers.length)
},{width:1580,height:960,english})

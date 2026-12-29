import {runner} from './pv31.mjs'
import assert from 'node:assert/strict'
import {empty,layer} from '../src/project.mjs'
const p={...empty(),width:960,height:540,fps:30,frames:180,title:'Letters'}
p.layers=[layer(p,'text',0,{id:'type1',text:'星 河 入 梦',size:110,tracking:9})]
await runner('letters',async({open,pick,save,find,wait,page,shot,press})=>{
  const row=prop=>find('[data-letter-key="'+prop+'"]')
  const field=async(s,v)=>{await s.click();await find('input.num.editing').fill(String(v));await press('Enter')}
  await open(p)
  await pick('逐字动画').click()
  await find('[data-letter="2"]').click()
  await row('pos').click()
  await row('tint').click()
  await press('Shift+ArrowRight')
  await field(pick('单字位置 Y'),-60)
  await find('input[aria-label=单字颜色]').evaluate(el=>{
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
    set.call(el,'#e69186');el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await wait()
  await shot('edit')
  const doc=await save(),t=doc.layers[0],token=t.letterIds[2]
  assert.equal(doc.layers.length,1)
  assert.deepEqual(t.k[token+'_pos'].map(k=>k.v),[[0,0],[0,-60]])
  assert.deepEqual(t.k[token+'_tint'].at(-1).v,[230,145,134])
  await find('textarea.copy').fill('看星 河 入 梦')
  await press('Tab')
  assert.equal((await save()).layers[0].letterIds[3],token)
  await press('Control+z')
  await find('[data-letter="0"]').click()
  await find('[data-letter="4"]').click({modifiers:['Shift']})
  await find('details.v31Fold summary').click()
  await pick('从当前帧生成').click()
  await wait()
  const data=await save(),l=data.layers[0]
  assert.equal(Object.keys(l.letterIds).length,5)
  assert.equal(l.k[l.letterIds[4]+'_alpha'][0].f,18)
  await open(data)
  await pick('逐字动画').click()
  await find('[data-letter="2"]').click()
  await press('Shift+ArrowRight')
  await wait()
  assert.equal((await save()).layers[0].letterIds[2],token)
  await press('u')
  await find('[data-property="'+token+'_pos"]').waitFor({state:'attached'})
  await shot('tracks')
})

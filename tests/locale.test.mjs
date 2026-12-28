import test from 'node:test'
import assert from 'node:assert/strict'
import {enText,searchLabel,uiLanguage,tr,setUiLanguage} from '../src/locale/i18n.mjs'
import {empty,layer} from '../src/project.mjs'
import {uiElement,literal} from '../src/locale/element.mjs'
import english from '../src/locale/en.json' with {type:'json'}
test('UI languages are allowlisted and English covers the shipped UI inventory',()=>{
  assert.ok(Object.keys(english).length>6500)
  for(const [zh,en] of Object.entries(english)){
    assert.ok(en.trim()&&!/[\u3400-\u9fff]/.test(en),zh)
    assert.equal(enText(zh),en)
  }
  assert.equal(uiLanguage(),'zh-CN')
  assert.equal(setUiLanguage('other'),false)
  assert.equal(tr('偏好设置'),'偏好设置')
  assert.equal(setUiLanguage('en',false),true)
  assert.equal(tr('偏好设置'),'Preferences')
  assert.equal(setUiLanguage('fr'),false)
  assert.equal(uiLanguage(),'en')
  assert.equal(setUiLanguage('zh-CN',false),true)
})
test('English dynamic labels preserve author identifiers and display translated terms',()=>{
  assert.equal(enText('第 74 帧'),'Frame 74')
  assert.equal(enText('删除方案「位置」'),'Delete layout “位置”')
  assert.equal(enText('已添加「动作慢放」到 保存「位置」.mp4'),'Added “Slow motion” to 保存「位置」.mp4')
  assert.equal(enText('请在效果面板调整已添加的「动作慢放」'),'Edit “Slow motion” in Effects.')
  assert.equal(enText('请先选中视频图层，再应用「动作慢放」'),'Select a video layer before applying “Slow motion”.')
  assert.equal(enText('已保存「保存」的恢复副本。重新载入后可从主页恢复。'),'Saved a recovery copy of “保存”. Restore it from Home after reloading.')
  assert.equal(enText('D:/保存/位置.mp4'),'D:/保存/位置.mp4')
  assert.equal(enText('绑定图层起点移至当前帧'),'Assign Move layer start here')
  assert.ok(!/[\u3400-\u9fff]/.test(enText('全段　空格平移　方括号调笔刷　I 吸色')))
  assert.ok(searchLabel('深层辉光','GLOW'))
  assert.ok(searchLabel('深层辉光','辉光'))
  assert.ok(!searchLabel('深层辉光','saturation'))
})
test('Host localization never changes option values, editable user content or serialized project data',()=>{
  const p=empty()
  p.title='保存'
  p.layers.push(layer(p,'text',0,{text:'位置'}))
  const before=JSON.stringify(p)
  try{
    setUiLanguage('en',false)
    assert.equal(uiElement('option',null,'保存').props.value,'保存')
    assert.equal(uiElement('option',null,'保存').props.children,'Save')
    assert.equal(uiElement('option',{value:'k'},'保存').props.value,'k')
    assert.equal(uiElement('input',{value:'保存',placeholder:'位置'}).props.value,'保存')
    assert.equal(uiElement('input',{value:'保存',placeholder:'位置'}).props.placeholder,'Position')
    assert.equal(uiElement('textarea',null,'位置').props.children,'位置')
    assert.equal(uiElement('div',{translate:'no',title:'保存'},'位置').props.children,'位置')
    assert.equal(uiElement('div',{contentEditable:true},'位置').props.children,'位置')
    assert.equal(uiElement('b',null,literal('位置')).props.children.props.children,'位置')
    assert.equal(empty().title,'Untitled composition')
    assert.equal(layer(p,'text',0,{text:'位置'}).name,'位置')
    assert.equal(layer(p,'text').anim,'none')
    assert.equal(layer(p,'text').out,'none')
    assert.equal(JSON.stringify(p),before)
  }finally{setUiLanguage('zh-CN',false)}
})


test('Slow-motion help names the controls as they appear in Preferences and Preview cache',()=>{
  const hint=enText('大视频先备好后续 5 帧。连续优先下，慢放会按渲染速度临时预读最多 8 秒，设为 1 秒时不扩展。可点「立即播放」提前开始。')
  assert.ok(hint.includes(enText('连续优先')))
  const guide=enText('蓝线标记连续就绪的预览帧。默认向前预读 3 秒，平滑起播可为慢放临时增加预读。点左上角 PAXALLAX → 预览缓存，可调整预读和容量。')
  for(const key of ['向前预读','平滑起播','缓存上限','预览缓存'])assert.ok(guide.includes(enText(key)))
  assert.notEqual(enText('动态模糊'),enText('运动模糊'))
  assert.ok(searchLabel('动态模糊','motion blur'))
})

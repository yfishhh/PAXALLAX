import {test} from 'node:test'
import assert from 'node:assert/strict'
import {commands,defaults,currentKeys,bindingTip,commandFor,eventKey,helpBinding,keyError,loadKeys,setKeys} from '../src/keymap.mjs'
const fake=(data,fn)=>{
  const prop=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  let raw=data
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>raw,setItem:(key,v)=>raw=v},configurable:true})
    fn(()=>raw)
  }finally{
    setKeys(defaults)
    if(prop)Object.defineProperty(globalThis,'localStorage',prop)
    else delete globalThis.localStorage
  }
}
test('all composition commands may be individually assigned and restored',()=>{
  fake('',raw=>{
    for(const c of commands){
      const map={...defaults,[c.id]:'Ctrl+Alt+Shift+F8'}
      setKeys(map)
      const e={ctrlKey:true,altKey:true,shiftKey:true,key:'F8',code:'F8'}
      assert.equal(commandFor(e),c.id)
      assert.equal(commandFor(e,true),undefined)
      assert.equal(loadKeys()[c.id],map[c.id])
      assert.deepEqual(Object.keys(JSON.parse(raw())),[c.id])
    }
    setKeys(defaults)
    assert.deepEqual(loadKeys(),defaults)
    assert.deepEqual(JSON.parse(raw()),{})
    assert.throws(()=>setKeys({...defaults,play:'Ctrl+S'}),/重复/)
    assert.throws(()=>setKeys({...defaults,save:'F1'}),/无效/)
  })
})
test('conflict swaps show up in tooltips and compound help labels, and removed keys stay removed',()=>{
  fake('{"redo":"Ctrl+Z","undo":"Ctrl+Z"}',()=>{
    assert.deepEqual(loadKeys(),defaults)
    setKeys({...defaults,prev:'ArrowRight',next:'ArrowLeft',undo:'Ctrl+Y',redo:'Ctrl+Z',save:'',nest:'F6',remove:''})
    assert.equal(bindingTip('预合成 (Ctrl+Shift+C)'),'预合成 (F6)')
    assert.equal(bindingTip('保存 (Ctrl+S)'),'保存')
    assert.equal(bindingTip('测试 (constructor)'),'测试 (constructor)')
    assert.equal(helpBinding('空格 / ← →'),'空格 / → / ←')
    assert.equal(helpBinding('Ctrl + Z / Y'),'Ctrl+Y / Ctrl+Z')
    assert.equal(commandFor({key:'Backspace'}),undefined)
    assert.equal(commandFor({key:'z',code:'KeyZ',ctrlKey:true,shiftKey:true}),undefined)
    assert.equal(currentKeys().save,'')
  })
})
test('IME composition and system chords cannot be mistaken for layer hotkeys',()=>{
  assert.equal(eventKey({key:'?',code:'Slash'}),'Shift+/')
  assert.equal(eventKey({key:'？'}),'Shift+/')
  assert.equal(eventKey({key:'/',code:'Slash'}),'/')
  assert.equal(eventKey({key:'，',code:'Comma',ctrlKey:true}),'Ctrl+,')
  assert.equal(eventKey({key:'！',code:'Digit1',shiftKey:true}),'Shift+1')
  assert.equal(eventKey({key:'Process',code:'KeyM',keyCode:229}),'')
  assert.equal(commandFor({key:'g',code:'KeyG',isComposing:true}),undefined)
  assert.equal(commandFor({key:'g',code:'KeyG',metaKey:true}),undefined)
  assert.equal(commandFor({key:' ',code:'Space'}),'play')
  for(const key of ['F1','F5','Ctrl+,','Alt+F4','Ctrl+Alt+Delete','Ctrl+W'])assert.ok(keyError(key))
})


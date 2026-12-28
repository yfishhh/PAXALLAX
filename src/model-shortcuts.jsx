import React from 'react'
import {Keyboard} from 'lucide-react'
import {modal} from './state.mjs'
import {Button} from './ui.jsx'
import {modelTip} from './model-keymap.mjs'

export function ModelShortcutButton(){
  return <Button className="modelKeyLink" size={15} icon={Keyboard} tip="修改建模按键" title={modelTip('shortcuts')}
    onClick={()=>modal('prefs',{keys:true})}>按键</Button>
}

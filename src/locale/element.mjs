import React from 'react'
import {tr,uiLanguage} from './i18n.mjs'

const create=React.createElement
const attrs=['title','aria-label','aria-description','aria-valuetext','placeholder','alt','data-tooltip']
const memo=Symbol.for('react.memo')
function content(s){
  if(typeof s==='string')return tr(s)
  if(!Array.isArray(s))return s
  let result
  for(let i=0;i<s.length;i++){
    const v=content(s[i])
    if(v!==s[i]){result??=s.slice();result[i]=v}
  }
  return result||s
}

// Values, action names, keys, refs and form state are never localized. The
// original JSX component still receives the same internal props in both modes.
export function uiElement(type,props){
  if(uiLanguage()!=='en')return create.apply(null,arguments)
  if(type?.$$typeof===memo&&typeof type.type==='function'){
    const args=Array.from(arguments)
    args[1]={...props,uiLanguage:'en'}
    return create.apply(null,args)
  }
  if(typeof type!=='string'&&type!==React.Fragment||props?.translate==='no')
    return create.apply(null,arguments)
  let args
  if(props)for(const key of attrs){
    const s=props[key]
    if(typeof s!=='string')continue
    const output=tr(s)
    if(output!==s){
      if(!args){args=Array.from(arguments);args[1]={...props}}
      args[1][key]=output
    }
  }
  if(type!=='textarea'&&!props?.contentEditable)for(let i=2;i<arguments.length;i++){
    const s=arguments[i]
    let v=content(s)
    if(i>2&&arguments[i-1]===1&&typeof v==='string'&&/^\s*frames\b/.test(v))v=v.replace('frames','frame')
    if(v!==s){
      args??=Array.from(arguments)
      args[i]=v
      if(type==='option'&&props?.value==null&&typeof s==='string')args[1]={...args[1],value:s}
    }
  }
  return create.apply(null,args||arguments)
}

// Use a fragment for interpolated user data next to translated copy. A
// fragment has no layout or style and React handles escaping its text.
export const literal=value=>create(React.Fragment,null,value)

const short={
  '合成':'Comp','建模':'Model','调色':'Color','深度图':'Depth','跟踪':'Track','曲线':'Curves',
  '属性':'Props','动效':'Motion','蒙版':'Mask','预设素材':'Built-in','我的素材':'Mine','音效':'Sounds',
  '导入歌词':'Lyrics','歌曲字幕':'Captions','录制配音':'Voice','组件':'Add',
  '调整层':'Adjust','调整图层':'Adjust','混合模式':'Blend'
}
// Only for narrow controls. Keep the full term in the accessible name.
export const compactLabel=key=>typeof key==='string'&&uiLanguage()==='en'&&Object.hasOwn(short,key)?short[key]:key

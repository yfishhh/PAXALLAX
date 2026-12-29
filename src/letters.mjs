import {checkDetail,removeDetail} from './detail-tracks.mjs'
import {key,value,setValue,toggleKey} from './keyframes.mjs'
import {clamp} from './math.mjs'

const splitter=new Intl.Segmenter('zh',{granularity:'grapheme'})
export const letterList=text=>text.slice(0,3000).split('\n').flatMap(line=>Array.from(splitter.segment(line),g=>g.segment))
export const letterLabels={pos:'位置',turn:'旋转',zoom:'缩放',alpha:'不透明度',soft:'模糊',tint:'颜色'}
const fields=Object.keys(letterLabels)
const identity={pos:[0,0],turn:0,zoom:100,alpha:100,soft:0}
export const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)||0)
export const hex=v=>'#'+v.map(c=>clamp(Math.round(c),0,255).toString(16).padStart(2,'0')).join('')
export function validateLetters(l){
  if(l.letterIds==null)return
  const ids=new Set()
  if(l.type!=='text'||typeof l.letterIds!=='object'||Array.isArray(l.letterIds))throw Error('逐字动画数据有误')
  for(const [k,token] of Object.entries(l.letterIds)){
    if(!/^(0|[1-9]\d{0,3})$/.test(k)||+k>=3000||typeof token!=='string'||!/^gc[a-z0-9]{4,30}$/.test(token)||ids.has(token))throw Error('逐字动画编号有误')
    ids.add(token)
    checkDetail(l,token,fields)
  }
}
// A long title can expose thousands of tracks. Build labels in one pass,
// not one full grapheme split and ID scan per visible property.
const nameIndex=new WeakMap()
export function letterName(l,prop){
  const ids=l.letterIds
  if(!ids)return
  const [token,field]=prop.split('_')
  let table=nameIndex.get(ids)
  if(!table||table.text!==l.text||ids[table.reverse.get(token)]!==token){
    table={text:l.text,chars:letterList(l.text),reverse:new Map(Object.entries(ids).map(([i,t])=>[t,+i]))}
    nameIndex.set(ids,table)
  }
  const index=table.reverse.get(token)
  if(index==null)return
  return (index+1)+'「'+(table.chars[index]||' ')+'」 · '+letterLabels[field]
}
export function remapLetters(l,text){
  if(!l.letterIds||l.text===text)return
  const a=letterList(l.text),b=letterList(text),next={}
  let start=0,end=0
  while(start<a.length&&a[start]===b[start])start++
  while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++
  for(const [index,t] of Object.entries(l.letterIds)){
    const i=+index
    if(i<start)next[i]=t
    else if(i>=a.length-end)next[i+b.length-a.length]=t
    else if(i<b.length-end)next[i]=t
    else removeDetail(l,t,fields)
  }
  l.letterIds=next
}
function ensure(l,index,field,create){
  const t=(l.letterIds??={})[index]??=('gc'+create())
  const prop=t+'_'+field
  l[prop]??=field==='tint'?rgb(l.fill):field==='pos'?[0,0]:identity[field]
  return prop
}
export function letterValue(l,i,field,f){
  const token=l.letterIds?.[i],prop=token+'_'+field
  return token&&l[prop]!=null?value(l,prop,f):field==='tint'?rgb(l.fill):identity[field]
}
export function changeLetters(l,indices,field,frame,auto,create,input,axis){
  for(const index of indices){
    const prop=ensure(l,index,field,create)
    const v=axis==null?input:value(l,prop,frame).map((x,i)=>i===axis?input:x)
    setValue(l,prop,frame,Array.isArray(v)?v.slice():v,auto)
  }
}
export function toggleLetters(l,indices,field,f,create){
  const props=indices.map(i=>ensure(l,i,field,create))
  const at=prop=>!!l.k[prop]?.some(k=>k.f===f)
  const remove=props.every(at)
  for(const prop of props)if(remove||!at(prop))toggleKey(l,prop,f)
}
export function clearLetters(l,indices){
  for(const i of indices)if(l.letterIds?.[i]){
    removeDetail(l,l.letterIds[i],fields)
    delete l.letterIds[i]
  }
  if(!Object.keys(l.letterIds||{}).length)delete l.letterIds
}
export function letterTimes(l,indices){
  let first=Infinity,last=-Infinity
  const tracks=[]
  for(const i of indices)for(const f of fields){
    const keys=l.k[l.letterIds?.[i]+'_'+f]
    if(!keys?.length)continue
    tracks.push(keys)
    first=Math.min(first,keys[0].f)
    last=Math.max(last,keys.at(-1).f)
  }
  return {first,last,tracks}
}
export function cascade(l,indices,f,step,span,style,create){
  const end=f+(indices.length-1)*step+span
  if(f<l.start||end>=l.end)return false
  indices.forEach((index,i)=>{
    const start=f+i*step
    const enter=(field,v)=>{
      const prop=ensure(l,index,field,create)
      const finish=value(l,prop,start+span)
      const from=typeof v==='function'?v(finish):v
      key(l,prop,start,from);key(l,prop,start+span,finish)
    }
    enter('alpha',0)
    if(style==='lift')enter('pos',([x,y])=>[x,y+l.size*.8])
    if(style==='turn'){enter('turn',n=>n-75);enter('zoom',n=>n*.25)}
    if(style==='focus')enter('soft',n=>n+Math.min(48,l.size*.23))
    if(style==='cut')enter('zoom',n=>n*1.65)
  })
  return true
}
export function letterSurface(l){
  const values=[],edits={}
  let x=0,y=0
  for(const [index,t] of Object.entries(l.letterIds)){
    const pos=l[t+'_pos']||[0,0],turn=l[t+'_turn']||0,zoom=clamp(l[t+'_zoom']??100,0,2000)*.01,
      alpha=clamp(l[t+'_alpha']??100,0,100)*.01,soft=clamp(l[t+'_soft']||0,0,100),tint=l[t+'_tint']
    edits[index]={pos,turn,zoom,alpha,soft,tint:tint&&hex(tint)}
    values.push(index,pos,turn,zoom,alpha,soft,tint)
    const extra=3*soft+Math.max(0,zoom-1)*l.size*.85
    x=Math.max(x,Math.abs(pos[0])+extra);y=Math.max(y,Math.abs(pos[1])+extra)
  }
  return {x,y,edits,values}
}

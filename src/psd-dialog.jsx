import React,{useState} from 'react'
import {Drop,Row} from './ui.jsx'
export function PsdDialog({m,Foot}){
  const [mode,set]=useState('layers'),[size,scale]=useState('fit')
  const confirm=()=>m.respond({merged:mode==='flat',scaleMode:size})
  return <div className="v31 psdDialog">
    <p className="psdFile" translate="no">{m.name}</p>
    <Row title="导入方式"><Drop tip="PSD 导入方式" options={{layers:'分层与文件夹',flat:'合并图'}} value={mode} onChange={set}/></Row>
    <Row title="大小"><Drop tip="PSD 画面大小" options={{fit:'适配画面，不放大',actual:'原始像素'}} value={size} onChange={scale}/></Row>
    <p className="hint">{mode==='layers'?'文字和智能对象按像素导入。需要保留图层样式和调整层外观时，请选合并图。':'读取 PSD 中保存的合并图，源文件需启用最大兼容性。'}</p>
    <Foot label={mode==='layers'?'分层导入':'导入合并图'} action={confirm}/>
  </div>
}

import React from 'react'
import {Copy,ClipboardPaste,BookmarkPlus,Library} from 'lucide-react'
import {Button} from './ui.jsx'
import {patch} from './state.mjs'
import {copyCurve,pasteCurve,openSelectedCurve,useCurves} from './curve-actions.mjs'

// The inspector edits the displayed segment. Graph commands use the entire marquee.
export function CurveTools({segment}){
  const {clipboard}=useCurves()
  const run=fn=>()=>{
    if(segment)patch({keySelection:[segment[1],segment[0]],graphProp:segment[0].prop})
    fn()
  }
  return <div className={'curveTools'+(segment?' forSegment':'')} role="group" aria-label={segment?'当前段曲线':'选中曲线'}>
    <Button icon={Copy} size={14} tip={segment?'复制当前段曲线':'复制选中曲线'} command={segment?undefined:'copyCurve'} onClick={run(copyCurve)}><span>复制曲线</span></Button>
    <Button icon={ClipboardPaste} size={14} tip={segment?'粘贴到当前段':'粘贴到选中曲线'} command={segment?undefined:'pasteCurve'} disabled={!clipboard} onClick={run(pasteCurve)}><span>粘贴曲线</span></Button>
    {segment?<Button icon={Library} size={14} tip="打开曲线预设" command="curvePanel" onClick={run(()=>openSelectedCurve())}><span>曲线预设</span></Button>:
      <Button icon={BookmarkPlus} size={14} tip="将选中曲线存为预设" onClick={run(()=>openSelectedCurve(true))}><span>存为预设</span></Button>}
  </div>
}

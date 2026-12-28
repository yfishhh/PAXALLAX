import React from 'react'
import {FlipHorizontal,FlipVertical,RotateCcw,RotateCw,Maximize,Expand,Focus,Scan,MoveHorizontal,MoveVertical,Proportions} from 'lucide-react'
import {mediaAction} from './state.mjs'

const commands=[
  ['mirrorX','水平镜像',FlipHorizontal,'左右反转，保留时间和缩放动画'],
  ['mirrorY','垂直翻转',FlipVertical,'上下反转，保留时间和缩放动画'],
  ['ccw','左转 90°',RotateCcw,'逆时针旋转 90°'],
  ['cw','右转 90°',RotateCw,'顺时针旋转 90°'],
  ['contain','适配画面',Maximize,'等比缩放并居中，显示完整素材'],
  ['cover','填满画面',Expand,'等比缩放并居中，画面边缘可能被裁切'],
  ['width','适配宽度',MoveHorizontal,'等比缩放到合成宽度并居中'],
  ['height','适配高度',MoveVertical,'等比缩放到合成高度并居中'],
  ['native','原始大小',Scan,'将缩放设为 100% 并居中'],
  ['center','画面居中',Focus,'保持当前缩放，将图层中心移至合成中心'],
  ['stretch','拉伸铺满',Proportions,'独立缩放 X、Y，可能改变素材比例']
]
export function FrameButtons({l,asset,inspector=false}){
  return <div className="mediaFrameButtons" role="group" aria-label="画面变换">
    {commands.map(([id,text,I,tip])=>{
      if(!inspector&&id==='stretch')return null
      const mirror=id.startsWith('mirror'),on=!!l?.[id]
      return <button type="button" key={id} title={tip} data-frame-action={id} aria-pressed={mirror?on:undefined}
        onClick={()=>mediaAction(id,l?.id??null,asset)}><I size={15} aria-hidden="true"/>{text}</button>
    })}
  </div>
}

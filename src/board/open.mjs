import {get,selected,modal,toast} from '../state.mjs'
import {editable} from './data.mjs'

export function openBoard(mode='draw',forceBlank=false){
  const s=get(),l=selected(s),onMedia=!forceBlank&&editable(l)
  if(onMedia&&l?.locked)return toast('请解锁图层后再编辑。')
  if(mode==='cut'&&(!onMedia||l.board?.blank))return toast('请先选中一张图片或一个视频图层。')
  modal('board',{mode,layerId:onMedia?l.id:null})
}


// Source changes are per layer. Capture its identity so a delayed import
// cannot replace a different source after a selection or project change.
export const sourceTarget=({id,type,asset,compId})=>({id,type,asset,compId})
export function replacementKinds(l){
  switch(l?.type){
    case 'image':return ['image','video']
    case 'video':return l.remapOn||l.k?.timeRemap||l.expr?.timeRemap?['video']:['video','image']
    case 'comp':return ['comp']
    case 'audio':return ['audio']
    case 'model':return l.modelKind==='mesh'?['model']:[]
    default:return []
  }
}

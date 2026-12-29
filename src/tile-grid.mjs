import {inverse,mul} from './math.mjs'

// Cell numbers are signed. Odd rows/columns can be shifted in either
// direction. Include all partial cells along the four output edges.
export function tileGrid(scene,l,box,a,rotated){
  if(!l.rz&&!(l.three&&(l.rx||l.ry))&&l.reactive!=='roll'&&!(l.physics==='layer'&&l.spin))return
  const mat=scene.info(l,true).mat
  const local=mul(inverse(mat),rotated),ratio=box.width/box.height
  const turn=[local[0],local[1]*ratio,local[4]/ratio,local[5]]
  const phase=a[7]/360,horizontal=a[8]>.5
  const range=(axis,offset)=>{
    const start=(50-a[axis]-a[4+axis]/2)/a[axis+2]
    const end=start+a[4+axis]/a[axis+2]
    const first=Math.floor(start+.5+Math.min(0,offset))
    return [first,Math.max(1,Math.ceil(end+.5+Math.max(0,offset))-first)]
  }
  const [left,cols]=range(0,horizontal?phase:0),[top,rows]=range(1,horizontal?0:phase)
  return {mat,turn,left,top,cols,count:cols*rows}
}

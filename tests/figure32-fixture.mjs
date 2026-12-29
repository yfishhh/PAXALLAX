// Original alpha cutout, generated in memory. No external artwork or media.
export function drawDummy(){
  const c=document.createElement('canvas')
  c.width=900;c.height=900
  const g=c.getContext('2d')
  g.translate(450,0)
  const ink='#1a1a1d',paper='#efeee9',shade='#c7c6c5',trim='#86858a'
  const disc=(x,y,r,fill)=>{g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
  const path=(d,fill,line=0,stroke=ink)=>{
    const p=new Path2D(d)
    if(fill){g.fillStyle=fill;g.fill(p)}
    if(line){g.strokeStyle=stroke;g.lineWidth=line;g.stroke(p)}
  }
  const stroke=(d,size,color)=>path(d,null,size,color)
  const mirror=fn=>{for(const side of [-1,1]){g.save();g.scale(side,1);fn(side);g.restore()}}
  g.lineCap='round';g.lineJoin='round'
  mirror(()=>{
    stroke('M 50 464 L 69 636 L 85 819',56,ink)
    path('M 10 454 Q 9 432 40 430 L 85 433 Q 106 454 103 498 L 91 604 Q 64 583 43 610Z',shade,4)
    path('M 62 451 L 89 453 Q 105 477 98 523 L 87 594 L 73 589Z',paper)
    disc(68,635,30,ink);disc(68,635,23,trim);disc(68,635,10,ink)
    path('M 38 666 Q 71 645 96 662 Q 114 699 102 791 L 64 793 Q 34 711 38 666Z',paper,4)
    path('M 42 671 L 51 667 Q 50 703 76 789 L 66 789Z',shade)
    path('M 58 800 L 105 800 L 115 824 Q 162 830 151 853 L 54 854Z',ink,3,trim)
    stroke('M 62 847 L 144 847',6,paper)
    stroke('M 112 826 L 126 828',6,paper)
  })
  path('M -73 408 Q 0 383 73 408 L 90 458 Q 0 501 -90 458Z',ink,3,trim)
  stroke('M 0 218 L 0 436',108,ink)
  mirror(()=>{
    stroke('M 99 214 L 176 348 L 233 462',42,ink)
    disc(105,211,43,ink);disc(105,211,34,trim)
    path('M 102 248 Q 141 239 147 215 L 187 314 Q 168 307 149 332Z',paper,5)
    path('M 107 249 L 120 247 L 158 315 L 149 325Z',shade)
    disc(177,348,28,ink);disc(177,348,21,trim);disc(177,348,11,ink)
    path('M 168 379 Q 206 371 207 347 L 235 415 L 200 438Z',paper,4)
    path('M 194 444 L 242 418 L 260 450 L 215 478Z',ink,4,trim)
    path('M 225 474 L 257 454 L 272 491 Q 279 525 249 517 L 231 495 Q 219 506 215 489Z',paper,4)
    stroke('M 242 488 L 253 502',3,trim)
  })
  path('M -59 305 L 59 305 L 59 398 Q 0 423 -59 398Z',ink,4,trim)
  for(let n=0;n<3;n++)stroke('M -49 '+(346+n*19)+' q 49 11 98 0',5,trim)
  path('M -55 176 L 55 176 L 108 203 L 73 313 Q 0 350 -73 313 L -108 203Z',paper,5)
  path('M -101 209 L -74 221 L -55 307 L -72 309Z',shade)
  path('M 101 209 L 74 221 L 55 307 L 72 309Z',shade)
  stroke('M -58 247 L -27 259 L 27 259 L 58 247',6,ink)
  path('M -40 159 L 40 159 L 40 195 L 0 211 L -40 195Z',ink)
  path('M -69 96 Q -67 31 0 31 Q 68 31 69 96 L 64 135 Q 60 164 21 180 L -21 180 Q -60 164 -64 135Z',paper,5)
  path('M -59 106 Q 0 96 59 106 L 56 131 Q 0 149 -56 131Z',ink)
  for(const x of [-29,29])disc(x,120,5,paper)
  stroke('M -9 155 L 9 155',4,trim)
  mirror(()=>path('M 61 91 L 79 97 L 76 135 L 62 141Z',shade,4))
  return c.toDataURL('image/png').split(',')[1]
}

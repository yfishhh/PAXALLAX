import {writePsdBuffer,initializeCanvas} from 'ag-psd'
initializeCanvas(()=>{throw Error('Synthetic test uses pixels')},(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}))
// Synthetic four-layer ink study for cross-feature tests. Nothing is loaded
// into the app until the test imports the in-memory PSD through the file picker.
export async function orbital(page){
  const plates=await page.evaluate(()=>{
    const w=1280,h=720
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const plates=[]
    let seed=3817
    const rnd=()=>((seed=seed*16807%2147483647)-1)/2147483646
    const path=(x,y,w,h,a=0)=>{ctx.beginPath();ctx.ellipse(x,y,w,h,a,0,Math.PI*2)}
    const dot=(x,y,r,color)=>{path(x,y,r,r);ctx.fillStyle=color;ctx.fill()}
    const layer=(name,id,left=0,top=0,width=w,height=h)=>{
      const a=ctx.getImageData(left,top,width,height).data
      let s=''
      for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384))
      plates.push({name,id,left,top,width,height,data:btoa(s)})
      ctx.clearRect(0,0,w,h)
    }
    const x=858,y=315,r=208
    const g=ctx.createRadialGradient(x,y,13,x,y,690)
    g.addColorStop(0,'#515151');g.addColorStop(.4,'#242424');g.addColorStop(1,'#090909')
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h)
    for(let i=0;i<740;i++)dot(rnd()*w,rnd()*h,rnd()*1.18+.1,'rgba(255,255,255,'+(.1+.78*rnd())+')')
    for(let i=0;i<7800;i++)dot(rnd()*w,rnd()*h,rnd()*1.5,'#cccccc12')
    ctx.strokeStyle='#ffffff31';ctx.lineWidth=1
    for(let i=0;i<4;i++){path(x,y,245+35*i,245+35*i);ctx.stroke()}
    ctx.font='15px Consolas';ctx.fillStyle='#ededed'
    ctx.fillText('01   /   ORBITAL STUDIES',78,80)
    ctx.fillText('PAXALLAX     03   .   01',78,652)
    ctx.fillText('33° 28′ N     135° 46′ E',989,652)
    ctx.fillStyle='#efefef';ctx.fillRect(81,215,34,2)
    ctx.font='22px Microsoft YaHei';ctx.fillText('月　影　研　究',83,400)
    layer('星空',1)
    ctx.save()
    path(x,y,r,r);ctx.clip()
    const moon=ctx.createRadialGradient(x-103,y-116,5,x+36,y+53,246)
    moon.addColorStop(0,'#f9f9f7');moon.addColorStop(.38,'#c2c2c0')
    moon.addColorStop(.84,'#777775');moon.addColorStop(1,'#3d3d3b')
    ctx.fillStyle=moon;ctx.fillRect(x-r,y-r,r*2,r*2)
    for(let i=0;i<15500;i++){
      const u=(rnd()-.5)*r*2,v=(rnd()-.5)*r*2,dd=rnd()**8*10+.36
      dot(x+u,y+v,dd,rnd()>.5?'#ffffff26':'#0000001b')
    }
    for(let i=0;i<48;i++){
      const u=(rnd()-.5)*r*2,v=(rnd()-.5)*r*2,dd=rnd()**4*20+2
      dot(x+u,y+v,dd,'#f7f7f722');dot(x+u+.15*dd,y+v+.2*dd,dd,'#11111125')
    }
    ctx.restore()
    ctx.lineWidth=1.1;ctx.strokeStyle='#fafafa88';path(x,y,r,r);ctx.stroke()
    layer('月面',2,642,99,432,432)
    for(let i=0;i<3;i++){
      ctx.strokeStyle=['#ffffff9a','#ffffff61','#ffffffb3'][i];ctx.lineWidth=i?1:2
      path(x,y,373+i*18,39+i*8,-.36);ctx.stroke()
    }
    dot(1157,181,7,'#fbfbfb')
    layer('轨迹',3,455,86,818,448)
    for(let i=0;i<62;i++){
      const v=i/61
      ctx.lineWidth=.75+v*.68
      ctx.strokeStyle='rgba(238,238,238,'+(.21+v*.49)+')'
      ctx.beginPath()
      ctx.moveTo(-10,486+v*103)
      ctx.bezierCurveTo(284,460-v*90,423,654-v*90,715,475+v*103)
      ctx.bezierCurveTo(913,376+v*100,1080,666-v*65,1292,406+v*125)
      ctx.stroke()
    }
    layer('丝带',4,0,374,1280,266)
    return plates
  })
  const children=plates.map(({name,id,left,top,width,height,data})=>({name,id,left,top,imageData:{width,height,data:new Uint8ClampedArray(Buffer.from(data,'base64'))}}))
  const buffer=writePsdBuffer({width:1280,height:720,children:[children[0],{name:'月影',id:9,opened:true,blendMode:'pass through',children:children.slice(1)}]},{generateThumbnail:false})
  return {name:'Lunar.psd',mimeType:'image/vnd.adobe.photoshop',buffer}
}

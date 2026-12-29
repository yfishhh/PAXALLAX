import {writePsdBuffer,initializeCanvas} from 'ag-psd'
initializeCanvas(()=>{throw Error('Canvas requested')},(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}))
export function fixture(update=false){
  const pixels=(width,height,rgba)=>{
    const data=new Uint8ClampedArray(width*height*4)
    for(let i=0;i<data.length;i+=4)data.set(rgba,i)
    return {width,height,data}
  }
  const w=400,h=300
  return {name:'绘图.psd',mimeType:'image/vnd.adobe.photoshop',buffer:writePsdBuffer({
    width:w,height:h,imageData:pixels(w,h,[178,120,100,255]),children:[
      {name:'背景',id:8,imageData:pixels(w,h,[20,22,25,255])},
      {name:'前景',opened:true,blendMode:'pass through',children:[
        {name:'暗面',id:22,hidden:true,imageData:pixels(60,40,[0,50,90,255]),left:110,top:78},
        {name:'侧光',id:31,opacity:.6,blendMode:'screen',imageData:pixels(135,163,[120,150,230,255]),left:101,top:48,
          mask:{left:101,top:48,defaultColor:0,imageData:pixels(135,163,[128,128,128,255])}},
        {name:update?'新名称':'形体',id:33,top:120,left:update?140:130,imageData:pixels(100,60,update?[248,115,101,255]:[250,210,138,255])}
      ]}
    ]
  },{generateThumbnail:false})}
}

import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
export async function launch(root=process.cwd(),size={width:1540,height:920}){
  const server=createServer((req,res)=>{
    const p=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]))
    if(!p.startsWith(path.resolve(root)+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',({'.json':'application/json','.mjs':'text/javascript','.js':'text/javascript','.wav':'audio/wav','.mp4':'video/mp4','.png':'image/png','.css':'text/css','.html':'text/html','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.obj':'text/plain','.jpg':'image/jpeg'})[path.extname(p)]||'application/octet-stream')
    const size=fs.statSync(p).size
    res.setHeader('Accept-Ranges','bytes')
    if(req.headers.range){
      const [a,b]=req.headers.range.replace('bytes=','').split('-')
      const start=Number(a),end=Math.min(b===''?size-1:Number(b),size-1)
      if(start>end||start<0){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return}
      res.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':end-start+1})
      fs.createReadStream(p,{start,end}).pipe(res)
    }else{
      res.setHeader('Content-Length',size);fs.createReadStream(p).pipe(res)
    }
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-features=msEdgeFRE,msEdgeSidebarV2']}).catch(e=>{server.close();throw e})
  const page=await browser.newPage({viewport:size})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error('pageerror',e)})
  page.on('console',e=>{if(e.type()==='error'||e.type()==='warning'){console.error(e.text());if(e.type()==='error'&&!e.text().includes('404'))errors.push(e.text())}})
  const url='http://127.0.0.1:'+server.address().port
  return {page,browser,url,errors,close:async()=>{await browser.close();server.close()}}
}

export async function dragTile(page,source,target){
  await target.scrollIntoViewIfNeeded()
  await source.scrollIntoViewIfNeeded()
  const a=await source.boundingBox(),b=await target.boundingBox()
  if(!a||!b)throw Error('drag endpoints hidden')
  const sx=a.x+a.width/2,sy=a.y+a.height/2,tx=b.x+b.width/2,ty=b.y+b.height/2
  await page.mouse.move(sx,sy)
  await page.mouse.down()
  await page.mouse.move(sx+10,sy+3,{steps:4})
  await page.mouse.move(tx,ty,{steps:20})
  await page.waitForTimeout(90)
  await page.mouse.up()
  await page.waitForTimeout(160)
}

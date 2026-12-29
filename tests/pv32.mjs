import fs from 'node:fs'
import assert from 'node:assert/strict'
import {launch} from './browser.mjs'
export async function runner(label,body,{width=1460,height=880,english=false}={}){
  const root=process.argv[2],out='build/32/'+(root?'portable':'test')+'/'+label+'/'
  fs.mkdirSync(out,{recursive:true})
  const {page,url,errors,close}=await launch(undefined,{width,height})
  if(english)await page.addInitScript(()=>localStorage.setItem('paxallax.language','en'))
  const home=url+'/'+(root?root+'/ui':'build/test-ui')+'/index.html'
  const pick=name=>page.getByRole('button',{name,exact:true}).first(),find=s=>page.locator(s).first()
  const wait=()=>page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))))
  const press=async chord=>{await page.keyboard.press(chord);await wait()}
  const shot=async name=>{await wait();await page.screenshot({path:out+name+'.png'})}
  const upload=async (b,data)=>{
    const [box]=await Promise.all([page.waitForEvent('filechooser'),b.click()])
    await box.setFiles(data)
  }
  const open=async data=>{
    await page.goto(home)
    await upload(pick(english?'Open project':'打开项目'),{name:'Test.pvx',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
    await find('#composition').waitFor();await wait()
  }
  const save=async()=>{
    const [dl]=await Promise.all([page.waitForEvent('download'),find(english?'header button[aria-label^="Save project"]':'header button[aria-label^="保存工程"]').click()])
    return JSON.parse(fs.readFileSync(await dl.path(),'utf8'))
  }
  const select=async(id,modifier)=>{await find('[data-parent-target="'+id+'"] .layerText').click({modifiers:modifier?[modifier]:[]});await wait()}
  try{
    page.setDefaultTimeout(8500)
    await body({page,url,root,home,out,pick,find,wait,press,shot,upload,open,save,select})
    assert.deepEqual(errors,[])
    console.log('PASS',label,home)
  }catch(e){console.error(errors);await shot('failed');throw e}finally{await close()}
}

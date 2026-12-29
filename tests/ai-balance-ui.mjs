// Run the actual UI with a local WebView message double. No requests leave
// the isolated browser and no credentials are read from the machine.
import {launch} from './browser.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const root=process.argv[2],out='build/model-undo/'+(process.argv[3]||(root?'release':'test'))+'/'
fs.mkdirSync(out,{recursive:true})
const {page,url,close,errors}=await launch(undefined,{width:1463,height:865})
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const panel=page.locator('.aiPanel'),box=panel.locator('.aiBalance')
const key=page.getByLabel('AI API Key'),preset=page.getByLabel('AI 服务预设')
const refresh=btn('刷新余额')
const amount=(x='31.421')=>({is_available:true,balance_infos:[
  {currency:'CNY',total_balance:x,topped_up_balance:'30',granted_balance:'1.421'},
  {currency:'USD',total_balance:'4.70',topped_up_balance:'4.5',granted_balance:'0.20'}
]})
const requested=()=>page.evaluate(()=>window.requests)
const respond=async(index,data=amount(),code=200)=>{
  await page.evaluate(([i,v,code])=>window.respond(i,code,v),[index,data,code])
  await settle()
}
const settle=()=>page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))))
const get=async(n,account='A')=>{
  await page.waitForFunction(n=>window.requests.length>=n,n)
  const req=(await requested())[n-1]
  assert.deepEqual(req,{method:'GET',url:'https://api.deepseek.com/user/balance',authorized:'Bearer fixture-'+account,noBody:true,redirect:'error'})
}
const expectVisible=async()=>{
  const {top,bottom,left,right,pt,pb,pl,pr}=await box.evaluate(el=>{
    const rect=el.getBoundingClientRect(),p=el.closest('.aiSettings').getBoundingClientRect()
    return {top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,pt:p.top,pb:p.bottom,pl:p.left,pr:p.right}
  })
  assert.ok(top>=pt-1&&bottom<=pb+1&&left>=pl&&right<=pr,'balance visible '+JSON.stringify({top,bottom,left,right,pt,pb,pl,pr}))
}
try{
  page.setDefaultTimeout(6500)
  await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort())
  await page.addInitScript(()=>{
    let onMessage
    const pending=[]
    window.requests=[]
    const emit=(id,data)=>setTimeout(()=>onMessage({data:{id,data}}),0)
    window.respond=(i,status,body)=>emit(pending[i],{status,body:JSON.stringify(body)})
    window.chrome.webview={
      addEventListener(name,fn){if(name==='message')onMessage=fn},
      postMessage(m){
        if(m.cmd==='aiHttp'){
          pending.push(m.id)
          window.requests.push({method:m.method,url:m.url,authorized:m.headers.Authorization,noBody:!m.body,redirect:m.redirect})
          if(m.method==='POST')emit(m.id,{status:200,body:JSON.stringify({choices:[{message:{role:'assistant',content:'Test complete'}}]})})
          return
        }
        if(m.cmd==='init')return emit(m.id,{fonts:[],recent:[],rescues:[],backup:false})
        if(m.cmd==='mcpStart'||m.cmd==='mcpStatus')return emit(m.id,{running:false})
        emit(m.id,{})
      }
    }
  })
  await page.goto(url+'/'+(root?root+'/ui':'build/test-ui')+'/index.html')
  await btn('新建项目').click()
  await btn('创建项目').click()
  await btn('AI 剪辑助手').click()
  await btn('接口与 MCP').click()
  assert.equal(await preset.inputValue(),'deepseek')
  assert.equal(await key.inputValue(),'')
  assert.ok(await refresh.isDisabled())
  await key.fill('fixture-A')
  assert.equal((await requested()).length,0)
  assert.match(await box.innerText(),/保存设置后/)
  await btn('保存设置').click()
  await get(1)
  assert.ok(await refresh.isDisabled())
  await respond(0)
  await box.locator('time').waitFor()
  assert.deepEqual(await box.locator('tbody td').allTextContents(),['31.421','30.00','1.421','4.70','4.50','0.20'])
  await panel.screenshot({path:out+'ai-balance.png'})
  await expectVisible()
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('31.421')),false)
  await btn('对话').click()
  const mini=panel.locator('.aiBalanceMini')
  assert.match(await mini.innerText(),/CNY 31.421 · USD 4.70/)
  await btn('关闭 AI 面板').click()
  await btn('AI 剪辑助手').click()
  await settle()
  assert.equal((await requested()).length,1,'reopen cache')
  await page.setViewportSize({width:1120,height:704})
  await mini.click()
  await settle()
  await panel.screenshot({path:out+'ai-balance-short.png'})
  await expectVisible()
  await refresh.click()
  await get(2)
  await key.fill('fixture-B')
  assert.equal(await box.locator('tbody').count(),0,'hide old totals while editing')
  await btn('保存设置').click()
  await get(3,'B')
  await respond(2,amount('19.0001'))
  await respond(1,amount('76.728'))
  assert.match(await box.innerText(),/19.0001/)
  assert.doesNotMatch(await box.innerText(),/76.728/)
  await refresh.click()
  await get(4,'B')
  await respond(3,{message:'raw secret should never appear'},401)
  assert.match(await box.innerText(),/未获授权/)
  assert.doesNotMatch(await panel.innerText(),/raw secret|19.0001/)
  await refresh.click()
  await get(5,'B')
  await respond(4,{is_available:false,balance_infos:[]})
  assert.match(await box.innerText(),/暂无可用余额/)
  await btn('对话').click()
  await page.getByLabel('AI 指令',{exact:true}).fill('Local test')
  await btn('发送指令').click()
  await get(7,'B')
  assert.equal((await requested())[5].method,'POST')
  await respond(6)
  assert.match(await mini.innerText(),/31.421/)
  await mini.click()
  await preset.selectOption('custom')
  assert.equal(await key.inputValue(),'','no key copied to different service')
  await page.getByLabel('AI 接口地址').fill('https://api.deepseek.com.example.invalid/v1')
  await page.getByLabel('AI 模型').fill('deepseek-chat')
  await key.fill('fixture-C')
  await btn('保存设置').click()
  await settle()
  assert.equal(await box.count(),0)
  await btn('对话').click()
  assert.equal(await mini.count(),0)
  assert.equal((await requested()).length,7)
  await btn('接口与 MCP').click()
  await preset.selectOption('deepseek')
  await key.fill('fixture-D')
  await btn('保存设置').click()
  await get(8,'D')
  await respond(7)
  if(!root){
    await page.evaluate(()=>testStudio.selectLanguage('en'))
    await settle()
    await panel.screenshot({path:out+'ai-balance-en.png'})
    assert.doesNotMatch(await box.innerText(),/[\u4e00-\u9fff]/)
  }
  assert.deepEqual(errors,[])
  console.log('PASS · isolated DeepSeek native bridge · GET, saved credentials, refresh, stale response, 401, unavailable, chat, host isolation, small viewport')
}catch(e){
  await page.screenshot({path:out+'ai-error.png'}).catch(()=>{})
  throw e
}finally{await close()}

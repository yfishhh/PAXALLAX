// Exercise the compiled desktop HTTP adapter against loopback only.
// Load the assembly without starting Studio or accessing its WebView profile.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {resolve,join} from 'node:path'
import {parseBalance} from '../src/ai-balance.mjs'

const app=resolve(process.argv[2]||'build/distribution/PAXALLAX3.2','PAXALLAX3.2.exe')
const ok={is_available:true,balance_infos:[{currency:'CNY',total_balance:'11.195',topped_up_balance:'10.00',granted_balance:'1.195'}]}
const events=[]
const server=createServer((req,res)=>{
  events.push([req.url,req.method,req.headers.authorization==='Bearer native-fixture',req.headers.accept])
  res.setHeader('Content-Type','application/json')
  if(req.url==='/user/balance')return res.end(JSON.stringify(ok))
  if(req.url==='/large')return res.end(' '.repeat(32769))
  if(req.url==='/redirect'){
    res.writeHead(302,{Location:'/should-not-follow'})
    return res.end('ignored')
  }
  if(req.url==='/unauthorized'){
    res.writeHead(401)
    return res.end('private error')
  }
  res.writeHead(400);res.end()
})
await new Promise((r,j)=>server.once('error',j).listen(0,'127.0.0.1',r))
try{
  const check=[
    "$ErrorActionPreference='Stop'",
    "$assembly=[Reflection.Assembly]::LoadFrom($env:TEST_STUDIO)",
    "$method=$assembly.GetType('Tideframe.Studio',$true).GetMethod('AiHttp',[Reflection.BindingFlags]'Static,NonPublic')",
    "$results=@()",
    "foreach($path in @('user/balance','large','redirect','unauthorized')){",
    "$opts=[Collections.Generic.Dictionary[string,object]]::new()",
    "$headers=[Collections.Generic.Dictionary[string,object]]::new()",
    "$headers['Authorization']='Bearer native-fixture'",
    "$headers['Accept']='application/json'",
    "$opts['headers']=$headers",
    "$opts['url']='http://127.0.0.1:'+$env:TEST_PORT+'/'+$path",
    "$opts['method']='GET'",
    "$opts['redirect']='error'",
    "$opts['timeoutMs']=3000",
    "$results+=@($method.Invoke($null,[object[]]@(,$opts)))",
    "}",
    "ConvertTo-Json -InputObject $results -Compress -Depth 4"
  ].join('\n')
  const {stdout}=await promisify(execFile)(join(process.env.WINDIR,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',check],{
    windowsHide:true,timeout:20000,env:{...process.env,TEST_STUDIO:app,TEST_PORT:String(server.address().port)}
  })
  const responses=JSON.parse(stdout.trim())
  assert.deepEqual(events,['/user/balance','/large','/redirect','/unauthorized'].map(path=>[path,'GET',true,'application/json']))
  assert.deepEqual(responses.map(r=>r.status),[200,200,302,401])
  assert.deepEqual(parseBalance(JSON.parse(responses[0].body)),parseBalance(ok))
  assert.ok(responses.slice(1).every(r=>r.body===''))
  console.log('PASS · compiled HTTP adapter, loopback GET with test bearer, body cap, redirect refused, authorization errors redacted')
}finally{server.close()}

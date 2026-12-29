import test from 'node:test'
import assert from 'node:assert/strict'
import {balanceReader,isDeepSeekEndpoint,parseBalance,readBalance,sameBalanceAccount} from '../src/ai-balance.mjs'

const config={preset:'deepseek',baseUrl:'https://api.deepseek.com/v1',apiKey:'fixture-account-A'}
const row=(currency='CNY',total='17.42',paid='15.00',grant='2.42')=>({currency,total_balance:total,topped_up_balance:paid,granted_balance:grant})
const data=(...rows)=>({is_available:true,balance_infos:rows})
const response=(...rows)=>({status:200,body:JSON.stringify(data(...rows))})

test('balance lookup uses the official HTTPS root, independently of model name and the chat protocol',async()=>{
  for(const suffix of ['','/','/v1','/v1/','/v1/chat/completions','/chat/completions/','/beta','/anthropic/v1/messages']){
    const c={...config,baseUrl:'https://api.deepseek.com'+suffix}
    assert.ok(sameBalanceAccount(config,c))
    let called=0
    const result=await readBalance(c,async(cmd,msg)=>{
      called++
      assert.equal(cmd,'aiHttp')
      assert.equal(msg.url,'https://api.deepseek.com/user/balance')
      assert.equal(msg.method,'GET')
      assert.equal(msg.redirect,'error')
      assert.equal(msg.headers.Authorization,'Bearer '+config.apiKey)
      assert.equal(msg.headers.Accept,'application/json')
      assert.ok(!msg.body&&!msg.url.includes(config.apiKey)&&msg.timeoutMs<=15000)
      return response(row())
    })
    assert.equal(called,1)
    assert.deepEqual(result,{available:true,rows:[{currency:'CNY',total:'17.42',paid:'15.00',grant:'2.42'}]})
  }
})
test('third-party endpoints never receive or forward balance credentials, regardless of preset or model',async()=>{
  let calls=0
  for(const baseUrl of ['http://api.deepseek.com/v1','http://localhost:11434/v1','https://example.com/DeepSeek','https://api.deepseek.com.evil.invalid/v1',
    'https://api.deepseek.com@domain.invalid/v1','https://user@api.deepseek.com/v1','https://api.deepseek.com:8443/v1',
    'https://api.deepseek.com/v1?key=anything','https://api.deepseek.com/v1#bad','https://api.deepseek.com/proxy','https://api.openai.com/v1','']){
    const c={...config,baseUrl}
    assert.equal(isDeepSeekEndpoint(c.baseUrl),false,baseUrl)
    assert.equal(sameBalanceAccount(config,c),false)
    await assert.rejects(readBalance(c,()=>calls++))
  }
  for(const apiKey of ['',' \t','not a valid token','abc\r\nx-foo: 1','a'.repeat(513)]){
    await assert.rejects(readBalance({...config,apiKey},()=>calls++))
  }
  assert.equal(calls,0)
  await assert.rejects(readBalance(config,null),/桌面版/)
})
test('amounts keep service precision and currency; unavailable accounts never become invented zero balances',()=>{
  const parsed=parseBalance(data(row(),row('USD','0.000013','0','0.000013')))
  assert.deepEqual(parsed.rows.map(q=>[q.currency,q.total,q.paid,q.grant]),[['CNY','17.42','15.00','2.42'],['USD','0.000013','0.00','0.000013']])
  assert.deepEqual(parseBalance({is_available:false,balance_infos:[]}),{available:false,rows:[]})
  const debt=parseBalance({is_available:false,balance_infos:[row('CNY',-0.15,'-0.15',0)]})
  assert.equal(debt.available,false)
  assert.equal(debt.rows[0].total,'-0.15')
  for(const bad of [null,{},data(),data(null),data(row(),row()),data({...row(),currency:'bad'}),{...data(row()),is_available:'false'},
    ...[null,'','12e5','Infinity',undefined,'X',{},'<img src=x>'].map(total_balance=>data({...row(),total_balance}))]){
    assert.throws(()=>parseBalance(bad),/异常/)
  }
})
test('errors are bounded and sanitized, including a response that reflects a key and a native failure',async()=>{
  const secret='sensitive-fixture'
  for(const [status,expected] of [[401,/未获授权/],[403,/未获授权/],[429,/过于频繁/],[301,/暂不可用/],[503,/暂不可用/],[200,/异常/]]){
    await assert.rejects(readBalance(config,()=>({status,body:secret})),e=>!e.message.includes(secret)&&expected.test(e.message))
  }
  await assert.rejects(readBalance(config,()=>{throw Error(secret)}),e=>/网络/.test(e.message)&&!e.message.includes(secret))
  await assert.rejects(readBalance(config,()=>({status:200,body:' '.repeat(33000)+response(row()).body})),/异常/)
})
test('cached panel opens coalesce; force refresh works; late account A cannot overwrite B even after switching back',async()=>{
  const tasks=[],published=[]
  let now=7
  const service=balanceReader((_,request)=>new Promise(resolve=>tasks.push({request,resolve})),s=>published.push(s),()=>now)
  const first=service.refresh(config)
  assert.equal(service.refresh(config,true),first)
  assert.equal(tasks.length,1)
  assert.ok(published.at(-1).busy)
  tasks[0].resolve(response(row()));await first
  assert.equal(published.at(-1).result.rows[0].total,'17.42')
  now+=59999;await service.refresh(config)
  assert.equal(tasks.length,1)
  now++
  const stale=service.refresh(config)
  assert.equal(tasks.length,2)
  service.reset()
  assert.equal(published.at(-1),null)
  const second=service.refresh({...config,apiKey:'fixture-account-B'})
  tasks[2].resolve(response(row('USD','24.75','24.75','0')))
  await second
  assert.equal(published.at(-1).result.rows[0].currency,'USD')
  service.reset()
  const next=service.refresh(config)
  tasks[1].resolve(response(row('CNY','922')));await stale
  assert.ok(published.at(-1).busy)
  tasks[3].resolve(response(row('CNY','50.83')));await next
  assert.equal(published.at(-1).result.rows[0].total,'50.83')
  const retry=service.refresh(config,true)
  tasks[4].resolve({status:401,body:'no'});await retry
  assert.match(published.at(-1).error,/未获授权/)
  assert.equal(published.at(-1).result,undefined)
  assert.ok(!JSON.stringify(published).includes('fixture-account'))
  service.reset();await service.refresh({...config,apiKey:''})
  assert.equal(tasks.length,5)
})

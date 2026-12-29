// The billing endpoint is outside /v1. A compatible chat protocol or a
// DeepSeek model name alone does not establish which provider owns the key.
// https://api-docs.deepseek.com/zh-cn/api/get-user-balance
const origin='https://api.deepseek.com'
export function isDeepSeekEndpoint(baseUrl){
  try{
    const u=new URL(String(baseUrl||'').trim())
    if(u.origin!==origin||u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return false
    const path=u.pathname.replace(/\/+$/,'')
    return /^(?:\/(?:v1|beta))?(?:\/chat\/completions|\/responses)?$/.test(path)||
      /^\/anthropic(?:\/v1)?(?:\/messages)?$/.test(path)
  }catch{return false}
}

export function sameBalanceAccount(a,b){
  return !!a?.apiKey&&a.apiKey.trim()===b?.apiKey?.trim()&&isDeepSeekEndpoint(a.baseUrl)&&isDeepSeekEndpoint(b.baseUrl)
}

const malformed=()=>Error('DeepSeek 返回的余额格式异常，请稍后刷新')
function amount(v){
  // Keep the service's decimal precision. Never coerce missing fields to 0.
  if(typeof v!=='string'&&typeof v!=='number')throw malformed()
  const text=String(v).trim()
  if(!/^-?\d{1,18}(?:\.\d{1,16})?$/.test(text))throw malformed()
  const [whole,fraction='']=text.split('.')
  return whole+'.'+fraction.padEnd(2,'0')
}
export function parseBalance(data){
  if(!data||typeof data.is_available!=='boolean'||!Array.isArray(data.balance_infos)||
    data.balance_infos.length>2||data.is_available&&!data.balance_infos.length)throw malformed()
  const seen=new Set()
  const rows=data.balance_infos.map(info=>{
    const currency=info?.currency
    if(!['CNY','USD'].includes(currency)||seen.has(currency))throw malformed()
    seen.add(currency)
    return {currency,total:amount(info.total_balance),paid:amount(info.topped_up_balance),grant:amount(info.granted_balance)}
  })
  return {available:data.is_available,rows}
}

export async function readBalance(config,request){
  if(!isDeepSeekEndpoint(config?.baseUrl))throw Error('仅支持 DeepSeek 官方接口查询余额')
  const key=String(config.apiKey||'').trim()
  if(!key||key.length>512||/[^\x21-\x7e]/.test(key))throw Error('请检查 DeepSeek API Key')
  if(!request)throw Error('请在桌面版查询 DeepSeek 余额')
  let response
  try{
    response=await request('aiHttp',{method:'GET',url:origin+'/user/balance',redirect:'error',timeoutMs:12000,
      headers:{Authorization:'Bearer '+key,Accept:'application/json'}})
  }catch{
    // Never forward network exceptions or response bodies to UI, logs or chat.
    throw Error('余额查询失败，请检查网络后重试')
  }
  const status=Number(response?.status)
  if(status===401||status===403)throw Error('余额查询未获授权，请检查 DeepSeek API Key')
  if(status===429)throw Error('余额查询过于频繁，请稍后刷新')
  if(status!==200)throw Error('DeepSeek 余额服务暂不可用，请稍后刷新')
  if(typeof response.body!=='string'||response.body.length>32768)throw malformed()
  let data
  try{data=JSON.parse(response.body)}catch{throw malformed()}
  return parseBalance(data)
}

// No timer or disk cache. Refresh only on visible actions. Replacing or
// clearing credentials invalidates pending work, including an A → B → A swap.
export function balanceReader(request,publish,now=Date.now){
  let generation=0,pending=null,last=null
  function reset(){
    generation++
    pending=null;last=null
    publish(null)
  }
  function refresh(config,force=false){
    if(!config?.apiKey||!isDeepSeekEndpoint(config.baseUrl))return
    if(pending)return pending
    if(!force&&last&&now()-last.at<60000)return
    const id=++generation
    publish({busy:true,result:last})
    pending=readBalance(config,request).then(data=>{
      if(id!==generation)return
      last={...data,at:now()}
      publish({busy:false,result:last})
    },e=>{
      if(id!==generation)return
      last=null
      publish({busy:false,error:e.message})
    }).finally(()=>{if(id===generation)pending=null})
    return pending
  }
  return {refresh,reset}
}

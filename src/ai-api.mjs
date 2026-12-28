// AI provider presets, request builders and response parsing (OpenAI-compatible + Anthropic).
// All network traffic goes through the native aiHttp bridge; API keys never enter URLs or logs.
import {native,call} from './bridge.mjs'

export const DEFAULT_AI_CONFIG={preset:'deepseek',protocol:'openai',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat',apiKey:'',mcpPort:17321,mcpEnabled:true}

export const AI_PRESETS=[
  {id:'deepseek',name:'DeepSeek',protocol:'openai',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat'},
  {id:'qwen',name:'通义千问（兼容模式）',protocol:'openai',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen-plus'},
  {id:'kimi',name:'Kimi / Moonshot',protocol:'openai',baseUrl:'https://api.moonshot.cn/v1',model:'moonshot-v1-8k'},
  {id:'zhipu',name:'智谱 GLM',protocol:'openai',baseUrl:'https://open.bigmodel.cn/api/paas/v4',model:'glm-4-flash'},
  {id:'openai',name:'OpenAI',protocol:'openai',baseUrl:'https://api.openai.com/v1',model:'gpt-4o-mini'},
  {id:'claude',name:'Anthropic Claude',protocol:'anthropic',baseUrl:'https://api.anthropic.com/v1',model:'claude-3-5-sonnet-latest'},
  {id:'ollama',name:'本地 Ollama（兼容接口）',protocol:'openai',baseUrl:'http://127.0.0.1:11434/v1',model:'qwen2.5:7b',local:true},
  {id:'custom',name:'自定义接口',protocol:'openai',baseUrl:'',model:''}
]

export function normalizeAiConfig(raw={}){
  const o=raw&&typeof raw==='object'?raw:{}
  const protocol=o.protocol==='anthropic'?'anthropic':'openai'
  let port=Number(o.mcpPort)
  if(!Number.isInteger(port)||port<0||port>65535)port=DEFAULT_AI_CONFIG.mcpPort
  return {
    preset:typeof o.preset==='string'&&o.preset?o.preset:DEFAULT_AI_CONFIG.preset,
    protocol,
    baseUrl:typeof o.baseUrl==='string'?o.baseUrl.trim():'',
    model:typeof o.model==='string'?o.model.trim():'',
    apiKey:typeof o.apiKey==='string'?o.apiKey.trim():'',
    mcpPort:port,
    mcpEnabled:o.mcpEnabled!==false
  }
}

export function isLocalEndpoint(url){
  try{
    const h=new URL(String(url||'')).hostname.toLowerCase()
    return h==='localhost'||h==='127.0.0.1'||h==='[::1]'||h==='::1'||h==='0.0.0.0'
  }catch{return false}
}

export function isConfigReady(config){
  const c=normalizeAiConfig(config)
  if(!c.baseUrl||!/^https?:\/\//i.test(c.baseUrl)||!c.model)return false
  if(!c.apiKey&&!isLocalEndpoint(c.baseUrl))return false
  return true
}

function requireConfig(config){
  const c=normalizeAiConfig(config)
  if(!c.baseUrl)throw Error('请先在「接口与 MCP」中填写 AI 接口地址')
  if(!/^https?:\/\//i.test(c.baseUrl))throw Error('AI 接口地址需以 http:// 或 https:// 开头')
  if(!c.model)throw Error('请先在「接口与 MCP」中填写模型名称')
  if(!c.apiKey&&!isLocalEndpoint(c.baseUrl))throw Error('请先在「接口与 MCP」中填写 API Key（本地接口可留空）')
  return c
}

function endpointFor(config){
  const base=config.baseUrl.trim().replace(/\/+$/,'')
  if(config.protocol==='anthropic')return /\/messages$/i.test(base)?base:base+'/messages'
  return /\/chat\/completions$/i.test(base)?base:base+'/chat/completions'
}
function openAiHeaders(config){
  const h={'Content-Type':'application/json','Accept':'application/json'}
  if(config.apiKey)h.Authorization='Bearer '+config.apiKey
  return h
}
function anthropicHeaders(config){
  const h={'Content-Type':'application/json','Accept':'application/json','anthropic-version':'2023-06-01'}
  if(config.apiKey)h['x-api-key']=config.apiKey
  return h
}

export function buildOpenAiRequest(config,messages,tools=[],opts={}){
  const body={model:config.model,messages,stream:false}
  if(Array.isArray(tools)&&tools.length){
    body.tools=tools.map(t=>({type:'function',function:{name:t.name,description:t.description||'',parameters:t.inputSchema||{type:'object',properties:{}}}}))
    body.tool_choice='auto'
  }
  if(opts.maxTokens)body.max_tokens=opts.maxTokens
  return {url:endpointFor(config),headers:openAiHeaders(config),body}
}

function toAnthropicMessages(messages){
  const system=[]
  const out=[]
  for(const m of messages){
    if(!m)continue
    if(m.role==='system'){if(m.content)system.push(String(m.content));continue}
    if(m.role==='user'){
      out.push({role:'user',content:[{type:'text',text:String(m.content==null?'':m.content)}]})
      continue
    }
    if(m.role==='assistant'){
      const blocks=[]
      if(m.content)blocks.push({type:'text',text:String(m.content)})
      for(const tc of m.tool_calls||[]){
        const fn=tc.function||{}
        let input={}
        try{
          if(typeof fn.arguments==='string')input=fn.arguments.trim()?JSON.parse(fn.arguments):{}
          else if(fn.arguments&&typeof fn.arguments==='object')input=fn.arguments
        }catch{input={}}
        blocks.push({type:'tool_use',id:tc.id||('toolu_'+Math.random().toString(36).slice(2,10)),name:fn.name||'',input:input&&typeof input==='object'?input:{}})
      }
      if(!blocks.length)blocks.push({type:'text',text:''})
      out.push({role:'assistant',content:blocks})
      continue
    }
    if(m.role==='tool'){
      const block={type:'tool_result',tool_use_id:m.tool_call_id,content:String(m.content==null?'':m.content)}
      const last=out[out.length-1]
      if(last&&last.role==='user'&&last._toolResults){last.content.push(block)}
      else out.push({role:'user',content:[block],_toolResults:true})
    }
  }
  return {system:system.join('\n\n'),messages:out.map(m=>({role:m.role,content:m.content}))}
}

export function buildAnthropicRequest(config,messages,tools=[],opts={}){
  const converted=toAnthropicMessages(messages)
  const body={model:config.model,max_tokens:opts.maxTokens||4096,messages:converted.messages}
  if(converted.system)body.system=converted.system
  if(Array.isArray(tools)&&tools.length){
    body.tools=tools.map(t=>({name:t.name,description:t.description||'',input_schema:t.inputSchema||{type:'object',properties:{}}}))
  }
  return {url:endpointFor(config),headers:anthropicHeaders(config),body}
}

function parseOpenAi(data){
  if(data&&data.error)throw Error(data.error.message||data.error.type||'AI 接口返回错误')
  const msg=data&&data.choices&&data.choices[0]&&data.choices[0].message
  if(!msg)throw Error('AI 接口未返回 choices[0].message，请检查接口地址与模型名称')
  let content=msg.content
  if(Array.isArray(content))content=content.map(x=>typeof x==='string'?x:(x&&x.text)||'').join('')
  if(content==null)content=''
  const toolCalls=(msg.tool_calls||[]).map((tc,i)=>{
    const fn=tc.function||{name:tc.name,arguments:tc.arguments}
    let args=fn.arguments
    if(typeof args!=='string')args=JSON.stringify(args==null?{}:args)
    return {id:tc.id||('call_'+i+'_'+Date.now().toString(36)),type:'function',function:{name:fn.name||'',arguments:args}}
  }).filter(tc=>tc.function.name)
  return {role:'assistant',content:String(content),...(toolCalls.length?{tool_calls:toolCalls}:{})}
}
function parseAnthropic(data){
  if(data&&data.error)throw Error(data.error.message||data.error.type||'AI 接口返回错误')
  const blocks=Array.isArray(data&&data.content)?data.content:[]
  const text=blocks.filter(b=>b&&b.type==='text').map(b=>b.text||'').join('')
  const toolCalls=blocks.filter(b=>b&&b.type==='tool_use').map((b,i)=>({
    id:b.id||('toolu_'+i+'_'+Date.now().toString(36)),type:'function',
    function:{name:b.name||'',arguments:JSON.stringify(b.input==null?{}:b.input)}
  })).filter(tc=>tc.function.name)
  if(!blocks.length&&!(data&&data.stop_reason))throw Error('Anthropic 接口未返回 content，请检查接口地址与模型名称')
  return {role:'assistant',content:text,...(toolCalls.length?{tool_calls:toolCalls}:{})}
}

function apiErrorText(status,body,data){
  let msg=''
  if(data&&data.error)msg=data.error.message||data.error.type||''
  if(!msg&&data&&data.message)msg=data.message
  if(!msg){
    const raw=String(body||'').trim()
    msg=raw.length>300?raw.slice(0,300)+'…':raw
  }
  return 'AI 接口返回 HTTP '+status+(msg?'：'+msg:'')
}

async function httpJson(url,headers,body,timeoutMs){
  if(!native)throw Error('AI 接口调用请在 PAXALLAX3.0 桌面版中使用')
  const res=await call('aiHttp',{url,method:'POST',headers,body,timeoutMs:timeoutMs||120000})
  if(!res||typeof res!=='object')throw Error('原生网络代理没有返回数据')
  const status=Number(res.status)||0
  let data=null
  try{data=JSON.parse(res.body)}catch{data=null}
  if(status<200||status>=300)throw Error(apiErrorText(status,res.body,data))
  if(data===null){
    const raw=String(res.body||'').trim()
    if(!raw)throw Error('AI 接口返回了空响应')
    throw Error('AI 接口返回了无法解析的内容：'+(raw.length>200?raw.slice(0,200)+'…':raw))
  }
  if(data&&data.error)throw Error(data.error.message||data.error.type||'AI 接口返回错误')
  return data
}

export async function sendChatCompletion(config,messages,tools=[],opts={}){
  const c=requireConfig(config)
  const built=c.protocol==='anthropic'?buildAnthropicRequest(c,messages,tools,opts):buildOpenAiRequest(c,messages,tools,opts)
  const timeout=Math.max(5000,Math.min(300000,Number(opts.timeoutMs)||120000))
  const data=await httpJson(built.url,built.headers,JSON.stringify(built.body),timeout)
  const message=c.protocol==='anthropic'?parseAnthropic(data):parseOpenAi(data)
  return {message,raw:data}
}

export async function testAiConnection(config){
  const c=requireConfig(config)
  const messages=[{role:'user',content:'请只回复：连接成功'}]
  const built=c.protocol==='anthropic'?buildAnthropicRequest(c,messages,[],{maxTokens:32}):buildOpenAiRequest(c,messages,[],{maxTokens:32})
  const data=await httpJson(built.url,built.headers,JSON.stringify(built.body),60000)
  const message=c.protocol==='anthropic'?parseAnthropic(data):parseOpenAi(data)
  if(message.tool_calls&&message.tool_calls.length)return {ok:true,message:'接口连接成功'}
  return {ok:true,message:message.content||'接口连接成功'}
}

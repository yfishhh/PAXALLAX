import {tr} from './locale/i18n.mjs'
// AI assistant state, provider test, chat loop and local MCP bridge coordination.
import {useSyncExternalStore} from 'react'
import {native,call,on} from './bridge.mjs'
import {get,toast,beginBatch,endBatch} from './state.mjs'
import {toolDefs,runAiTool,getProjectBrief} from './ai-tools.mjs'
import {handleMcpMessage} from './ai-mcp.mjs'
import {balanceReader,sameBalanceAccount} from './ai-balance.mjs'
import {AI_PRESETS,DEFAULT_AI_CONFIG,normalizeAiConfig,isConfigReady,sendChatCompletion,testAiConnection as verifyAiConnection} from './ai-api.mjs'
export {AI_PRESETS,DEFAULT_AI_CONFIG,isConfigReady}

const STORE_KEY='tf-ai-config'
function readConfig(){
  try{
    const raw=localStorage.getItem(STORE_KEY)
    return normalizeAiConfig({...DEFAULT_AI_CONFIG,...(raw?JSON.parse(raw):{})})
  }catch{return normalizeAiConfig(DEFAULT_AI_CONFIG)}
}
const listeners=new Set()
let ai={
  open:false,
  view:'chat',
  config:readConfig(),
  balance:null,
  chat:[],
  running:false,
  stopping:false,
  status:'',
  mcp:{native:!!native,running:false,port:0,url:'',token:'',starting:false,error:''}
}
export const getAi=()=>ai
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn)}
export function useAi(){return useSyncExternalStore(subscribe,getAi)}
function patchAi(data){ai={...ai,...data};listeners.forEach(fn=>fn())}
function patchMcp(data){patchAi({mcp:{...ai.mcp,...data}})}
const billing=balanceReader(native?call:null,balance=>patchAi({balance}))
export function refreshAiBalance(force=false){
  if(ai.open)return billing.refresh(ai.config,force)
}

let msgSeq=0
const msgId=()=>'m'+(++msgSeq)+'_'+Date.now().toString(36)
let runSeq=0
let inited=false

const SYSTEM_PROMPT='你是 PAXALLAX3.2 的 AI 剪辑助手，通过提供的工具直接编辑当前打开的合成工程。规则：\n'+
'1. 用中文简洁回答。开始任务或工程发生变化时先调用 get_project 了解工程、当前帧与图层 id；操作具体图层前可调用 get_layer。不要臆造图层 id。\n'+
'2. 工程时间以帧存储，fps 见 get_project；用户说秒时换算成帧。添加特效、文字预设、转场或冲击前，先用 list_catalog 查询准确的 id / index / 名称。\n'+
'3. 画面坐标左上角为 (0,0)，x 向右增大，y 向下增大（要让图层向上移动请减小 y）；位置默认在画面中心。缩放为百分比，不透明度 0–100，角度单位为度。\n'+
'4. 用户要动画时用 set_keyframe 打关键帧，通常至少两个帧（起点+终点），并用 easing 设置缓动；可用 move_layer 平移图层时间。\n'+
'5. 修改尽量通过工具完成；避免一次添加大量无关图层。完成后简要总结修改了哪些图层、关键帧、特效与时长，并提示可以按空格预览、Ctrl+Z 撤销本轮改动。\n'+
'6. 工具报错时根据错误信息调整参数或先查询目录，不要重复同样的失败调用。工具返回 JSON 文本。'

function pushHistory(wire,role,content){
  const last=wire[wire.length-1]
  if(role==='user'&&last&&last.role==='user'){last.content=last.content+'\n\n'+content;return}
  wire.push({role,content})
}
function initialWire(chatBefore,text){
  const wire=[{role:'system',content:tr(SYSTEM_PROMPT)+'\n'+tr('建模先查 model_inspect，用 model_animate 写入骨骼和动画。Tripo 仅在用户要求云端建模时使用。tripo_request 返回待确认状态时，提醒用户核对后结束本轮，不要索取密钥或重复提交。云端任务和扣点不可撤销。')+'\n\n'+tr('当前工程快照：')+' '+getProjectBrief()}]
  for(const m of chatBefore.slice(-18)){
    if(m.role==='user'&&m.text)pushHistory(wire,'user',m.text)
    else if(m.role==='assistant'&&m.text&&!m.error&&!m.pending)pushHistory(wire,'assistant',m.text)
  }
  pushHistory(wire,'user',text)
  return wire
}

export function setAiPanel(open){patchAi({open:!!open});if(open)refreshAiBalance()}
export function toggleAiPanel(){setAiPanel(!ai.open)}
export function setAiView(view){if(view==='chat'||view==='settings')patchAi({view})}

export async function startMcp(port=ai.config.mcpPort,restart=false){
  if(!native)return
  patchMcp({starting:true,error:''})
  try{
    const info=await call('mcpStart',{port:Number(port),restart:!!restart})
    patchMcp({native:true,running:!!(info&&info.running),port:(info&&info.port)||0,url:(info&&info.url)||'',token:(info&&info.token)||'',starting:false,error:''})
  }catch(e){
    patchMcp({starting:false,running:false,error:e&&e.message?e.message:String(e)})
  }
}
export async function refreshMcp(){
  if(!native)return
  try{
    const info=await call('mcpStatus')
    patchMcp({native:true,running:!!(info&&info.running),port:(info&&info.port)||0,url:(info&&info.url)||'',token:(info&&info.token)||'',starting:false,error:''})
  }catch(e){patchMcp({error:e&&e.message?e.message:String(e)})}
}
export async function restartMcp(port=ai.config.mcpPort){
  if(!native)return
  await startMcp(port,true)
}
async function stopMcp(){
  if(!native)return
  try{
    await call('mcpStop')
    patchMcp({running:false,port:0,url:'',starting:false,error:''})
  }catch(e){patchMcp({error:e&&e.message?e.message:String(e)})}
}

export function saveAiConfig(patch={},opts={}){
  const prev=ai.config
  const next=normalizeAiConfig({...prev,...patch})
  try{localStorage.setItem(STORE_KEY,JSON.stringify(next))}catch{}
  if(!sameBalanceAccount(prev,next))billing.reset()
  patchAi({config:next})
  refreshAiBalance()
  if(native){
    if(!next.mcpEnabled){
      if(ai.mcp.running||prev.mcpEnabled)stopMcp()
    }else if(opts.restartMcp||!prev.mcpEnabled||prev.mcpPort!==next.mcpPort||!ai.mcp.running){
      startMcp(next.mcpPort,!!(opts.restartMcp||(prev.mcpEnabled&&prev.mcpPort!==next.mcpPort)))
    }
  }
  return next
}

export async function testAiConnection(override){
  const config=normalizeAiConfig({...ai.config,...(override||{})})
  const result=await verifyAiConnection(config)
  if(sameBalanceAccount(config,ai.config))refreshAiBalance(true)
  return result
}

export function stopAiRun(){
  if(!ai.running||ai.stopping)return
  ai.stopping=true
  patchAi({stopping:true,status:'正在停止…'})
}

export function clearAiChat(){
  if(ai.running)return false
  patchAi({chat:[],status:''})
  return true
}

export function initAi(){
  if(inited)return
  inited=true
  on('mcpRequest',async data=>{
    let json=''
    try{
      const res=await handleMcpMessage(data&&data.body,runAiTool)
      json=res==null?'':res
    }catch(e){
      json=JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:e&&e.message?e.message:String(e)}})
    }
    try{await call('mcpReply',{rid:data&&data.rid,json})}catch{}
  })
  if(native){
    if(ai.config.mcpEnabled)startMcp(ai.config.mcpPort,false)
    else call('mcpStop').catch(()=>{})
  }else patchMcp({native:false,running:false,starting:false})
}

export async function sendAiPrompt(raw){
  const text=String(raw==null?'':raw).trim()
  if(!text||ai.running)return false
  const runId=++runSeq
  const config=ai.config
  const userEntry={id:msgId(),role:'user',text,at:Date.now()}
  const assistant={id:msgId(),role:'assistant',text:'',steps:[],pending:true,error:'',at:Date.now()}
  const prevChat=ai.chat
  patchAi({open:true,chat:[...prevChat,userEntry,assistant],running:true,stopping:false,status:'正在准备 AI 请求…'})
  let changed=false
  const syncAssistant=()=>{
    if(runId!==runSeq)return
    patchAi({chat:ai.chat.map(m=>m.id===assistant.id?{...assistant,steps:assistant.steps.map(s=>({...s}))}:m)})
  }
  beginBatch()
  try{
    if(!isConfigReady(config))throw Error('请先在「接口与 MCP」中配置 AI 接口地址、模型与 API Key（本地接口可留空 Key）')
    const wire=initialWire(prevChat,text)
    let iterations=0
    let finalText=''
    while(true){
      if(ai.stopping){finalText='已停止本次生成。';break}
      if(iterations>=10)throw Error('工具调用轮次超过上限（10），请把任务拆小后再试')
      patchAi({status:iterations===0?'正在请求 AI 模型…':'正在继续分析…'})
      const reply=await sendChatCompletion(config,wire,toolDefs,{timeoutMs:120000})
      if(runId!==runSeq)return false
      if(ai.stopping){finalText='已停止本次生成。';break}
      const msg=reply&&reply.message?reply.message:{role:'assistant',content:''}
      const calls=Array.isArray(msg.tool_calls)?msg.tool_calls:[]
      if(calls.length){
        iterations++
        wire.push({role:'assistant',content:msg.content||'',tool_calls:calls})
        for(const tc of calls){
          if(ai.stopping)break
          const name=tc.function&&tc.function.name?tc.function.name:''
          const rawArgs=tc.function&&tc.function.arguments
          let args={},parseError=''
          try{args=rawArgs&&String(rawArgs).trim()?JSON.parse(rawArgs):{}}catch(e){parseError='工具参数不是有效 JSON：'+e.message}
          const step={id:msgId(),name,args,status:'running',result:null,error:'',at:Date.now()}
          assistant.steps.push(step);syncAssistant()
          patchAi({status:'正在执行工具：'+name})
          let result=null,error=''
          if(parseError)error=parseError
          else{
            try{result=await runAiTool(name,args);changed=true}
            catch(e){error=e&&e.message?e.message:String(e)}
          }
          step.status=error?'error':'done'
          step.result=result
          step.error=error
          syncAssistant()
          wire.push({role:'tool',tool_call_id:tc.id||('call_'+step.id),content:JSON.stringify(error?{error}:result)})
        }
        if(ai.stopping){finalText='已停止本次生成。';break}
        continue
      }
      finalText=typeof msg.content==='string'?msg.content.trim():''
      if(!finalText)throw Error('AI 返回了空内容，请检查模型名称或接口设置')
      wire.push({role:'assistant',content:finalText})
      break
    }
    assistant.text=finalText
  }catch(e){
    assistant.error=e&&e.message?e.message:String(e)
  }finally{
    assistant.pending=false
    endBatch()
    if(runId===runSeq)syncAssistant()
    patchAi({running:false,stopping:false,status:''})
    if(sameBalanceAccount(config,ai.config))refreshAiBalance(true)
  }
  if(changed)toast('AI 已完成剪辑 · Ctrl+Z 可撤销本轮改动')
  return !assistant.error
}

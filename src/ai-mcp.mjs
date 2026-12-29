// JSON-RPC 2.0 / MCP Streamable HTTP payload handler. Shared by the native MCP server bridge.
import {toolDefs,runAiTool} from './ai-tools.mjs'

const PROTOCOL_VERSIONS=['2024-11-05','2025-03-26','2025-06-18']
const LATEST=PROTOCOL_VERSIONS[PROTOCOL_VERSIONS.length-1]

export function mcpToolList(){
  return toolDefs.map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema}))
}

async function callTool(runner,name,args){
  if(typeof name!=='string'||!name)throw Error('缺少工具名称')
  const input=args&&typeof args==='object'&&!Array.isArray(args)?args:{}
  return runner(name,input)
}

async function handleOne(req,runner){
  if(!req||typeof req!=='object'||Array.isArray(req))return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid Request'}}
  const hasId=Object.prototype.hasOwnProperty.call(req,'id')
  const isNotification=!hasId&&typeof req.method==='string'
  if(typeof req.method!=='string'){
    if(!hasId)return null
    return {jsonrpc:'2.0',id:hasId?req.id:null,error:{code:-32600,message:'Invalid Request'}}
  }
  const id=hasId?req.id:null
  try{
    let result
    switch(req.method){
      case 'initialize':{
        const requested=req.params&&typeof req.params.protocolVersion==='string'?req.params.protocolVersion:''
        result={
          protocolVersion:PROTOCOL_VERSIONS.includes(requested)?requested:LATEST,
          capabilities:{tools:{listChanged:false}},
          serverInfo:{name:'PAXALLAX3.2',version:'3.2.0'},
          instructions:'PAXALLAX3.2 的 AI 剪辑工具。工程以帧为单位；可先调用 get_project 了解工程与图层 id，再添加/修改图层、关键帧、特效、转场与标记。建模前用 model_inspect 查看部件和骨骼，通过 model_animate 调整动画。本地编辑可撤销。tripo_request 仅提议任务，需要用户在界面确认。云端提交和扣点无法撤销，请勿重复请求。'
        }
        break
      }
      case 'ping':result={};break
      case 'tools/list':result={tools:mcpToolList()};break
      case 'resources/list':result={resources:[]};break
      case 'prompts/list':result={prompts:[]};break
      case 'tools/call':{
        const params=req.params||{}
        try{
          const data=await callTool(runner,params.name,params.arguments)
          result={content:[{type:'text',text:JSON.stringify(data)}],isError:false}
        }catch(e){
          result={content:[{type:'text',text:e&&e.message?e.message:String(e)}],isError:true}
        }
        break
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
      case 'notifications/progress':
      case 'notifications/roots/list_changed':
        return null
      default:
        if(isNotification)return null
        return {jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found: '+req.method}}
    }
    if(isNotification)return null
    return {jsonrpc:'2.0',id,result}
  }catch(e){
    if(isNotification)return null
    return {jsonrpc:'2.0',id,error:{code:-32603,message:e&&e.message?e.message:String(e)}}
  }
}

export async function handleMcpMessage(raw,runner=runAiTool){
  let req
  try{req=JSON.parse(String(raw??''))}catch{
    return JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})
  }
  if(Array.isArray(req)){
    if(!req.length)return JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid Request'}})
    const out=[]
    for(const item of req){
      const res=await handleOne(item,runner)
      if(res!==null)out.push(res)
    }
    return out.length?JSON.stringify(out):null
  }
  const res=await handleOne(req,runner)
  return res===null?null:JSON.stringify(res)
}

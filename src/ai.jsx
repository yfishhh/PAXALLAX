import React,{useState,useEffect,useRef} from 'react'
import {Sparkles,X,Send,Square,Trash2,Copy,Check,Loader2,Bot,KeyRound,Server,RefreshCw,PlugZap} from 'lucide-react'
import {useStudio} from './state.mjs'
import {useAi,getAi,setAiPanel,setAiView,saveAiConfig,sendAiPrompt,stopAiRun,clearAiChat,testAiConnection,AI_PRESETS,isConfigReady} from './ai.mjs'
import {Button,Switch} from './ui.jsx'
import {copyText} from './crash.mjs'

function pretty(value){
  if(value===undefined)return '（无）'
  try{
    const text=JSON.stringify(value,null,2)
    return text==null?'（无）':text.length>5000?text.slice(0,5000)+'\n…':text
  }catch{return String(value)}
}

function Message({m,ai}){
  if(m.role==='user')return <div className="aiMsg user" translate="no">{m.text}</div>
  return <div className={'aiMsg assistant'+(m.error?' hasError':'')}>
    <div className="aiMsgMeta"><Sparkles size={11}/> AI 剪辑助手</div>
    {m.steps&&m.steps.length>0&&<div className="aiSteps">
      {m.steps.map(st=><details key={st.id} className={'aiStep '+st.status}>
        <summary>
          {st.status==='running'?<Loader2 size={12} className="aiSpin"/>:st.status==='error'?<X size={12}/>:<Check size={12}/>}
          <span className="aiStepName">{st.name||'工具调用'}</span>
          <span className="aiStepState">{st.status==='running'?'执行中':st.status==='error'?'失败':'完成'}</span>
        </summary>
        <pre>参数：{literal(pretty(st.args))}{'\n'}{st.error?'错误：':'结果：'}{literal(st.error||pretty(st.result))}</pre>
      </details>)}
    </div>}
    {m.text&&<div className="aiMsgText" translate="no">{m.text}</div>}
    {m.pending&&<div className="aiTyping"><Loader2 size={13} className="aiSpin"/><span>{ai.status||'正在思考…'}</span></div>}
    {m.error&&<div className="aiError" role="alert">{m.error}</div>}
  </div>
}

const SUGGESTIONS=[
  '先读取工程结构，再给当前选中图层添加柔光并制作轻微缩放动画',
  '做一段 3 秒开场：添加文字标题「逐光」，从下方淡入并带缓动',
  '在播放头附近添加一个转场，并把工程打点整理到节拍上'
]

function ChatView(){
  const ai=useAi()
  const [draft,setDraft]=useState('')
  const listRef=useRef(null)
  const ready=isConfigReady(ai.config)
  useEffect(()=>{
    const el=listRef.current
    if(el)el.scrollTop=el.scrollHeight
  },[ai.chat,ai.running,ai.status])
  async function submit(text){
    const value=String(text===undefined?draft:text).trim()
    if(!value||ai.running)return
    if(!ready){setAiView('settings');return}
    setDraft('')
    try{await sendAiPrompt(value)}catch{}
  }
  return <div className="aiBody">
    {!ready&&<div className="aiSetup" role="status">
      <KeyRound size={14}/>
      <span>尚未配置 AI 接口。填写 API Key 与模型后即可让 AI 帮你剪辑。</span>
      <Button kind="soft" onClick={()=>setAiView('settings')}>去配置</Button>
    </div>}
    <div className="aiMessages" ref={listRef} role="log" aria-label="AI 对话记录">
      {ai.chat.length===0?<div className="aiEmpty">
        <div className="aiEmptyMark"><Sparkles size={20}/></div>
        <b>让 AI 直接操作时间轴</b>
        <p>通过内置 MCP 工具读取工程、添加图层与关键帧、套用特效与转场。所有修改都可以一步撤销。</p>
        <div className="aiSuggest" aria-label="示例指令">
          {SUGGESTIONS.map((text,i)=><button type="button" key={i} onClick={()=>submit(text)}>{text}</button>)}
        </div>
      </div>:ai.chat.map(m=><Message key={m.id} m={m} ai={ai}/>)}
    </div>
    <div className="aiComposer">
      <div className="aiComposerRow">
        <textarea aria-label="AI 指令" value={draft} rows={3}
          placeholder={ready?'描述你想怎么剪，例如：给选中的图层加柔光，并让标题从下方淡入…（Ctrl+Enter 发送）':'请先在「接口与 MCP」配置 AI 接口…'}
          onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();submit()}}}/>
        {ai.running
          ?<Button icon={Square} tip="停止生成" kind="soft" onClick={stopAiRun}>停止</Button>
          :<Button icon={Send} tip="发送指令" kind="solid" disabled={!draft.trim()} onClick={()=>submit()}>发送</Button>}
      </div>
      <div className="aiFootNote">
        <Button icon={Trash2} tip="清空对话" size={13} disabled={ai.running||!ai.chat.length} onClick={clearAiChat}/>
        <span>Ctrl+Enter 发送 · 本轮改动可用 Ctrl+Z 一次撤销</span>
      </div>
    </div>
  </div>
}

function SettingsView(){
  const ai=useAi()
  const [form,setForm]=useState(()=>({...getAi().config}))
  const [showKey,setShowKey]=useState(false)
  const [testState,setTestState]=useState({busy:false,ok:null,msg:''})
  const [saved,setSaved]=useState('')
  const [formError,setFormError]=useState('')
  const [copied,setCopied]=useState(false)
  useEffect(()=>{setForm({...ai.config})},[ai.config])
  function change(key,value){
    setForm(f=>({...f,[key]:value}))
    setSaved('');setFormError('')
  }
  function pickPreset(id){
    const p=AI_PRESETS.find(x=>x.id===id)
    if(!p)return
    setForm(f=>({...f,preset:id,protocol:p.protocol,baseUrl:p.baseUrl,model:p.model}))
    setSaved('');setFormError('')
  }
  function portValue(){
    const port=Number(form.mcpPort)
    if(!Number.isInteger(port)||port<0||port>65535)throw Error('MCP 端口需为 0–65535 的整数（0 表示自动分配）')
    return port
  }
  function applyConfig(opts={}){
    try{
      const port=portValue()
      if(form.baseUrl&&!/^https?:\/\//i.test(String(form.baseUrl).trim()))throw Error('AI 接口地址需以 http:// 或 https:// 开头')
      setFormError('')
      const savedConfig=saveAiConfig({...form,mcpPort:port},opts)
      setForm({...savedConfig})
      setSaved(opts.restartMcp?'已保存并重启 MCP':'已保存')
      return true
    }catch(e){
      setFormError(e&&e.message?e.message:String(e))
      return false
    }
  }
  async function runTest(){
    setTestState({busy:true,ok:null,msg:'正在测试连接…'})
    try{
      const res=await testAiConnection(form)
      setTestState({busy:false,ok:true,msg:res.message||'连接成功'})
    }catch(e){
      setTestState({busy:false,ok:false,msg:e&&e.message?e.message:String(e)})
    }
  }
  const port=Number(form.mcpPort)
  const canCopy=!!(ai.mcp.running&&ai.mcp.url&&ai.mcp.token)
  const mcpConfig=canCopy?JSON.stringify({mcpServers:{paxallax:{type:'http',url:ai.mcp.url,headers:{Authorization:'Bearer '+ai.mcp.token}}}},null,2):''
  function copyMcp(){
    if(!canCopy)return
    copyText(mcpConfig)
    setCopied(true)
    setTimeout(()=>setCopied(false),1800)
  }
  return <div className="aiSettings">
    <div className="aiSection">
      <h3>AI 接口</h3>
      <label className="aiField"><span>服务预设</span>
        <select aria-label="AI 服务预设" value={form.preset} onChange={e=>pickPreset(e.target.value)}>
          {AI_PRESETS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="aiField"><span>接口协议</span>
        <select aria-label="AI 协议" value={form.protocol} onChange={e=>change('protocol',e.target.value)}>
          <option value="openai">OpenAI 兼容接口（Chat Completions）</option>
          <option value="anthropic">Anthropic Claude（Messages）</option>
        </select>
      </label>
      <label className="aiField"><span>接口地址</span>
        <input className="textInput" aria-label="AI 接口地址" value={form.baseUrl} spellCheck={false}
          placeholder="https://api.deepseek.com/v1" onChange={e=>change('baseUrl',e.target.value)}/>
      </label>
      <label className="aiField"><span>模型</span>
        <input className="textInput" aria-label="AI 模型" value={form.model} spellCheck={false}
          placeholder="deepseek-chat" onChange={e=>change('model',e.target.value)}/>
      </label>
      <label className="aiField"><span>API Key</span>
        <div className="aiKeyRow">
          <input className="textInput" type={showKey?'text':'password'} aria-label="AI API Key" autoComplete="off" spellCheck={false}
            value={form.apiKey} placeholder="sk-…" onChange={e=>change('apiKey',e.target.value)}/>
          <Button kind="soft" size={13} onClick={()=>setShowKey(v=>!v)}>{showKey?'隐藏':'显示'}</Button>
        </div>
      </label>
      <p className="aiHint">API Key 仅保存在本机设置中，由 PAXALLAX3.0 桌面端直接请求你填写的接口；不会写入工程、日志或 MCP 响应。本地接口（localhost / 127.0.0.1）可留空 Key。</p>
      <div className="aiButtons">
        <Button kind="solid" onClick={()=>applyConfig()}>保存设置</Button>
        <Button kind="soft" icon={PlugZap} disabled={testState.busy} onClick={runTest}>{testState.busy?'测试中…':'测试连接'}</Button>
        {saved&&<span className="aiTestResult ok" role="status">{saved}</span>}
      </div>
      {formError&&<div className="aiTestResult error" role="alert">{formError}</div>}
      {testState.msg&&<div className={'aiTestResult '+(testState.ok===true?'ok':testState.ok===false?'error':'')} role="status">{testState.msg}</div>}
    </div>

    <div className="aiSection">
      <h3><Server size={13}/> 本机 MCP 工具服务</h3>
      <div className="aiMcpLine">
        <div className="aiMcpStatus">
          <span className={'aiDot'+(ai.mcp.running?' on':'')}/>
          <span>{!ai.mcp.native?'仅 PAXALLAX3.0 桌面版可用':ai.mcp.starting?'正在启动…':ai.mcp.running?'运行中 · 127.0.0.1:'+ai.mcp.port:ai.mcp.error?'未启动：'+ai.mcp.error:'未启动'}</span>
        </div>
        <Button icon={RefreshCw} tip="保存并重启 MCP 服务" disabled={!ai.mcp.native||ai.mcp.starting||!form.mcpEnabled} onClick={()=>applyConfig({restartMcp:true})}/>
      </div>
      <div className="aiSwitchRow">
        <Switch checked={!!form.mcpEnabled} label="启用本机 MCP 服务" onChange={v=>change('mcpEnabled',v)}/>
        <span>启用本机 MCP 服务（随应用启动，仅监听 127.0.0.1）</span>
      </div>
      <label className="aiField"><span>端口（0 为自动分配）</span>
        <input className="textInput" type="number" min="0" max="65535" aria-label="MCP 端口" value={form.mcpPort}
          onChange={e=>change('mcpPort',e.target.value===''?'':Math.max(0,Math.min(65535,Math.round(Number(e.target.value)||0))))}/>
      </label>
      {ai.mcp.running&&<>
        <label className="aiField"><span>MCP 地址（Streamable HTTP）</span>
          <input className="textInput" readOnly aria-label="MCP 服务地址" value={ai.mcp.url}/>
        </label>
        <label className="aiField"><span>本机访问令牌</span>
          <input className="textInput" readOnly aria-label="MCP 访问令牌" value={ai.mcp.token}/>
        </label>
        <details className="aiMcpDetails">
          <summary>外部客户端配置示例</summary>
          <pre className="aiCode">{mcpConfig}</pre>
        </details>
        <div className="aiButtons">
          <Button icon={copied?Check:Copy} tip="复制 MCP 配置" kind="soft" onClick={copyMcp}>{copied?'已复制':'复制 MCP 配置'}</Button>
        </div>
      </>}
      <p className="aiHint">MCP 服务只接受本机回环连接，请求需携带上方令牌。外部 AI 客户端（如 Claude Desktop、Cursor、Claude Code 等支持 Streamable HTTP 的 MCP 客户端）可连接该地址，直接调用与内置助手相同的剪辑工具；PAXALLAX3.0 关闭后服务自动停止。</p>
    </div>
    <p className="aiHint">AI 与外部 MCP 客户端的修改会进入撤销历史；内置助手的一轮任务合并为一步，按 Ctrl+Z 可整体撤销。</p>
  </div>
}

export function AiPanel(){
  const s=useStudio('shell'),ai=useAi()
  if(s.home||!ai.open)return null
  const mcpLabel=ai.mcp.running?'MCP 已连接 · '+ai.mcp.port:ai.mcp.native?(ai.mcp.starting?'MCP 启动中':'MCP 未启动'):'MCP 桌面版可用'
  return <aside className="aiPanel" role="complementary" aria-label="AI 剪辑助手">
    <div className="aiHead">
      <div className="aiTitle"><span className="aiMark"><Sparkles size={14}/></span><b>AI 剪辑助手</b></div>
      <span className={'aiMcpMini'+(ai.mcp.running?' on':'')} title={mcpLabel}>{ai.mcp.running?'MCP '+ai.mcp.port:'MCP'}</span>
      <div className="aiTabs" role="group" aria-label="AI 面板视图">
        <button type="button" aria-pressed={ai.view==='chat'} onClick={()=>setAiView('chat')}>对话</button>
        <button type="button" aria-pressed={ai.view==='settings'} onClick={()=>setAiView('settings')}>接口与 MCP</button>
      </div>
      <Button icon={X} tip="关闭 AI 面板" size={15} onClick={()=>setAiPanel(false)}/>
    </div>
    {ai.view==='chat'?<ChatView/>:<SettingsView/>}
  </aside>
}

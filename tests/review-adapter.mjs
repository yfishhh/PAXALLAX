// Adapter-wide measurements are diagnostic only. Do not select test
// rounds by utilization or record process names, window titles or paths.
import fs from 'node:fs'
import path from 'node:path'
const scenes={poster:'静态图文','1080p60':'1080p60',optical:'光流慢放',lyrics:'歌词 PV','3d':'三维灯光','4k60':'4K60'}

// Only retain numeric diagnostics and known scene identifiers. A partial or
// unrecognised log still counts as an interruption, never as a timed pass.
export function interruptedLoop(file,log){
  const id=/^(-?\d+)-(old|new)-\d{8}-\d{6}-\d{3}\.log$/.exec(file)
  const msg=log.split(/\r?\n/).find(line=>line.includes('"ERR loop timeout '))
  if(!id||!msg)return null
  try{
    const line=JSON.parse(msg.slice(msg.indexOf('"ERR '))).split(' Error:')[0]
    const info=/^ERR loop timeout ([a-z0-9]+) (.+)$/.exec(line)
    if(!info||!Object.hasOwn(scenes,info[1]))return null
    const {cold,loops,updates,detail:{ready}}=JSON.parse(info[2])
    if(!Number.isFinite(cold)||cold<0||![loops,updates,ready].every(n=>Number.isSafeInteger(n)&&n>=0))return null
    return {pass:Number(id[1]),side:id[2],scene:info[1],cold,loops,updates,ready}
  }catch{return null}
}
export function adapterSummary(dir){
  const traces=fs.readdirSync(dir).filter(n=>/^adapter-\d{8}-\d{6}-\d{3}\.csv$/.test(n))
  if(!traces.length)return null
  const values=[]
  for(const trace of traces){
    const text=fs.readFileSync(path.join(dir,trace),'utf8')
    for(const row of text.split(/\r?\n/)){
      const fields=row.split(',').map(v=>v.trim())
      if(fields.length!==7||!fields[3]||!fields[4])continue
      const load=Number(fields[3]),mb=Number(fields[4])
      if(Number.isFinite(load)&&load>=0&&load<=100&&Number.isFinite(mb)&&mb>0)values.push([load,mb])
    }
  }
  if(!values.length)return null
  const loads=values.map(v=>v[0]).sort((a,b)=>a-b)
  const rank=p=>loads[Math.ceil(p*loads.length)-1]
  const missed=path.join(dir,'interrupted')
  const files=fs.existsSync(missed)?fs.readdirSync(missed).filter(n=>n.endsWith('.log')):[]
  const timeouts=files.map(name=>interruptedLoop(name,fs.readFileSync(path.join(missed,name),'utf8'))).filter(Boolean)
  return {sessions:traces.length,samples:loads.length,median:rank(.50),p95:rank(.95),
    high:loads.filter(n=>n>=90).length,peakMiB:values.reduce((m,row)=>Math.max(m,row[1]),0),
    interrupted:files.length,...(timeouts.length?{timeouts}:{})}
}
export function describeAdapter(a){
  if(!a)return ''
  const interruptions=(a.timeouts||[]).map(q=>'第 '+q.pass+' 轮'+(q.side==='old'?'旧版':'新版')+scenes[q.scene]+
    '冷启动用时 '+q.cold+' ms。触发循环超时时，连续就绪 '+q.ready+' 帧，已观察 '+q.updates+' 次刷新、'+q.loops+' 圈。')
  if(interruptions.length)interruptions.push('循环检查的 15 秒时限从请求起播算起，包含冷启动。超时并不一定代表播放中断。')
  return '一秒回看对照期间约每秒读取一次显卡整体负载。共 '+a.samples+' 个有效样本，使用率中位数 '+a.median+
    '%，第 95 百分位 '+a.p95+'%，其中 '+a.high+' 次在 90% 以上。全设备已用显存峰值 '+a.peakMiB+
    ' MiB，包含系统及其他程序。统计未按显卡忙闲挑选样本。'+(a.interrupted?
    '本批另有 '+a.interrupted+' 次未完成的进程，保留原日志，按相同输入补跑，表中只汇总完整轮次。':'')+(interruptions.length?'\n\n'+interruptions.join(''):'')
}


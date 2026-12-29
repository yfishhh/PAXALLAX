// Opt-in diagnostics. Split elapsed-time queries into non-overlapping
// regions at scope changes. Fold those regions up through nested layers.
// A disjoint or unavailable timer always falls back to labelled CPU time.
const now=()=>performance.now()
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function bucket(kind,id,name,compId){
  return {kind,id,name,compId,cpu:0,gpu:0,calls:0,children:new Map()}
}
function fold(node,timer){
  const children=[...node.children.values()].map(row=>fold(row,timer)).sort((a,b)=>b.ms-a.ms)
  const ms=node[timer]+children.reduce((n,row)=>n+row.ms,0)
  return {...node,children,ms}
}
export class RenderTrace{
  constructor(gl){
    this.gl=gl
    this.ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
    if(this.ext&&gl.getParameter(this.ext.GPU_DISJOINT_EXT))this.ext=null
    this.stack=[bucket('frame','','')]
    this.queries=[]
    this.open()
  }
  open(){
    if(this.ext){
      if(this.queries.length>=1400)this.ext=null
      else{
        const gl=this.gl,query=gl.createQuery()
        if(!query)this.ext=null
        else{
          this.queries.push({query,owner:this.stack.at(-1)})
          gl.beginQuery(this.ext.TIME_ELAPSED_EXT,query)
          this.running=true
        }
      }
    }
    this.since=now()
  }
  stop(){
    if(this.since==null)return
    this.stack.at(-1).cpu+=now()-this.since
    this.since=null
    if(this.running){
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
      this.running=false
    }
  }
  push(kind,id,name,compId){
    this.stop()
    const parent=this.stack.at(-1)
    let group=parent.children.get(id)
    if(!group){group=bucket(kind,id,name,compId);parent.children.set(id,group)}
    group.calls++
    this.stack.push(group)
    this.open()
  }
  layer(l){this.push('layer',l.id,l.name,l.type==='comp'?l.compId:undefined)}
  effect(fx,names){
    this.push('effect','fx/'+fx.map(f=>f.id).join('/'),fx.map(f=>names[f.type]?.[0]||f.type).join(' + '))
  }
  hit(){this.stack.at(-1).frozen=true}
  pop(){
    this.stop()
    this.stack.pop()
    this.open()
  }
  async resolve(signal){
    this.stop()
    const {gl,ext,queries}=this,until=now()+650
    let gpu=ext&&queries.length>0
    while(gpu&&!gl.getQueryParameter(queries.at(-1).query,gl.QUERY_RESULT_AVAILABLE)){
      signal.throwIfAborted()
      if(now()>=until||gl.isContextLost()){gpu=false;break}
      await delay(4)
    }
    if(gpu&&!gl.getParameter(ext.GPU_DISJOINT_EXT)){
      for(const {query,owner} of queries)owner.gpu+=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6
      const report=fold(this.stack[0],'gpu')
      if(report.ms>0&&Number.isFinite(report.ms))return {...report,timer:'GPU'}
    }
    return {...fold(this.stack[0],'cpu'),timer:'CPU'}
  }
  dispose(){
    this.stop()
    for(const {query} of this.queries)this.gl.deleteQuery(query)
    this.queries.length=0
  }
}

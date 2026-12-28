import {clamp} from './math.mjs'
import {layer,textLayerName} from './project.mjs'

export const speechLanguages={auto:'自动识别',zh:'普通话',yue:'粤语',en:'英语',ja:'日语',ko:'韩语',es:'西班牙语',fr:'法语',de:'德语',ru:'俄语',it:'意大利语',pt:'葡萄牙语'}
export const msToClock=(ms,format='srt')=>{
  const digits=(n,size=2)=>String(n).padStart(size,'0')
  let m=Math.max(0,Math.round(ms))
  if(format==='lrc'){m=Math.round(m/10);return digits(Math.floor(m/6000))+':'+digits(Math.floor(m/100)%60)+'.'+digits(m%100)}
  return digits(Math.floor(m/3600000))+':'+digits(Math.floor(m/60000)%60)+':'+digits(Math.floor(m/1000)%60)+','+digits(m%1000,3)
}
export function captionText(rows,format='srt'){
  const valid=rows.filter(q=>q.text.trim()&&q.end>q.start&&q.end>0)
  return valid.map((q,i)=>format==='lrc'?'['+msToClock(q.start,format)+']'+q.text.trim().replace(/\s*\n\s*/g,' '):
    (i+1)+'\r\n'+msToClock(q.start)+' --> '+msToClock(q.end)+'\r\n'+q.text.trim().replace(/\r?\n/g,'\r\n')).join(format==='lrc'?'\r\n':'\r\n\r\n')+'\r\n'
}
// Returned token strings can split a multibyte character. Always preserve the
// decoded segment text and only use matching tokens to anchor its time map.
function tokenMap(s,start,end,tokens){
  const letters=Array.from(s),n=letters.length,points=[[0,0]]
  let cursor=0
  for(const [token,from] of tokens||[]){
    if(!token.trim()||token.includes('\ufffd')||from<start||from>=end)continue
    const i=s.indexOf(token.trim(),cursor)
    if(i<0)continue
    const k=Array.from(s.slice(0,i)).length,t=(from-start)/(end-start)
    cursor=i+token.trim().length
    if(k>points.at(-1)[0]&&t>points.at(-1)[1]&&t<.995)points.push([k,t])
  }
  points.push([n,1])
  let i=0
  return letters.map((_,j)=>{
    while(j>=points[i+1][0])i++
    const [a,x]=points[i],[b,y]=points[i+1]
    return x+(j-a)/(b-a)*(y-x)
  })
}
export function speechRows(raw,offset=0,speed=1,limit=Infinity){
  const list=[]
  for(const row of raw){
    const text=String(row.text||'').trim()
    if(!text||!Number.isFinite(row.start+row.end)||!/\p{L}|\p{N}/u.test(text)||/^\s*[\[(【] *(?:music|applause|silence|音乐|掌声|無音|音楽|伴奏|空白) *[\])】]\s*$/i.test(text))continue
    const start=Math.max(0,list.at(-1)?.end||0,Math.round(offset+row.start/speed))
    const end=Math.min(limit,Math.round(offset+row.end/speed))
    if(end<=start)continue
    const timing=tokenMap(text,row.start,row.end,row.tokens)
    list.push({text,start,end,score:row.score??1,timing})
  }
  return list
}
export function checkCaptions(rows){
  if(!rows.length)return '没有可用的字幕'
  for(let i=0;i<rows.length;i++){
    const r=rows[i]
    if(!r.text.trim())return '第 '+(i+1)+' 句为空，请补充文字或删除这一行'
    if(r.text.length>3000)return '第 '+(i+1)+' 句太长，请拆分成短句'
    if(!Number.isFinite(r.start+r.end)||r.start<0||r.start>=r.end)return '第 '+(i+1)+' 句的结束时间应晚于开始时间'
    if(i&&r.start<rows[i-1].end)return '第 '+i+' 句和下一句的时间重叠'
  }
  return ''
}
export function timedCaptions(p,rows,style='plain',height=.84,base={}){
  const error=checkCaptions(rows)
  if(error)throw Error(error)
  if(rows.length+p.layers.length>10000)throw Error('字幕太多，请按工作区分段识别')
  return rows.map((q,i)=>{
    const f=t=>Math.max(0,Math.round(t*p.fps/1000))
    const start=f(q.start),end=Math.max(start+1,f(q.end))
    if(end>2160000)throw Error('字幕时间超出工程长度上限')
    if(i+1<rows.length&&end>f(rows[i+1].start))throw Error('第 '+(i+1)+' 句不足一帧，请合并或调整时间')
    const size=Math.max(10,Math.round(Math.min(p.height*.052,p.width*.88/Math.max(1,...q.text.split('\n').map(a=>Array.from(a).reduce((k,b)=>k+(/[ -~]/.test(b)?.56:1),0))))))
    const starts=q.timing?.length===Array.from(q.text).length?q.timing:null
    const karaoke=style==='karaoke',dur=(end-start)/p.fps
    return layer({...p,frames:Math.max(end,p.frames)},'text',start,{
      size,name:textLayerName(q.text),text:q.text.trim(),y:Math.round(p.height*height),end,three:false,weight:600,
      anim:karaoke?'karaoke':'none',out:'none',fill:karaoke?'#ffbe65':'#ffffff',stroke:Math.max(1,size*.046),
      tracking:0,outline:'#080808',...base,animDur:karaoke?dur:Math.min(base.animDur||.4,dur*.6),
      outDur:Math.min(base.outDur||0,dur*.25),...(karaoke&&starts?{lyricTime:starts.map(t=>Math.round(t*1e5)/1e5)}:{})
    })
  })
}
const letters=s=>Array.from(s.toLowerCase()).filter(c=>/[\p{L}\p{N}]/u.test(c))
// Monotone grapheme alignment. Only replace text supplied by the person
// editing the project. Neither phrases nor missing verses are generated.
export function alignLyrics(rows,copy){
  const lines=copy.split(/\r?\n/).map(s=>s.trim().replace(/^(?:\[\d+:\d+(?:\.\d+)?\])+/,'').trim()).filter(s=>letters(s).length)
  const words=lines.map(letters),ref=words.flat(),source=[]
  for(const row of rows){
    const chars=Array.from(row.text)
    chars.forEach((ch,i)=>{
      const t=row.timing?.length===chars.length?row.timing[i]:i/chars.length
      for(const c of letters(ch))source.push({c,time:row.start+t*(row.end-row.start)})
    })
  }
  const m=ref.length,n=source.length
  if(!n||!m)throw Error('请先识别人声，再粘贴要对齐的歌词')
  if(m*n>30000000)throw Error('歌词过长，请按工作区分段对齐')
  let prev=Float32Array.from({length:n+1},(_,i)=>i),cur=new Float32Array(n+1)
  const route=new Uint8Array((n+1)*(m+1))
  for(let i=1;i<=m;i++){
    cur[0]=i
    for(let j=1;j<=n;j++){
      const diagonal=prev[j-1]+(ref[i-1]===source[j-1].c?0:1.15)
      const north=prev[j]+1,west=cur[j-1]+1
      const v=Math.min(diagonal,north,west)
      route[i*(n+1)+j]=v===diagonal?1:v===north?2:3
      cur[j]=v
    }
    const a=prev;prev=cur;cur=a
  }
  let i=m,j=n
  const anchors=[]
  while(i&&j){
    const dir=route[i*(n+1)+j]
    if(dir===1){
      if(ref[i-1]===source[j-1].c)anchors.push([i-1,source[j-1].time])
      i--;j--
    }else if(dir===2)i--
    else j--
  }
  const fraction=anchors.length/m
  if(fraction<.23)throw Error('匹配到的字太少，请确认歌词与识别区间对应')
  anchors.reverse()
  if(anchors[0][0])anchors.unshift([0,rows[0].start])
  anchors.push([m,rows.at(-1).end])
  let q=0
  const map=Array.from({length:m+1},(_,i)=>{
    while(q<anchors.length-2&&anchors[q+1][0]<i)q++
    const [a,x]=anchors[q],[b,y]=anchors[q+1]
    return Math.round(x+(y-x)*(i-a)/(b-a))
  })
  let k=0
  const result=lines.map((text,i)=>{
    const start=map[k],stop=map[k+words[i].length]
    const last=map[k+words[i].length-1]
    const end=Math.min(stop,rows.find(q=>q.start<=last&&q.end>last)?.end??stop)
    const timing=Array.from(text).map(ch=>{
      const at=map[k]
      k+=letters(ch).length
      return clamp((at-start)/Math.max(1,end-start),0,.999)
    })
    return {text,start,end,timing,score:fraction}
  })
  if(checkCaptions(result))throw Error('部分歌词未能定位，请缩小范围后重试')
  return {rows:result,fraction}
}

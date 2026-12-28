// The LRU map changes its order even on a cache hit. Keep the actual set of
// completed timestamps indexed separately, as disjoint half-open intervals.
// One sequential sweep normally needs one interval (two across a loop).
export class ReadyRanges{
  constructor(){this.runs=[]}
  // First run whose end is strictly greater than f.
  index(f){
    let lo=0,hi=this.runs.length
    while(lo<hi){
      const m=(lo+hi)>>>1
      if(this.runs[m][1]<=f)lo=m+1
      else hi=m
    }
    return lo
  }
  at(f){
    const entry=this.runs[this.index(f)]
    return entry&&entry[0]<=f?entry:null
  }
  add(f){
    const a=this.runs,i=this.index(f),left=a[i-1],right=a[i]
    if(right&&right[0]<=f)return
    if(left?.[1]===f){
      if(right?.[0]===f+1){
        left[1]=right[1];a.splice(i,1)
      }else left[1]=f+1
    }else if(right?.[0]===f+1)right[0]=f
    else a.splice(i,0,[f,f+1])
  }
  remove(f){
    const a=this.runs,i=this.index(f),run=a[i]
    if(!run||run[0]>f)return
    if(run[0]===f){
      if(run[1]===f+1)a.splice(i,1)
      else run[0]++
    }else{
      if(run[1]>f+1)a.splice(i+1,0,[f+1,run[1]])
      run[1]=f
    }
  }
  count(from,limit=Infinity){
    const hit=this.at(from)
    return hit?Math.min(limit,hit[1]-from):0
  }
  // Never bridge a missing frame. A few isolated live draws have value for
  // scrubbing, but do not yet form a playable strip in the ruler.
  visible(start,end,loop,minLength=3){
    const first=loop&&this.at(start),last=loop&&this.at(end-1)
    const joined=first&&last&&first!==last&&first[1]-start+end-last[0]>=minLength
    return this.runs.filter(run=>run[1]-run[0]>=minLength||
      (run[0]<=start&&run[1]>=end)||joined&&(run===first||run===last))
  }
}

// CPU/disk indexes may contain many thousands of frames. Keep their runs
// incrementally too, so a playback tick visits boundaries, never all files.
export class LocalFrameIndex extends Map{
  constructor(){
    super()
    this.ranges=new ReadyRanges()
  }
  set(f,item){
    if(!this.has(f))this.ranges.add(f)
    return super.set(f,item)
  }
  touch(f){
    const item=this.get(f)
    if(item){super.delete(f);super.set(f,item)}
    return item
  }
  delete(f){
    if(!super.delete(f))return false
    this.ranges.remove(f)
    return true
  }
  clear(){super.clear();this.ranges=new ReadyRanges()}
}
// Return (memory union disk) minus immediately displayable GPU runs.
export function localOnly(memory,disk,ready){
  const a=memory.ranges.runs,b=disk.ranges.runs,runs=ready.runs
  let i=0,j=0,k=0,until=0
  const result=[]
  const push=(x,y)=>{
    if(y<=x)return
    const previous=result.at(-1)
    if(previous?.[1]===x)previous[1]=y
    else result.push([x,y])
  }
  while(i<a.length||j<b.length){
    const [first,last]=j>=b.length||i<a.length&&a[i][0]<=b[j][0]?a[i++]:b[j++]
    let x=Math.max(first,until)
    if(x>=last)continue
    until=last
    while(k<runs.length&&runs[k][1]<=x)k++
    while(k<runs.length&&runs[k][0]<last){
      push(x,runs[k][0])
      x=Math.max(x,runs[k][1])
      if(x>=last)break
      k++
    }
    push(x,last)
  }
  return result
}

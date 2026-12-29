const preference='pax-autosave-v1'
export function autoOptions(value){
  const n=Number(value?.minutes)
  return {enabled:value?.enabled===true,minutes:Number.isInteger(n)&&n>=1&&n<=120?n:5}
}
export function readAutoOptions(){
  try{return autoOptions(JSON.parse(localStorage.getItem(preference)))}catch{return autoOptions()}
}
export function writeAutoOptions(options){
  try{localStorage.setItem(preference,JSON.stringify(options));return true}catch{return false}
}

// One timer per dirty session, measured from the first unsaved edit.
// Continued editing must not push the deadline back indefinitely.
export function autoSaveClock(onDue,timers=globalThis){
  let timer=null,session=null
  function cancel(){
    if(timer!=null)timers.clearTimeout(timer)
    timer=null;session=null
  }
  function start(epoch,delay){
    if(timer!=null&&session===epoch)return
    cancel()
    session=epoch
    timer=timers.setTimeout(()=>{
      if(session!==epoch)return
      timer=null;session=null;onDue(epoch)
    },delay)
  }
  return {start,cancel}
}

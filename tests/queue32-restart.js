window.testStatus='Restored queue'
;(async()=>{
  const t=window.testStudio,wait=ms=>new Promise(ok=>setTimeout(ok,ms))
  const read=async title=>(await t.call('queueList')).items.find(r=>r.title===title)
  const check=(value,message)=>{if(!value)throw Error(message)}
  check(t.get().home,'Not at home')
  check((await read('Orbit'))?.state==='done','Completed job lost')
  check((await read('Interrupted'))?.state==='interrupted','Expected interruption flag')
  check((await read('Recover'))?.state==='failed','Expected failure record')
  const meta=(await t.listShots()).find(m=>m.name==='Portable')
  check(meta&&!meta.archived,'Shot collection lost')
  for(const title of ['Interrupted','Recover']){
    const task=await read(title)
    await t.call('queueAction',{key:task.key,action:'retry'})
    const start=performance.now()
    while(true){
      await wait(150)
      const row=await read(title)
      if(row.state==='done')break
      if(row.state==='failed'||performance.now()-start>20000)throw Error(title+' '+row.state+' '+row.error)
    }
    window.testStatus=title+' completed on retry'
    await wait(350)
  }
  window.testStatus='ok'
})().catch(e=>window.testStatus='ERR '+e.message+' '+e.stack)

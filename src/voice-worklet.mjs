// A mono input and a silent output keep the capture graph alive. No microphone
// signal ever goes to the speakers. The audio thread owns sample positions.
class VoiceInput extends AudioWorkletProcessor{
  constructor({processorOptions:{start,limit}}){
    super()
    this.start=start;this.limit=limit;this.total=0
    this.offset=0;this.block=new Int16Array(2048);this.done=false
    this.port.onmessage=({data})=>{if(data==='finish')this.finish()}
  }
  flush(){
    if(!this.offset)return
    const samples=this.block.subarray(0,this.offset)
    this.port.postMessage({samples},[samples.buffer])
    this.offset=0;this.block=new Int16Array(2048)
  }
  finish(){
    if(this.done)return
    this.done=true
    this.flush()
    this.port.postMessage({done:true,total:this.total})
  }
  process(inputs,outputs){
    if(this.done)return false
    const input=inputs[0][0],n=outputs[0][0].length
    const first=Math.max(0,this.start-currentFrame)
    for(let i=first;i<n;i++){
      const sample=input?.[i]||0
      this.block[this.offset++]=Math.max(-32768,Math.min(32767,Math.round(sample*32768)))
      if(this.offset===this.block.length)this.flush()
      if(++this.total===this.limit){this.finish();return false}
    }
    return true
  }
}
registerProcessor('pax-voice-input',VoiceInput)

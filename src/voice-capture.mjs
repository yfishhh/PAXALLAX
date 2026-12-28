import {call,native} from './bridge.mjs'
import {sampleRate,minimumSamples,maximumSamples,peakOf} from './voice-pcm.mjs'

export function micError(error){
  const names={
    NotAllowedError:'麦克风权限未开启。请在 Windows 隐私设置中允许桌面应用访问麦克风后重试。',
    NotFoundError:'没有可用的麦克风。请连接输入设备再试。',
    NotReadableError:'无法读取麦克风。请检查设备是否被其他应用独占。',
    OverconstrainedError:'所选麦克风不可用，请改用默认输入设备。'
  }
  return names[error?.name]||error?.message||'录音已中断，请检查输入设备。'
}
export class VoiceCapture{
  constructor({onEnd,onPeak}){
    this.onEnd=onEnd;this.onPeak=onPeak
    this.blocks=[];this.count=0
  }
  async begin({device,clean,countdown,limit}){
    try{
      if(!navigator.mediaDevices?.getUserMedia||!globalThis.AudioWorkletNode)throw Error('当前环境无法录音，请使用新版 Windows 桌面端。')
      const context=this.context=new AudioContext({latencyHint:'interactive',sampleRate})
      if(context.sampleRate!==sampleRate)throw Error('当前音频设备不支持 48 kHz 录音。')
      await context.audioWorklet.addModule(new URL('voice-worklet.js',document.baseURI))
      if(this.closed)return
      if(native)await call('voiceArm')
      if(this.closed)return
      const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{
        channelCount:1,echoCancellation:!!clean,noiseSuppression:!!clean,autoGainControl:false,
        ...(device?{deviceId:{exact:device}}:{})
      }})
      if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
      this.stream=stream
      const track=stream.getAudioTracks()[0]
      if(!track||track.readyState==='ended')throw Error('输入设备已断开。')
      track.onended=()=>this.stop('输入设备已断开，已保留录到的片段。')
      await context.resume()
      if(this.closed)return
      const input=context.createMediaStreamSource(stream)
      const start=Math.ceil((context.currentTime+countdown+.064)*sampleRate)
      this.start=start/sampleRate
      const options={start,limit:Math.max(minimumSamples,Math.min(maximumSamples,Math.round(limit)))}
      const node=this.node=new AudioWorkletNode(context,'pax-voice-input',{channelCount:1,channelCountMode:'explicit',
        numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:options})
      node.onprocessorerror=()=>this.finish('录音处理已中断，已保留收到的声音。')
      input.connect(node);node.connect(context.destination)
      node.port.onmessage=({data})=>{
        if(this.closed)return
        if(data.samples){
          this.blocks.push(data.samples);this.count+=data.samples.length
          this.onPeak(peakOf(data.samples))
        }
        if(data.done)this.finish(this.problem)
      }
      this.name=track.label
      return true
    }catch(e){
      const cancelled=this.closed
      this.dispose()
      if(!cancelled)throw e
    }finally{if(native)call('voiceDisarm').catch(()=>{})}
  }
  elapsed(){return this.context.currentTime-this.start}
  stop(problem=''){
    if(this.closed||this.stopping)return
    this.stopping=true
    this.problem=problem
    if(!this.node||this.elapsed()<0){this.dispose();this.onEnd(null,problem);return}
    this.node.port.postMessage('finish')
    // A device being unplugged can stop the render thread before its final reply.
    this.timeout=setTimeout(()=>this.finish(problem||'设备未完整响应，已保留之前的音频。'),600)
  }
  finish(problem){
    if(this.closed)return
    const blocks=this.blocks,total=this.count
    this.dispose()
    if(total<minimumSamples)return this.onEnd(null,problem||'录音太短，至少需要 0.1 秒。')
    try{
      const pcm=new Int16Array(total)
      let offset=0
      for(const block of blocks){pcm.set(block,offset);offset+=block.length}
      this.onEnd(pcm,problem)
    }catch(e){this.onEnd(null,'录音缓冲空间不足，请分段录制。')}
  }
  dispose(){
    if(this.closed)return
    this.closed=true
    clearTimeout(this.timeout)
    if(this.node){this.node.port.close();this.node.disconnect();this.node.onprocessorerror=null}
    this.stream?.getTracks().forEach(t=>{t.onended=null;t.stop()})
    this.context?.close().catch(()=>{})
    this.blocks=[]
  }
}

// Integer multiples preserve cuts, beat markers and the exact work-area duration.
export function outputRates(p){
  return [1,2,3,4,5].map(n=>p.fps*n).filter(fps=>fps<=120)
}
export function outputPlan(p,start,end,fps=p.fps){
  if(!outputRates(p).includes(fps))throw Error('输出帧率应为合成帧率的整数倍，最高 120 fps')
  const multiple=fps/p.fps,frames=(end-start)*multiple
  if(!Number.isSafeInteger(frames)||frames<1||frames>2160000)throw Error('输出帧数超出范围，请缩短工作区或降低帧率')
  return {fps,frames,continuous:multiple>1,at:i=>start+i/multiple}
}
export function exposurePlan(p,options){
  const smooth=options.smooth===true
  const scene=smooth?{...p,blurSamples:Math.max(p.blurSamples||16,8),layers:p.layers.map(l=>l.type==='adjust'?l:{...l,motionBlur:true})}:p
  // Exposure is in the source timeline's frame units, even for nested scenes.
  const angle=(smooth?360:p.shutterAngle||180)*Math.min(1,p.fps/(options.outputFps||p.fps))
  return {scene,angle}
}

export function canSupersample(w,h){
  return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&Math.max(w,h)<=2048&&w*h<=2097152
}
export function exportHelp(message){
  if(/显卡|显存|内存|WebGL|缓冲|context lost|memory|shader/i.test(message))
    return '请关闭超采样，降低输出尺寸，并清空预览缓存。若反复出现，请先保存工程再重启软件。'
  if(/磁盘|容量|空间不足|disk full|space left|no space|配额/i.test(message))
    return '请清理磁盘，或在其他盘选择有足够空间的文件夹。'
  if(/访问|拒绝|权限|占用|正在使用|denied|in use|cannot access|locked/i.test(message))
    return '请关闭占用目标文件的播放器，或改用其他文件名和可写文件夹。'
  if(/帧率|帧数|超出范围/.test(message))return '请缩短工作区或降低输出帧率。'
  if(/解码|缺少|素材|找不到文件|贴图/.test(message))return '请检查对应素材是否移动或损坏，在素材库中重新链接，再从出错帧附近预览。'
  if(/编码器|ffmpeg/i.test(message))return '请将压缩包完整解压，确认应用目录中含有 encoder 文件夹。'
  if(/编码|封装/i.test(message))return '请检查剩余磁盘空间和音频素材，也可以先关闭混合音频导出短区间。'
  if(/Windows 版/i.test(message))return '请在桌面应用中导出视频。浏览器可以导出当前帧 PNG。'
  return '可以调整参数后重试，或缩短工作区定位问题。工程仍可编辑。'
}

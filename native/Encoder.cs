using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    readonly SemaphoreSlim throttle=new SemaphoreSlim(2);
    CoreWebView2SharedBuffer shared;
    Process encoder;
    Task<string> errors;
    byte[] pixels;
    int framesTotal,framesWritten;
    string temporary,destination,exported;
    bool sequenceOutput;
    static string Quote(string s){
      if(s.Contains("\"")||s.Contains("\n")||s.Contains("\r"))throw new Exception("无效的文件名");
      return "\""+s+"\"";
    }
    static string Fmt(double d){return d.ToString("0.#########",CultureInfo.InvariantCulture);}
    Process Run(string program,string args,bool input=false){
      var bin=Path.Combine(root,"encoder",program+".exe");
      if(!File.Exists(bin))throw new Exception("未找到内置编码器 "+program);
      var proc=Process.Start(new ProcessStartInfo{
        FileName=bin,Arguments="-hide_banner -v error "+args,WorkingDirectory=Path.GetDirectoryName(bin),
        CreateNoWindow=true,UseShellExecute=false,RedirectStandardError=true,RedirectStandardOutput=!input,
        RedirectStandardInput=input,StandardErrorEncoding=Encoding.UTF8
      });
      if(proc==null)throw new Exception("无法启动内置编码器 "+program);
      return proc;
    }
    bool HasAudio(string path){
      using(var proc=Run("ffprobe","-protocol_whitelist file -select_streams a:0 -show_entries stream=codec_type -of csv=p=0 "+Quote(path))){
        var err=proc.StandardError.ReadToEndAsync();
        var output=proc.StandardOutput.ReadToEnd();proc.WaitForExit();
        return output.Contains("audio");
      }
    }
    // Bounded, cancellable reads for the percussion worker. Use only the
    // audio stream of an already imported local asset. Never stage a song.
    readonly Dictionary<string,CancellationTokenSource> beatDecoders=new Dictionary<string,CancellationTokenSource>();
    void EndBeatRead(string ticket){
      CancellationTokenSource token;
      if(beatDecoders.TryGetValue(ticket,out token))token.Cancel();
    }
    void EndBeatReads(){
      foreach(var job in beatDecoders.Values.ToArray())job.Cancel();
    }
    async Task<string> BeatSamples(Obj m){
      string ticket=S(m,"ticket"),path=MediaPath(m);
      if(ticket.Length<1||ticket.Length>96||beatDecoders.ContainsKey(ticket))throw new Exception("音频读取标识无效，请重试");
      double start=D(m,"start",0,86400),span=D(m,"seconds",.00001,36);
      using(var job=new CancellationTokenSource(60000)){
        beatDecoders.Add(ticket,job);
        var cancel=job.Token;
        try{
          return await Task.Run(()=>{
            throttle.Wait(cancel);
            try{
              cancel.ThrowIfCancellationRequested();
              string args="-nostdin -protocol_whitelist file -ss "+Fmt(start)+" -i "+Quote(path)+" -map 0:a:0 -vn -sn -dn -t "+Fmt(span)+" -ac 1 -ar 16000 -f s16le pipe:1";
              using(var proc=Run("ffmpeg",args))
              using(var reg=cancel.Register(()=>{try{if(!proc.HasExited)proc.Kill();}catch{}}))
              using(var output=new MemoryStream()){
                var error=proc.StandardError.ReadToEndAsync();
                proc.StandardOutput.BaseStream.CopyTo(output);
                proc.WaitForExit();
                cancel.ThrowIfCancellationRequested();
                if(proc.ExitCode!=0)throw new Exception("无法解码音轨，请改用 WAV 或重新链接素材。");
                return Convert.ToBase64String(output.GetBuffer(),0,(int)output.Length);
              }
            }finally{throttle.Release();}
          },cancel);
        }catch(OperationCanceledException){throw new Exception("音频读取已取消或超时，请缩短工作区间后重试。");}
        finally{beatDecoders.Remove(ticket);}
      }
    }
    string Peaks(string path){
      throttle.Wait();
      try{
        using(var proc=Run("ffmpeg","-nostdin -protocol_whitelist file -i "+Quote(path)+" -vn -ac 1 -ar 6000 -t 21600 -f s16le pipe:1")){
          var err=proc.StandardError.ReadToEndAsync();
          var peaks=new List<byte>();var bytes=new byte[32768];
          var stream=proc.StandardOutput.BaseStream;
          int count=0,peak=0,low=-1,n;
          while((n=stream.Read(bytes,0,bytes.Length))!=0){
            for(int j=0;j<n;j++){
              if(low<0){low=bytes[j];continue;}
              int sample=(short)(low+(bytes[j]<<8));low=-1;peak=Math.Max(peak,Math.Abs(sample));
              if(++count==60){peaks.Add((byte)Math.Min(255,peak>>7));peak=count=0;}
            }
          }
          proc.WaitForExit();
          if(proc.ExitCode!=0)throw new Exception(err.Result);
          return Convert.ToBase64String(peaks.ToArray());
        }
      }finally{throttle.Release();}
    }
    string Transcode(string path){
      throttle.Wait();
      try{
        var folder=Path.Combine(data,"Proxy");Directory.CreateDirectory(folder);
        string token;
        using(var hash=System.Security.Cryptography.SHA256.Create())token=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(path+File.GetLastWriteTimeUtc(path).Ticks))).Replace("-","");
        string final=Path.Combine(folder,token+".mp4");
        if(File.Exists(final))return final;
        var tmp=Path.Combine(folder,Guid.NewGuid().ToString("N")+".mp4");
        try{
          using(var proc=Run("ffmpeg","-nostdin -protocol_whitelist file -i "+Quote(path)+" -map 0:v:0? -map 0:a:0? -vf \"pad=ceil(iw/2)*2:ceil(ih/2)*2\" -c:v libx264 -crf 16 -preset veryfast -pix_fmt yuv420p -c:a aac -aac_coder fast -b:a 256k -movflags +faststart "+Quote(tmp))){
            var err=proc.StandardError.ReadToEnd();proc.WaitForExit();
            if(proc.ExitCode!=0)throw new Exception("无法转换素材 "+err);
          }
          if(!File.Exists(final))File.Move(tmp,final);
          return final;
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
      }finally{throttle.Release();}
    }
    // Keep the probe, the encode and the CPU fallback on identical colour
    // conversion. The only hardware identifier accepted from the UI is NVENC.
    static string H264(bool gpu,int q,bool nv12){
      // Keep the slower high-quality preset for the top quality tier.
      string preset=q<=14?"p5":"p4";
      string codec=gpu?
        "-c:v h264_nvenc -preset "+preset+" -tune hq -rc vbr -cq "+Math.Max(1,q)+" -b:v 0 -bf 3 -spatial-aq 1 -aq-strength 8 ":
        "-c:v libx264 -crf "+q+" -preset veryfast ";
      return codec+(nv12?"-pix_fmt nv12 -color_range tv ":"-vf scale=out_color_matrix=bt709 -pix_fmt yuv420p ")+
        "-colorspace bt709 -color_primaries bt709 -color_trc bt709 ";
    }
    readonly SemaphoreSlim testingNvenc=new SemaphoreSlim(1);
    async Task<bool> ProbeNvenc(Obj m){
      int w=N(m,"width",1,8192),h=N(m,"height",1,8192),fps=N(m,"fps",1,120),q=N(m,"crf",0,40);
      if((long)w*h>33554432||((w|h)&1)!=0||encoder!=null||!await testingNvenc.WaitAsync(3000))return false;
      bool nv12=w%4==0&&S(m,"pixelFormat")=="nv12";
      try{
        // Listing codecs confirms only the FFmpeg build. Check the driver,
        // session availability and this actual output size without reading
        // project pixels or opening an output file.
        return await Task.Run(()=>{
          string source="color=c=black:s="+w+"x"+h+":r="+fps+",format="+(nv12?"nv12":"rgba");
          using(var proc=Run("ffmpeg","-nostdin -f lavfi -i "+source+" -an -frames:v 2 "+H264(true,q,nv12)+"-fps_mode cfr -f null -")){
            var err=proc.StandardError.ReadToEndAsync();
            var output=proc.StandardOutput.ReadToEndAsync();
            if(!proc.WaitForExit(6500)){
              try{proc.Kill();proc.WaitForExit(1000);}catch{}
              return false;
            }
            return proc.ExitCode==0&&Task.WaitAll(new Task[]{err,output},1000);
          }
        });
      }catch{return false;}
      finally{testingNvenc.Release();}
    }
    string BeginRender(Obj m){
      if(encoder!=null)throw new Exception("另一个渲染任务还在运行");
      string format=S(m,"format");
      if(!ValidRenderFormat(format)||job!=null&&job.format!=format)throw new Exception("不支持的输出格式");
      string label=FormatLabel(format),ext=VideoExt(format);
      sequenceOutput=format=="pngseq";
      int w=N(m,"width",1,8192),h=N(m,"height",1,8192),fps=N(m,"fps",1,120),crf=N(m,"crf",0,40);
      if((long)w*h>33554432 || format=="mp4"&&((w|h)&1)!=0)throw new Exception("输出尺寸不支持，请检查总像素及 MP4 的偶数宽高");
      framesTotal=N(m,"frames",1,2160000);framesWritten=0;
      var path=job!=null?job.destination:sequenceOutput?SequenceDestination(S(m,"name")):SavePath(S(m,"name")+"."+ext,ext,label);
      if(path==null)return null;
      if(job!=null&&(File.Exists(path)||Directory.Exists(path)))throw new IOException(UiLanguage.Pick("目标已存在，重试时请重新选择位置。","Destination exists. Choose a new location on retry."));
      destination=path;temporary=Path.Combine(Path.GetDirectoryName(path),".tf-"+Guid.NewGuid().ToString("N")+"."+(sequenceOutput?"frames":ext));
      bool gpu=format=="mp4"&&S(m,"encoder")=="nvenc";
      bool nv12=gpu&&w%4==0&&S(m,"pixelFormat")=="nv12";
      var args=new StringBuilder("-f rawvideo -pixel_format "+(nv12?"nv12":"rgba")+" -video_size "+w+"x"+h+" -framerate "+fps+" -i pipe:0 ");
      var filters=new StringBuilder();var labels=new StringBuilder();
      int count=0;
      foreach(Obj a in (IEnumerable)m["tracks"]){
        if(sequenceOutput||format=="png")throw new Exception("PNG does not support audio");
        string src=S(a,"builtin")=="skyline.wav"?Path.Combine(root,"ui","assets","skyline.wav"):MediaPath(a);
        double from=D(a,"from",0,86400),duration=D(a,"duration",.00001,86400),speed=D(a,"speed",.25,4),
          volume=D(a,"volume",0,1),delay=D(a,"delay",0,86400),fadeIn=D(a,"fadeIn",0,86400),fadeOut=D(a,"fadeOut",0,86400),skip=D(a,"skip",0,86400);
        args.Append("-protocol_whitelist file -ss "+Fmt(from)+" -t "+Fmt(duration*speed)+" -i "+Quote(src)+" ");
        count++;
        string tag="[mix"+count+"]";
        filters.Append("["+count+":a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo");
        if(speed!=1)filters.Append(",atempo="+Fmt(Math.Sqrt(speed))+",atempo="+Fmt(Math.Sqrt(speed)));
        filters.Append(",volume="+Fmt(volume));
        if(fadeIn>0)filters.Append(",afade=t=in:st=0:d="+Fmt(fadeIn));
        if(fadeOut>0)filters.Append(",afade=t=out:st="+Fmt(Math.Max(0,duration-fadeOut))+":d="+Fmt(Math.Min(fadeOut,duration)));
        filters.Append(",atrim=start="+Fmt(skip)+":end="+Fmt(D(a,"until",0,86400))+",asetpts=PTS-STARTPTS,adelay="+(long)Math.Round(delay*48000)+"S:all=1"+tag+";");
        labels.Append(tag);
      }
      if(count>0){
        filters.Append(labels).Append("amix=inputs="+count+":normalize=0:dropout_transition=0,alimiter=limit=0.98:latency=1,apad[m]");
        args.Append("-filter_complex "+Quote(filters.ToString())+" -map 0:v:0 -map \"[m]\" "+(format=="mp4"?"-c:a aac -aac_coder fast -b:a 256k ":"-c:a pcm_s24le "));
      }else args.Append("-map 0:v:0 -an ");
      if(format=="mp4")args.Append(H264(gpu,crf,nv12)+"-movflags +faststart ");
      if(format=="mov")args.Append("-c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le -alpha_bits 16 ");
      if(format=="prores")args.Append("-c:v prores_ks -profile:v 3 -pix_fmt yuv422p10le ");
      if(sequenceOutput)args.Append("-c:v png -pix_fmt rgba -start_number 0 -fps_mode passthrough -frames:v "+framesTotal+" ");
      else if(format=="png")args.Append("-c:v png -frames:v 1 -update 1 ");
      else args.Append("-fps_mode cfr -video_track_timescale "+(fps*1000)+" -t "+Fmt((double)framesTotal/fps)+" ");
      args.Append(Quote(sequenceOutput?Path.Combine(temporary.Replace("%","%%"),"frame_%06d.png"):temporary));
      if(args.Length>32000)throw new Exception("音频片段过多，请先混音或静音部分片段");
      try{
        if(sequenceOutput)Directory.CreateDirectory(temporary);
        pixels=new byte[nv12?w*h*3/2:w*h*4];
        shared=web.Environment.CreateSharedBuffer((ulong)pixels.Length);
        web.PostSharedBufferToScript(shared,CoreWebView2SharedBufferAccess.ReadWrite,"{}");
        encoder=Run("ffmpeg",args.ToString(),true);errors=encoder.StandardError.ReadToEndAsync();
        return path;
      }catch{AbortRender();throw;}
    }
    // The producer may refill its shared surface as soon as the managed
    // copy owns these bytes. Only one pipe write may be outstanding. Never
    // reuse the managed array until that write has completed, even on holds.
    Task<Exception> writingFrame;
    bool acceptingFrame;
    async Task DrainFrame(Process proc){
      var job=writingFrame;
      if(job==null)return;
      var problem=await job;
      if(proc!=encoder||job!=writingFrame)throw new Exception("渲染任务已结束");
      writingFrame=null;
      if(problem!=null){
        string reason=proc.HasExited?await errors:problem.Message;
        throw new Exception("编码失败 "+reason);
      }
    }
    async Task AcceptFrame(bool repeat){
      if(encoder==null||shared==null||acceptingFrame||framesWritten>=framesTotal)throw new Exception("渲染任务已结束");
      var proc=encoder;
      acceptingFrame=true;
      try{
        await DrainFrame(proc);
        var bytes=pixels;
        if(!repeat||framesWritten==0)Marshal.Copy(shared.Buffer,bytes,0,bytes.Length);
        var sink=proc.StandardInput.BaseStream;
        writingFrame=Task.Run<Exception>(()=>{
          try{sink.Write(bytes,0,bytes.Length);return null;}
          catch(Exception problem){return problem;}
        });
        framesWritten++;
      }finally{if(proc==encoder)acceptingFrame=false;}
    }
    async Task<string> FinishRender(){
      var proc=encoder;
      if(proc==null||acceptingFrame||framesWritten!=framesTotal)throw new Exception("导出帧数不完整");
      try{
        await DrainFrame(proc);
        proc.StandardInput.Close();await Task.Run(()=>proc.WaitForExit());
        if(proc.ExitCode!=0||(!sequenceOutput&&!File.Exists(temporary)))throw new Exception("编码失败 "+await errors);
        string completed=temporary,output=destination;
        await Task.Run(()=>{
          if(sequenceOutput){
            if(!Directory.Exists(completed)||Directory.EnumerateFiles(completed,"frame_*.png").Count()!=framesTotal||
               !File.Exists(Path.Combine(completed,"frame_000000.png"))||
               !File.Exists(Path.Combine(completed,"frame_"+(framesTotal-1).ToString("D6")+".png")))
              throw new IOException(UiLanguage.Pick("PNG 序列不完整","Incomplete PNG sequence"));
            Directory.Move(completed,output);
          }else if(job!=null)File.Move(completed,output);
          else Replace(completed,output);
        });
        if(job!=null)job.completed=true;
        temporary=null;exported=output;
        return exported;
      }finally{if(proc==encoder)AbortRender();}
    }
    void AbortRender(){
      writingFrame=null;acceptingFrame=false;
      if(shared!=null){shared.Dispose();shared=null;}pixels=null;
      if(encoder!=null){
        try{if(!encoder.HasExited){encoder.Kill();encoder.WaitForExit(3000);}}catch{}
        encoder.Dispose();encoder=null;
      }
      if(temporary!=null){
        string temp=temporary;temporary=null;
        try{
          if(sequenceOutput&&Directory.Exists(temp)&&(File.GetAttributes(temp)&FileAttributes.ReparsePoint)==0){
            // Only names generated by this encoder, never a selected directory.
            Task.Run(()=>{
              try{
                foreach(var file in Directory.EnumerateFiles(temp,"frame_*.png")){
                  if(System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(file),@"^frame_[0-9]{6,7}\.png$"))File.Delete(file);
                }
                Directory.Delete(temp,false);
              }catch{}
            });
          }else if(!sequenceOutput&&File.Exists(temp))File.Delete(temp);
        }catch{}
      }
    }
  }
}


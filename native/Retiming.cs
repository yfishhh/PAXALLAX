using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Obj=System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    const int ClockRate=48000;
    readonly List<string> soundFiles=new List<string>();
    readonly CancellationTokenSource soundCancel=new CancellationTokenSource();
    void CloseSounds(){
      soundCancel.Cancel();
      foreach(var path in soundFiles)try{File.Delete(path);}catch{}
      soundFiles.Clear();
    }
    class SpanAudio{
      public int first,last;
      public double src0,src1,v0,v1;
    }
    // The cache contains at most 1 second per read, even when a time ramp
    // references remote points of a long file. All positions are stereo frames.
    sealed class PCM:IDisposable{
      readonly FileStream stream;
      readonly byte[] raw=new byte[ClockRate*8+64];
      readonly float[] data=new float[ClockRate*2+16];
      long start=-1,count=0;
      public PCM(string path){stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);}
      public void Read(double frame,double gain,BinaryWriter dst){
        long i=(long)Math.Floor(frame);
        if(i<0||i>=stream.Length/8){dst.Write(0);return;}
        if(i<start||i+1>=start+count){
          start=Math.Max(0,i-ClockRate/2);stream.Position=start*8;
          int offset=0;
          while(offset<raw.Length){
            int n=stream.Read(raw,offset,raw.Length-offset);
            if(n==0)break;
            offset+=n;
          }
          count=offset/8;
          Buffer.BlockCopy(raw,0,data,0,(int)count*8);
        }
        int k=(int)(i-start)*2,next=i+1>=start+count?k:k+2;
        double t=frame-i;
        for(int c=0;c<2;c++){
          double v=data[k+c]+(data[next+c]-data[k+c])*t;
          dst.Write((short)Math.Round(Math.Max(-32767,Math.Min(32767,v*gain*32767.0))));
        }
      }
      public void Dispose(){stream.Dispose();}
    }
    string BuildMappedAudio(Obj input,string source,CancellationToken token){
      double duration=D(input,"seconds",.00001,10800);
      int total=(int)Math.Round(duration*ClockRate);
      var parts=new List<SpanAudio>();
      int previous=0;
      foreach(Obj q in (IEnumerable)input["pieces"]){
        var part=new SpanAudio{
          first=(int)Math.Round(D(q,"at",0,duration+.001)*ClockRate),
          last=(int)Math.Round(D(q,"stop",0,duration+.001)*ClockRate),
          src0=D(q,"a",0,86400),src1=D(q,"b",0,86400),v0=D(q,"va",0,1),v1=D(q,"vb",0,1)
        };
        if(part.first<previous||part.last<=part.first||part.last>total||parts.Count>=250000)throw new Exception("时间重映射音频区间无效");
        parts.Add(part);previous=part.last;
      }
      if(parts.Count==0)throw new Exception("时间重映射音频缺少区间");
      double min=Math.Max(0,parts.Min(t=>Math.Min(t.src0,t.src1))-.015),max=parts.Max(t=>Math.Max(t.src0,t.src1))+.035;
      var key=Path.Combine(Path.GetTempPath(),"PaxAudio-"+Guid.NewGuid().ToString("N"));
      var raw=key+".raw";var path=key+".wav";
      throttle.Wait(token);
      try{
        token.ThrowIfCancellationRequested();
        WaitForSpeech(Run("ffmpeg","-nostdin -protocol_whitelist file -ss "+Fmt(min)+" -i "+Quote(source)+" -t "+Fmt(max-min)+" -map 0:a:0 -vn -ar 48000 -ac 2 -f f32le "+Quote(raw)),token,null,"无法读取变速音频");
        using(var pcm=new PCM(raw))
        using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.Read,65536))
        using(var dst=new BinaryWriter(stream)){
          dst.Write(Encoding.ASCII.GetBytes("RIFF"));dst.Write(36+total*4);
          dst.Write(Encoding.ASCII.GetBytes("WAVEfmt "));dst.Write(16);dst.Write((short)1);dst.Write((short)2);
          dst.Write(ClockRate);dst.Write(ClockRate*4);dst.Write((short)4);dst.Write((short)16);
          dst.Write(Encoding.ASCII.GetBytes("data"));dst.Write(total*4);
          int idx=0;
          for(int n=0;n<total;n++){
            if((n&65535)==0)token.ThrowIfCancellationRequested();
            while(idx<parts.Count&&parts[idx].last<=n)idx++;
            if(idx>=parts.Count||n<parts[idx].first){dst.Write(0);continue;}
            var part=parts[idx];
            double u=((n-part.first)+.5)/(part.last-part.first);
            double gain=part.v0+u*(part.v1-part.v0);
            if(n-part.first<96&&(idx==0||parts[idx-1].last!=part.first||Math.Abs(parts[idx-1].src1-part.src0)>.001))gain*=(n-part.first)/96.0;
            if(part.last-n<96&&(idx==parts.Count-1||parts[idx+1].first!=part.last||Math.Abs(parts[idx+1].src0-part.src1)>.001))gain*=(part.last-n)/96.0;
            double sourceFrame=(part.src0-min+u*(part.src1-part.src0))*ClockRate-.5;
            pcm.Read(sourceFrame,gain,dst);
          }
        }
        token.ThrowIfCancellationRequested();
        return path;
      }catch{try{if(File.Exists(path))File.Delete(path);}catch{}throw;}
      finally{throttle.Release();try{if(File.Exists(raw))File.Delete(raw);}catch{}}
    }
    async Task<object> MappedAudio(Obj m){
      var source=MediaPath(m);
      var path=await Task.Run(()=>BuildMappedAudio(m,source,soundCancel.Token));
      if(soundCancel.IsCancellationRequested){try{File.Delete(path);}catch{}throw new OperationCanceledException();}
      soundFiles.Add(path);sources.Add(path);
      return new {url=Url(path),path=path};
    }
  }
}

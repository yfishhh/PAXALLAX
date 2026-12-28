using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // The helper owns its inference runtime. The host neither loads native ML
    // libraries into the UI nor receives file paths from the inference API.
    Process matte;
    string matteFrame="";
    readonly object matteGate=new object();
    readonly SemaphoreSlim matteQueue=new SemaphoreSlim(1,1);
    int matteEpoch;
    void StopMatte(){
      Process old;
      lock(matteGate){++matteEpoch;old=matte;matte=null;matteFrame="";}
      if(old==null)return;
      try{if(!old.HasExited)old.Kill();}catch{}
      try{old.Dispose();}catch{}
    }
    async Task<object> Segment(Obj data){
      var epoch=matteEpoch;
      await matteQueue.WaitAsync();
      try{
        if(epoch!=matteEpoch)throw new OperationCanceledException();
        var timer=Task.Delay(90000);
        var job=Task.Run(()=>Infer(data,epoch));
        if(await Task.WhenAny(job,timer)!=job){
          StopMatte();
          try{await job;}catch{}
          throw new Exception("分析用时过长。请改用颜色选区或缩小范围后重试。");
        }
        return await job;
      }catch(OperationCanceledException){throw new Exception("已停止智能选区。");}
      finally{matteQueue.Release();}
    }
    object Infer(Obj data,int epoch){
      string key=S(data,"frameKey");
      if(key.Length<1||key.Length>120)throw new Exception("请刷新画面。");
      var points=Convert.FromBase64String(S(data,"points"));
      if(points.Length<12||points.Length>96*12||points.Length%12!=0)throw new Exception("请先标出主体。");
      for(int i=0;i<points.Length;i+=4)if(BitConverter.ToUInt32(points,i)>(i%12==8?3u:1023u))throw new Exception("标记超出画面。");
      Process child;bool encode;
      try{
        lock(matteGate){
          if(epoch!=matteEpoch)throw new OperationCanceledException();
          if(matte==null||matte.HasExited){
            if(matte!=null)matte.Dispose();
            string dir=Path.Combine(root,"matte");
            var si=new ProcessStartInfo{
              FileName=Path.Combine(dir,"matte.exe"),WorkingDirectory=dir,
              RedirectStandardInput=true,RedirectStandardOutput=true,
              UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
            };
            matte=Process.Start(si);matteFrame="";
          }
          child=matte;encode=key!=matteFrame;
        }
        if(encode&&!data.ContainsKey("rgba"))return new {refresh=true};
        int w=encode?N(data,"w",1,1024):0,h=encode?N(data,"h",1,1024):0;
        var pixels=encode?Convert.FromBase64String(S(data,"rgba")):new byte[0];
        if(pixels.Length!=w*h*4)throw new Exception("图像数据不完整。");
        var stdin=child.StandardInput.BaseStream;var stdout=child.StandardOutput.BaseStream;
        var send=new BinaryWriter(stdin);
        send.Write(w);send.Write(h);send.Write(points.Length/12);
        send.Write(pixels);send.Write(points);send.Flush();
        const int size=12+3*256*256;
        var results=new byte[size];int read=0;
        while(read<size){
          int part=stdout.Read(results,read,size-read);
          if(part<=0)throw new EndOfStreamException();
          read+=part;
        }
        lock(matteGate){
          if(epoch!=matteEpoch)throw new OperationCanceledException();
          matteFrame=key;
        }
        return new {masks=Convert.ToBase64String(results)};
      }catch(Exception ex){
        if(epoch!=matteEpoch)throw new OperationCanceledException();
        StopMatte();
        Program.LogCrash("Local matte helper "+ex.GetType().Name+" "+ex.Message);
        throw new Exception("智能选区未完成。请检查 matte 文件夹，或切换到颜色选区继续。");
      }
    }
  }
}

using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // The mapping is exclusive to the Depth workspace. The first half contains
    // RGBA input, the second half float32 predictions. A failed device may
    // be retried on CPU without overwriting the original input.
    CoreWebView2SharedBuffer depthBuffer;
    Process depthProcess;
    string depthTicket="";
    bool depthBusy,depthCPU;

    void StopDepth(){
      var old=depthProcess;
      depthProcess=null;depthTicket="";
      ReleaseMotionProcess(old);
      if(depthBuffer!=null){depthBuffer.Dispose();depthBuffer=null;}
    }
    void OpenDepth(string request,bool cpu){
      if(depthBusy)throw new IOException(UiLanguage.Pick("上一次深度分析正在结束，请稍后重试。","The previous depth pass is stopping. Please try again."));
      StopDepth();
      try{
        depthCPU=cpu;
        depthBuffer=web.Environment.CreateSharedBuffer(8UL*MotionPixels);
        depthTicket=Guid.NewGuid().ToString("N");
        var message=new {purpose="depth",request=request,ticket=depthTicket};
        web.PostSharedBufferToScript(depthBuffer,CoreWebView2SharedBufferAccess.ReadWrite,json.Serialize(message));
      }catch{StopDepth();throw;}
    }
    static int DepthFrame(Process child,int w,int h){
      var tx=new BinaryWriter(child.StandardInput.BaseStream);
      tx.Write(0x3350445au);tx.Write(w);tx.Write(h);tx.Flush();
      var provider=new BinaryReader(child.StandardOutput.BaseStream).ReadInt32();
      if(provider!=1&&provider!=2)throw new IOException("Invalid depth result");
      return provider;
    }
    async Task<object> RunDepth(Obj data){
      string ticket=S(data,"ticket");
      if(depthBusy||depthBuffer==null||ticket!=depthTicket)throw new IOException(UiLanguage.Pick("深度分析会话已失效，请重试。","Depth session expired. Please try again."));
      int w=N(data,"width",28,1120),h=N(data,"height",28,1120);
      if(w%14!=0||h%14!=0||w*h>MotionPixels)throw new InvalidDataException("Invalid depth input size");
      depthBusy=true;
      try{
        for(;;){
          try{
            if(depthProcess==null||depthProcess.HasExited){
              ReleaseMotionProcess(depthProcess);depthProcess=null;
              string dir=Path.Combine(root,"motion");
              var mapping=depthBuffer.FileMappingHandle;
              string options=depthCPU?"--cpu":"";
              var next=await Task.Run(()=>SpawnMotion(dir,mapping,options,true));
              if(ticket!=depthTicket||IsDisposed||Disposing){
                ReleaseMotionProcess(next);
                throw new OperationCanceledException();
              }
              depthProcess=next;
            }
            var active=depthProcess;
            var work=Task.Run(()=>DepthFrame(active,w,h));
            using(var limit=new System.Threading.CancellationTokenSource()){
              var timeout=Task.Delay(45000,limit.Token);
              if(await Task.WhenAny(work,timeout)!=work){
                ReleaseMotionProcess(active);depthProcess=null;
                try{await work;}catch{}
                throw new IOException("Depth timeout");
              }
              limit.Cancel();
            }
            int provider=await work;
            if(ticket!=depthTicket)throw new OperationCanceledException();
            depthCPU=provider==2;
            return provider;
          }catch(Exception e){
            if(ticket!=depthTicket)throw new OperationCanceledException();
            ReleaseMotionProcess(depthProcess);depthProcess=null;
            if(depthCPU){
              Program.LogCrash("Depth inference "+e.GetType().Name);
              throw new IOException(UiLanguage.Pick("深度估计未完成。请检查 motion 目录，也可以导入灰度图或手绘。","Depth estimation failed. Check the motion folder, import a grayscale map or paint one."));
            }
            depthCPU=true;
          }
        }
      }finally{depthBusy=false;}
    }
  }
}

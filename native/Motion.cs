using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // Separate from video export and project I/O. One buffer stays mapped by
    // WebView and the owned helper. Only shape and time ever cross the pipe.
    const int MotionPixels=1024*1024;
    CoreWebView2SharedBuffer motionBuffer;
    Process motionProcess;
    string motionToken="";
    bool motionBusy, motionUseCPU, motionStandardTransfers, motionSplit;
    string motionRequest="";
    bool motionCancelled;

    // Only a superseded, explicitly labelled live preview may interrupt
    // its own long-running inference. Export and cache builds have no label.
    bool CancelPreviewMotion(Obj m){
      if(!motionBusy||motionRequest.Length==0||S(m,"ticket")!=motionToken||S(m,"preview")!=motionRequest)return false;
      motionCancelled=true;
      CloseMotionProcess();
      return true;
    }

    [DllImport("kernel32.dll",SetLastError=true,EntryPoint="DuplicateHandle")]
    static extern bool DuplicateMotionHandle(IntPtr from,SafeHandle source,IntPtr destination,out IntPtr result,uint access,bool inherit,uint flags);

    void CloseMotionProcess(){
      Process p=motionProcess;
      motionProcess=null;
      ReleaseMotionProcess(p);
    }
    static void ReleaseMotionProcess(Process p){
      if(p==null)return;
      try{if(!p.HasExited)p.Kill();}catch{}
      try{p.Dispose();}catch{}
    }
    void StopMotion(){
      CloseMotionProcess();
      motionToken="";
      if(motionBuffer!=null){motionBuffer.Dispose();motionBuffer=null;}
    }
    object OpenMotion(bool split){
      if(motionBusy)throw new IOException("动作补帧正在运行");
      StopMotion();
      motionSplit=split;
      motionBuffer=web.Environment.CreateSharedBuffer((split?17UL:9UL)*MotionPixels);
      motionToken=Guid.NewGuid().ToString("N");
      var meta=new {purpose="motion",ticket=motionToken,split=split};
      web.PostSharedBufferToScript(motionBuffer,CoreWebView2SharedBufferAccess.ReadWrite,json.Serialize(meta));
      return motionToken;
    }
    // Resolve the WebView buffer handle on the UI thread. Process creation,
    // handle duplication and pipe startup can then overlap normal playback.
    // Never install a late process into a new or already closed project.
    async Task<Process> StartMotion(string ticket){
      if(motionProcess!=null&&!motionProcess.HasExited)return motionProcess;
      CloseMotionProcess();
      string dir=Path.Combine(root,"motion");
      SafeHandle mapping=motionBuffer.FileMappingHandle;
      string args=motionUseCPU?"--cpu":motionStandardTransfers?"--no-direct":"";
      if(motionSplit)args=(args+" --split").Trim();
      var proc=await Task.Run(()=>SpawnMotion(dir,mapping,args));
      if(ticket!=motionToken||IsDisposed||Disposing){
        ReleaseMotionProcess(proc);
        throw new OperationCanceledException();
      }
      motionProcess=proc;
      return proc;
    }
    static Process SpawnMotion(string dir,SafeHandle mapping,string args,bool depth=false){
      var si=new ProcessStartInfo{
        FileName=Path.Combine(dir,depth?"depth.exe":"motion.exe"),WorkingDirectory=dir,
        Arguments=args,RedirectStandardInput=true,RedirectStandardOutput=true,
        UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
      };
      var p=Process.Start(si);
      try{
        IntPtr remote;
        using(var hostProcess=Process.GetCurrentProcess()){
          if(!DuplicateMotionHandle(hostProcess.Handle,mapping,p.Handle,out remote,0,false,2))
            throw new IOException(depth?"无法分配深度图缓冲区":"无法分配动作补帧缓冲区");
        }
        var send=new BinaryWriter(p.StandardInput.BaseStream);
        send.Write(remote.ToInt64());send.Flush();
        return p;
      }catch{ReleaseMotionProcess(p);throw;}
    }
    static int MotionFrame(Process p,int w,int h,int t,uint opcode){
      var input=new BinaryWriter(p.StandardInput.BaseStream);
      input.Write(opcode);input.Write(w);input.Write(h);input.Write(t);input.Flush();
      int mode=new BinaryReader(p.StandardOutput.BaseStream).ReadInt32();
      if(mode!=1&&mode!=2)throw new IOException("动作分析结果无效");
      return mode;
    }
    async Task<object> RunMotion(Obj m){
      string token=S(m,"ticket");
      if(motionBusy||motionBuffer==null||motionToken!=token)throw new IOException("动作补帧缓冲区已释放");
      int w=N(m,"width",1,1280),h=N(m,"height",1,1280),t=N(m,"sample",1,999999);
      if(((w+63)&~63)*((h+63)&~63)>MotionPixels)throw new IOException("动作分析尺寸无效");
      motionBusy=true;
      motionRequest=S(m,"preview")??"";
      motionCancelled=false;
      try{
        for(int retry=0;;retry++){
          try{
            Process prior=motionProcess;
            var p=await StartMotion(token);
            if(motionCancelled)throw new OperationCanceledException();
            // Full pixels stay in the split mapping. Restart, fallback and
            // legacy mode always resubmit both pictures, even mid-pair.
            string move=motionSplit&&!motionUseCPU&&!motionStandardTransfers&&p==prior&&retry==0?S(m,"input"):"";
            uint opcode=move=="reuse"?0x33584d51u:move=="next"?0x33584d52u:0x33584d50u;
            var work=Task.Run(()=>MotionFrame(p,w,h,t,opcode));
            using(var deadline=new System.Threading.CancellationTokenSource()){
              var timeout=Task.Delay(25000,deadline.Token);
              if(await Task.WhenAny(work,timeout)!=work){
                CloseMotionProcess();
                try{await work;}catch{}
                throw new IOException("动作补帧超时");
              }
              deadline.Cancel();
            }
            int mode=await work;
            if(motionCancelled||token!=motionToken)throw new OperationCanceledException();
            return mode;
          }catch{
            CloseMotionProcess();
            if(motionCancelled||retry>=2||motionUseCPU||token!=motionToken)throw;
            if(!motionStandardTransfers)motionStandardTransfers=true;
            else motionUseCPU=true;
          }
        }
      }finally{motionBusy=false;motionRequest="";motionCancelled=false;}
    }
  }
}

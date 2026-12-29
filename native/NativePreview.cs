using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // A presentation-only child. All input still goes to the editor below it.
    sealed class DirectMonitor:Control {
      internal DirectMonitor(){
        TabStop=false;Visible=false;
        SetStyle(ControlStyles.Selectable,false);
        SetStyle(ControlStyles.UserPaint|ControlStyles.Opaque|ControlStyles.AllPaintingInWmPaint,true);
      }
      protected override CreateParams CreateParams{
        get{var p=base.CreateParams;p.ExStyle|=0x08000020;return p;}
      }
      protected override void WndProc(ref Message msg){
        if(msg.Msg==0x84){msg.Result=new IntPtr(-1);return;}
        if(msg.Msg==0x21){msg.Result=new IntPtr(3);return;}
        base.WndProc(ref msg);
      }
      protected override void OnPaint(PaintEventArgs e){}
      protected override void OnPaintBackground(PaintEventArgs e){}
    }
    sealed class DirectDevice {
      [StructLayout(LayoutKind.Sequential)]
      internal struct Stats{
        public uint width,height,draws,uploads,bytes,resources;
        public ulong resident;
        public double submitMs,totalMs,presentMs;
      }
      const string dll="PaxRender.dll";
      [DllImport(dll,ExactSpelling=true)] static extern IntPtr px_layout();
      [DllImport(dll,ExactSpelling=true)] static extern IntPtr px_adapter(IntPtr device);
      [DllImport(dll,ExactSpelling=true)] static extern int px_open(out IntPtr device,out int error);
      [DllImport(dll,ExactSpelling=true)] static extern int px_frame_v4(IntPtr device,IntPtr data,int bytes,int capacity,IntPtr hwnd,int width,int height,int mode,int phase,out Stats stats,out int error);
      [DllImport(dll,ExactSpelling=true)] static extern int px_capture(IntPtr device,IntPtr data,int capacity,out int error);
      [DllImport(dll,ExactSpelling=true)] internal static extern int px_video(IntPtr device,IntPtr data,int bytes,out int error);
      [DllImport(dll,ExactSpelling=true)] static extern void px_reset(IntPtr device);
      [DllImport(dll,ExactSpelling=true)] static extern void px_close(IntPtr device);
      internal IntPtr device;
      internal DirectMonitor panel;
      internal CoreWebView2SharedBuffer area;
      internal string ticket=Guid.NewGuid().ToString("N");
      internal string name,layout;
      internal bool pending,closed;
      internal int generation;
      internal const int capacity=256*1024*1024;
      internal void Check(int line,int error){
        if(line!=0)throw new IOException("Direct3D 11 / "+line+" · 0x"+error.ToString("X8"));
      }
      internal void Open(){
        int error;
        int line=px_open(out device,out error);
        Check(line,error);
        name=Marshal.PtrToStringUni(px_adapter(device));
        layout=Marshal.PtrToStringAnsi(px_layout());
      }
      internal Stats Frame(IntPtr ptr,int bytes,IntPtr hwnd,int width,int height,int mode,int phase,bool reset){
        if(reset)px_reset(device);
        Stats stats=new Stats();
        int error,line;
        if(mode==4)line=px_capture(device,ptr,capacity,out error);
        else line=px_frame_v4(device,ptr,bytes,capacity,hwnd,width,height,mode,phase,out stats,out error);
        Check(line,error);return stats;
      }
      internal void Retire(){
        if(pending)return;
        // Never reuse the window of a flip-model swap chain while its
        // final Present or destruction is still running on another thread.
        if(panel!=null){panel.Dispose();panel=null;}
        if(area!=null){area.Dispose();area=null;}
        if(device!=IntPtr.Zero){
          var old=device;device=IntPtr.Zero;
          Task.Run(()=>px_close(old));
        }
      }
    }
    DirectDevice directDevice;
    bool monitorResizeBound;
    void HideMonitor(){
      if(directDevice==null)return;
      directDevice.generation++;
      var monitor=directDevice.panel;
      if(monitor!=null&&!monitor.IsDisposed)monitor.Visible=false;
    }
    void CloseMonitor(){
      HideMonitor();
      var old=directDevice;directDevice=null;
      if(old!=null){old.closed=true;old.Retire();}
    }
    async Task OpenMonitor(string id){
      if(!File.Exists(Path.Combine(root,"PaxRender.dll")))throw new IOException("Direct3D 11 module unavailable");
      CloseMonitor();
      var active=directDevice=new DirectDevice();
      active.pending=true;
      try{
        await Task.Run(()=>active.Open());
        if(active.closed||IsDisposed)throw new OperationCanceledException();
        if(!monitorResizeBound){
          browser.SizeChanged+=(s,a)=>HideMonitor();
          monitorResizeBound=true;
        }
        active.panel=new DirectMonitor();Controls.Add(active.panel);
        active.area=web.Environment.CreateSharedBuffer(DirectDevice.capacity);
        var meta=new {purpose="dx11",request=id,ticket=active.ticket,adapter=active.name,layout=active.layout};
        web.PostSharedBufferToScript(active.area,CoreWebView2SharedBufferAccess.ReadWrite,json.Serialize(meta));
      }catch{
        if(directDevice==active)CloseMonitor();
        throw;
      }finally{active.pending=false;if(active.closed)active.Retire();}
    }
    async Task<object> DirectVideo(Obj m){
      var active=directDevice;
      if(active==null||active.closed||active.pending||active.ticket!=S(m,"ticket"))throw new IOException("Invalid video session");
      int length=N(m,"bytes",28,13*1024*1024);
      IntPtr ptr=active.area.Buffer;
      active.pending=true;
      try{
        return await Task.Run(()=>{
          var watch=System.Diagnostics.Stopwatch.StartNew();
          int error;
          int state=DirectDevice.px_video(active.device,ptr,length,out error);
          return new {state=state,error=state<0?error.ToString("X8"):null,ms=watch.Elapsed.TotalMilliseconds};
        });
      }finally{active.pending=false;if(active.closed)active.Retire();}
    }
    async Task<object> DirectFrame(Obj m){
      var active=directDevice;
      if(active==null||active.closed||active.pending||active.ticket!=S(m,"ticket"))throw new IOException("Invalid Direct3D session");
      int generation=active.generation;
      int bytes=N(m,"bytes",0,DirectDevice.capacity);
      int mode=N(m,"mode",0,4);
      int phase=m.ContainsKey("phase")?N(m,"phase",0,10000):0;
      bool show=(mode&1)!=0;
      var monitor=active.panel;
      Rectangle bounds=Rectangle.Empty;
      IntPtr hwnd=IntPtr.Zero;
      if(show){
        bounds=new Rectangle(N(m,"left",0,32768),N(m,"top",0,32768),N(m,"width",1,16384),N(m,"height",1,16384));
        if(!browser.ClientRectangle.Contains(bounds)){
          // The WebView can report the old bounds for one resize tick.
          // Execute resource commands but don't publish to a stale surface.
          show=false;mode&=~1;
        }else{
          bounds.Offset(browser.Location);
          if(monitor.Bounds!=bounds)monitor.Bounds=bounds;
          hwnd=monitor.Handle;
        }
      }
      if(!show&&mode!=4)HideMonitor();
      bool reset=m.ContainsKey("reset")&&true.Equals(m["reset"]);
      // COM mappings belong to the host UI thread. The render worker sees
      // only a pointer with a fixed capacity until its task has completed.
      IntPtr ptr=active.area.Buffer;
      active.pending=true;
      try{
        var metrics=await Task.Run(()=>active.Frame(ptr,bytes,hwnd,bounds.Width,bounds.Height,mode,phase,reset));
        bool shown=show&&!active.closed&&generation==active.generation&&!IsDisposed;
        if(shown&&!monitor.Visible){
          monitor.BringToFront();
          monitor.Visible=true;
        }
        return new {shown=shown,stats=metrics};
      }catch{if(active==directDevice)HideMonitor();throw;}
      finally{active.pending=false;if(active.closed)active.Retire();}
    }
  }
}

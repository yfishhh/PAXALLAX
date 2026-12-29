using System;
using System.IO;
using System.Security.Cryptography;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Globalization;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Net;
using System.Net.Sockets;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Obj = System.Collections.Generic.Dictionary<string,object>;

[assembly:System.Reflection.AssemblyTitle("PAXALLAX3.2")]
[assembly:System.Reflection.AssemblyProduct("PAXALLAX3.2")]
[assembly:System.Reflection.AssemblyDescription("PV 动画与图层合成工作台")]
[assembly:System.Reflection.AssemblyVersion("3.2.0.0")]
[assembly:System.Reflection.AssemblyFileVersion("3.2.0.0")]

namespace Tideframe {
  static class UiLanguage {
    internal static string Code = "zh-CN";
    internal static string Pick(string chinese,string english){return Code=="en"?english:chinese;}
    internal static void Load(string folder){
      try{Code=File.ReadAllText(Path.Combine(folder,"language.txt")).Trim()=="en"?"en":"zh-CN";}
      catch{Code="zh-CN";}
    }
  }
  static class Program {
    internal static Studio Active;
    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int key,ref int value,int size);
    internal static void MatchTitleBar(IntPtr hwnd){
      try{
        int dark=1;
        if(DwmSetWindowAttribute(hwnd,20,ref dark,sizeof(int))!=0)DwmSetWindowAttribute(hwnd,19,ref dark,sizeof(int));
      }catch{}
    }
    internal static string CrashDir{
      get{
        var active=Active;
        if(active!=null){try{return active.crashDir;}catch{}}
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PAXALLAX3.0");
      }
    }
    internal static string CrashLogFile{get{return Path.Combine(CrashDir,"crash.log");}}
    static readonly object crashGate=new object();
    internal static string Redact(string input){
      string value=input??"";
      if(value.Length>65536)value=value.Substring(0,65536);
      try{
        value=System.Text.RegularExpressions.Regex.Replace(value,@"(?i)(\bBearer\s+|(?:access_token|api[-_]?key|authorization|token|password|secret|\bkey)[""']?\s*[:=]\s*[""']?(?:Bearer\s+)?)[^\s&""']+","$1[隐藏]");
        return System.Text.RegularExpressions.Regex.Replace(value,@"\bsk-[A-Za-z0-9_-]{10,}",UiLanguage.Pick("[隐藏]","[hidden]"));
      }catch{return UiLanguage.Pick("诊断文本无法脱敏","Unable to redact diagnostic text");}
    }
    internal static bool WriteCrashLog(string kind,string cause,string reason,string detail){
      try{
        Directory.CreateDirectory(CrashDir);
        var sb=new StringBuilder();
        sb.Append("[").Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")).Append("] ");
        if(!String.IsNullOrEmpty(kind))sb.Append("【").Append(kind).Append("】");
        if(!String.IsNullOrEmpty(cause))sb.Append(UiLanguage.Pick(" 分类："," Category  ")).Append(cause);
        sb.Append(UiLanguage.Pick("\r\n原因：","\r\nCause  ")).Append(reason);
        if(!String.IsNullOrEmpty(detail))sb.Append(UiLanguage.Pick("\r\n详情：","\r\nDetails  ")).Append(detail);
        sb.Append("\r\n").Append(new String('-',60)).Append("\r\n\r\n");
        lock(crashGate){
          if(File.Exists(CrashLogFile)&&new FileInfo(CrashLogFile).Length>2097152){
            var old=CrashLogFile+".previous";
            ReplaceLog(CrashLogFile,old);
          }
          File.AppendAllText(CrashLogFile,Redact(sb.ToString(0,Math.Min(sb.Length,65536))),Encoding.UTF8);
        }
        return true;
      }catch{return false;}
    }
    static void ReplaceLog(string file,string old){
      if(File.Exists(old))File.Replace(file,old,null);else File.Move(file,old);
    }
    internal static void LogCrash(object error){WriteCrashLog(UiLanguage.Pick("运行日志","Application log"),"",Convert.ToString(error),"");}
    internal static void AnalyzeException(Exception ex,out string cause,out string reason,out string advice){
      cause=UiLanguage.Pick("程序内部错误","Internal error");
      reason=ex==null?UiLanguage.Pick("未知错误","Unknown error"):ex.Message;
      advice=UiLanguage.Pick("返回编辑重试当前操作；若问题反复出现，请把 crash.log 提供给开发者排查。","Return to the editor and try again. If the problem persists, share crash.log with the developer.");
      if(ex==null)return;
      string type=ex.GetType().FullName??"";
      if(ex is OutOfMemoryException||ex is InsufficientMemoryException){
        cause=UiLanguage.Pick("内存不足","Out of memory");reason=UiLanguage.Pick("程序内存或显存不足：","Low system or graphics memory  ")+ex.Message;
        advice=UiLanguage.Pick("关闭占用内存的其他程序，减少同时加载的大素材，或在「预览缓存」中调低缓存上限后重试。","Close unused apps, load fewer large assets or lower the preview cache limit. Then try again.");
      }else if(ex is UnauthorizedAccessException||ex is System.Security.SecurityException){
        cause=UiLanguage.Pick("文件权限不足","File access denied");reason=UiLanguage.Pick("无法访问文件或文件夹：","Cannot access the file or folder  ")+ex.Message;
        advice=UiLanguage.Pick("检查目标文件是否被其他程序占用、是否只读，或换一个有写入权限的位置后重试。","Check whether another app is using the file or whether it is read-only. You can also choose a writable location.");
      }else if(ex is FileNotFoundException||ex is DirectoryNotFoundException){
        cause=UiLanguage.Pick("文件不存在","File does not exist");reason=UiLanguage.Pick("找不到需要的文件：","File not found  ")+ex.Message;
        advice=UiLanguage.Pick("确认素材文件仍在原路径，或在素材库中点击替换重新链接。","Check the original path or use Replace in the media library to relink the file.");
      }else if(ex is IOException){
        cause=UiLanguage.Pick("文件读写错误","File I/O error");reason=UiLanguage.Pick("读写文件失败：","Cannot read or write the file  ")+ex.Message;
        advice=UiLanguage.Pick("检查文件是否被其他程序占用、路径是否过长以及磁盘空间是否充足。","Check whether the file is in use, the path is too long or the disk is full.");
      }else if(ex is System.Runtime.InteropServices.COMException||type.StartsWith("Microsoft.Web.WebView2")){
        cause=UiLanguage.Pick("WebView2 组件异常","WebView2 error");reason=UiLanguage.Pick("内嵌浏览器组件通信出错：","Cannot communicate with the embedded browser  ")+ex.Message;
        advice=UiLanguage.Pick("尝试重新载入界面；若仍报错，请重启 PAXALLAX3.2，并确认系统已安装完整的 WebView2 运行时。","Reload the interface. If the error returns, restart PAXALLAX3.2 and check the WebView2 Runtime installation.");
      }else if(ex is System.Runtime.InteropServices.ExternalException){
        cause=UiLanguage.Pick("系统图形组件错误","Graphics error");reason=UiLanguage.Pick("图形接口调用失败：","Graphics operation failed  ")+ex.Message;
        advice=UiLanguage.Pick("尝试重新载入界面；若反复出现，请更新显卡驱动或降低预览分辨率与缓存上限。","Reload the interface. If the error returns, update your graphics driver or lower the preview resolution and cache limit.");
      }else if(ex is InvalidOperationException){
        cause=UiLanguage.Pick("界面操作状态异常","Invalid interface state");reason=UiLanguage.Pick("当前操作状态不正确：","This action is unavailable in the current state  ")+ex.Message;
        advice=UiLanguage.Pick("返回编辑重试当前操作；若持续出现，请把 crash.log 提供给开发者。","Return to the editor and try again. If this continues, share crash.log with the developer.");
      }else if(ex is ArgumentException||ex is FormatException){
        cause=UiLanguage.Pick("参数或数据格式错误","Invalid parameters or data format");reason=UiLanguage.Pick("数据不符合预期：","Unexpected data  ")+ex.Message;
        advice=UiLanguage.Pick("检查最近导入的素材或打开的工程文件是否正常。","Check the last imported asset or the project you opened.");
      }else if(ex is TimeoutException){
        cause=UiLanguage.Pick("操作超时","Operation timed out");reason=UiLanguage.Pick("操作等待超时：","Timed out while waiting  ")+ex.Message;
        advice=UiLanguage.Pick("稍后重试，或降低素材体积与预览质量。","Try again later, use a smaller file or lower preview quality.");
      }
    }
    internal static string ExceptionDetail(Exception ex){
      if(ex==null)return UiLanguage.Pick("无异常信息","No error details");
      var sb=new StringBuilder();
      sb.Append(UiLanguage.Pick("时间：","Time  ")).Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")).Append("\r\n");
      sb.Append(UiLanguage.Pick("版本：PAXALLAX3.2\r\n","Version PAXALLAX3.2\r\n"));
      try{sb.Append(UiLanguage.Pick("系统：","System  ")).Append(Environment.OSVersion.VersionString).Append(" / .NET ").Append(Environment.Version).Append("\r\n");}catch{}
      sb.Append(UiLanguage.Pick("异常类型：","Exception type  ")).Append(ex.GetType().FullName).Append("\r\n");
      sb.Append(UiLanguage.Pick("错误信息：","Error message  ")).Append(ex.Message).Append("\r\n");
      if(ex.InnerException!=null)sb.Append(UiLanguage.Pick("内部异常：","Inner exception  ")).Append(ex.InnerException.GetType().FullName).Append(" - ").Append(ex.InnerException.Message).Append("\r\n");
      if(!String.IsNullOrEmpty(ex.StackTrace))sb.Append(UiLanguage.Pick("堆栈信息：\r\n","Stack trace  \r\n")).Append(ex.StackTrace).Append("\r\n");
      sb.Append(UiLanguage.Pick("日志文件：","Log file  ")).Append(CrashLogFile);
      return sb.ToString();
    }
    internal static string DescribeCrash(string kind,string cause,string reason,string advice,string detail){
      var sb=new StringBuilder();
      sb.Append(UiLanguage.Pick("PAXALLAX3.2 遇到问题\r\n\r\n","PAXALLAX3.2 ran into a problem\r\n\r\n"));
      sb.Append(UiLanguage.Pick("崩溃类型：","Error type  ")).Append(kind).Append("\r\n");
      sb.Append(UiLanguage.Pick("原因分类：","Category  ")).Append(cause).Append("\r\n");
      sb.Append(UiLanguage.Pick("出错原因：","Cause  ")).Append(reason).Append("\r\n");
      if(!String.IsNullOrEmpty(advice))sb.Append(UiLanguage.Pick("处理建议：","Suggested fix  ")).Append(advice).Append("\r\n");
      if(!String.IsNullOrEmpty(detail))sb.Append(UiLanguage.Pick("\r\n详细错误：\r\n","\r\nError details  \r\n")).Append(detail);
      return sb.ToString();
    }
    [STAThread] static void Main(string[] args) {
      CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
      Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
      Application.ThreadException+=(s,e)=>{
        try{
          var active=Active;
          if(active!=null&&!active.IsDisposed){active.ReportException(UiLanguage.Pick("界面线程异常","Interface thread error"),e.Exception,true);return;}
        }catch{}
        WriteCrashLog(UiLanguage.Pick("界面线程异常","Interface thread error"),"",Convert.ToString(e.Exception),ExceptionDetail(e.Exception));
#if !TEST
        try{
          string text=DescribeCrash(UiLanguage.Pick("界面线程异常","Interface thread error"),UiLanguage.Pick("未知原因","Unknown cause"),e.Exception.Message,UiLanguage.Pick("可继续操作；若反复出现，请重启 PAXALLAX3.2。","You can continue working. Restart PAXALLAX3.2 if this happens again."),ExceptionDetail(e.Exception));
          MessageBox.Show(text,UiLanguage.Pick("PAXALLAX3.2 · 界面线程异常","PAXALLAX3.2 · Interface thread error"),MessageBoxButtons.OK,MessageBoxIcon.Error);
        }catch{}
#endif
      };
      AppDomain.CurrentDomain.UnhandledException+=(s,e)=>{
        try{
          var ex=e.ExceptionObject as Exception;
          string kind=UiLanguage.Pick("程序严重错误","Critical error"),cause,reason,advice,detail;
          if(ex!=null){AnalyzeException(ex,out cause,out reason,out advice);detail=ExceptionDetail(ex);}
          else{cause=UiLanguage.Pick("未知原因","Unknown cause");reason=Convert.ToString(e.ExceptionObject);advice=UiLanguage.Pick("请重启 PAXALLAX3.2，并把 crash.log 提供给开发者。","Restart PAXALLAX3.2 and share crash.log with the developer.");detail=reason;}
          WriteCrashLog(kind,cause,reason,detail);
#if !TEST
          try{
            string text=DescribeCrash(kind,cause,reason,advice,detail);
            if(text.Length>2400)text=text.Substring(0,2400)+"\r\n…";
            MessageBox.Show(text,"PAXALLAX3.2 · "+kind,MessageBoxButtons.OK,MessageBoxIcon.Error);
          }catch{}
#endif
        }catch{}
      };
      TaskScheduler.UnobservedTaskException+=(s,e)=>{
        e.SetObserved();
        try{
          var active=Active;
          if(active!=null&&!active.IsDisposed){active.ReportException(UiLanguage.Pick("后台任务异常","Background task failed"),e.Exception,true);return;}
        }catch{}
        WriteCrashLog(UiLanguage.Pick("后台任务异常","Background task failed"),"",Convert.ToString(e.Exception),ExceptionDetail(e.Exception));
      };
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      var studio=new Studio(args.FirstOrDefault());
      Active=studio;
      Application.Run(studio);
    }
  }
  partial class Studio:Form {
    readonly string root=AppDomain.CurrentDomain.BaseDirectory;
    readonly string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PAXALLAX3.0");
#if !TEST
    static readonly string studioData=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PAXALLAX2.0");
    static readonly string legacyData=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PARALLAX");
    static readonly string olderData=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Tideframe");
#endif
    readonly WebView2 browser=new WebView2();
    readonly Dictionary<string,string> urls=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string,string> files=new Dictionary<string,string>(StringComparer.Ordinal);
    readonly HashSet<string> sources=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    readonly HashSet<string> documents=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    // Only a file opened or explicitly saved in this window is eligible.
    // Reject unattended writes if it disappeared or someone else edited it.
    readonly Dictionary<string,string> revisions=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    static string Revision(string path){
      var file=new FileInfo(path);
      return file.Exists?file.Length.ToString()+"@"+file.LastWriteTimeUtc.Ticks.ToString():null;
    }
    readonly object gate=new object();
    internal string crashDir{get{return data;}}
#if !TEST
    string lastCrashKey="";DateTime lastCrashAt=DateTime.MinValue;bool crashDialogOpen=false;
#endif
    readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=67108864,RecursionLimit=128};
    readonly int uiThreadId=Thread.CurrentThread.ManagedThreadId;
    volatile TcpListener mcpListener;
    Thread mcpThread;
    volatile bool mcpStopping;
    readonly object mcpGate=new object();
    readonly Dictionary<string,McpPending> mcpPending=new Dictionary<string,McpPending>();
    int mcpCounter,mcpPort;
    string mcpToken="";
    sealed class McpPending{
      public readonly ManualResetEventSlim Done=new ManualResetEventSlim(false);
      public string Json="";
    }
    readonly string initial;
    bool dirty,allowClose;
    const string host="https://studio.tideframe.local/";
    const string supported="*.mp4;*.mov;*.m4v;*.mkv;*.webm;*.avi;*.ts;*.mpg;*.wmv;*.mp3;*.wav;*.ogg;*.aac;*.flac;*.m4a;*.opus;*.wma;*.jpg;*.jpeg;*.png;*.bmp;*.webp;*.avif;*.psd;*.glb;*.gltf;*.obj;*.fbx";
    string recovery{get{return Path.Combine(data,"recovery.pvx");}}
    readonly object draftGate=new object();
    bool reloaded,viewDead;
    DateTime lastReload=DateTime.MinValue,lastHang=DateTime.MinValue;
    string rescueDir{get{return Path.Combine(data,"Rescues");}}
    string[] RescueFiles(){
      if(!Directory.Exists(rescueDir))return new string[0];
      return Directory.GetFiles(rescueDir,"*.pvx").Where(f=>System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(f),@"^[0-9]{19}_[0-9a-f]{32}\.pvx$")).OrderByDescending(f=>f,StringComparer.Ordinal).ToArray();
    }
    object[] RescueList(){
      lock(draftGate){
        return RescueFiles().Take(5).Select(f=>{
          string label=UiLanguage.Pick("未保存的工程","Unsaved project");
          try{if(File.Exists(f+".title"))label=File.ReadAllText(f+".title");}catch{}
          return (object)new {id=Path.GetFileNameWithoutExtension(f),title=label,time=(long)(File.GetLastWriteTimeUtc(f)-new DateTime(1970,1,1)).TotalMilliseconds};
        }).ToArray();
      }
    }
    object[] SaveRescue(string text,string title){
      if(String.IsNullOrWhiteSpace(text))throw new Exception(UiLanguage.Pick("当前工程没有可保存的内容","There is nothing to save in this project"));
      lock(draftGate){
        Directory.CreateDirectory(rescueDir);
        string path=Path.Combine(rescueDir,DateTime.UtcNow.Ticks.ToString("D19")+"_"+Guid.NewGuid().ToString("N")+".pvx");
        Write(path,text);
        try{Write(path+".title",title.Substring(0,Math.Min(200,title.Length)));}catch{}
        foreach(string file in RescueFiles().Skip(5)){
          try{File.Delete(file);File.Delete(file+".title");}catch{}
        }
        return RescueList();
      }
    }
    CoreWebView2 web{get{return browser.CoreWebView2;}}
    // 单独按下或松开 Alt 时，系统会给顶层窗体发 SC_KEYMENU 并进入菜单循环；
    // 嵌入的 WebView2 里没有菜单，这个循环会把方向键等快捷键全部吞掉，
    // 直到再点一次鼠标才恢复（例如 Alt+滚轮缩放后按 Shift+← → 失效）。直接拦掉。
    protected override void WndProc(ref Message m){
      if(m.Msg==0x0112&&(((int)m.WParam)&0xFFF0)==0xF100){m.Result=IntPtr.Zero;return;}
      base.WndProc(ref m);
    }
#if TEST
    // Test instances run outside the desktop. Keep the user's foreground app
    // and keyboard focus undisturbed while WebView measures playback.
    protected override bool ShowWithoutActivation { get { return true; } }
#endif
    // The Win32 window can accept move, resize and close while the browser
    // process starts. Show just the app mark on the normal canvas, with no
    // splash window, animation, or minimum display time.
    sealed class LaunchMark:Control {
      readonly Icon logo;
      internal LaunchMark(Icon icon,Color background){
        logo=icon;BackColor=background;Dock=DockStyle.Fill;TabStop=false;
        SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);
      }
      protected override void OnPaint(PaintEventArgs e){
        if(logo==null)return;
        int size=Math.Max(32,(int)Math.Round(50*e.Graphics.DpiX/96));
        e.Graphics.DrawIcon(logo,new Rectangle((Width-size)/2,(Height-size)/2,size,size));
      }
    }
    LaunchMark launch;
#if TEST
    long revealTime;
#endif
    readonly Task profileReady;
    void ShowEditor(){
      if(launch==null)return;
      launch.Dispose();launch=null;
#if TEST
      revealTime=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
#endif
    }
#if !TEST
    protected override bool ShowWithoutActivation {get{return job!=null;}}
#endif
    public Studio(string path):this(path,null){}
    Studio(string path,QueueRun run) {
      job=run;
      if(job!=null)allowClose=true;
      Text="PAXALLAX3.2";
      initial=path;
#if TEST
      data=Path.Combine(root,"test-profile");
#endif
      // Profile migration, the first file list and fonts can overlap native
      // control creation. Only the WebView profile must be ready before use.
      installedFonts=job==null?Task.Run(()=>ListFonts()):Task.FromResult(new string[0]);
      profileReady=job!=null?(Task)Task.FromResult(true):Task.Run(()=>{
        PrepareProfile();
        firstCatalog=Task.Run(()=>HomeCatalog());
      });
      BackColor=Color.FromArgb(12,12,12);
      Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
      StartPosition=FormStartPosition.CenterScreen;
      AutoScaleMode=AutoScaleMode.Dpi;
      MinimumSize=new Size(940,620);
      ClientSize=new Size(1490,890);
      WindowState=FormWindowState.Maximized;
      if(job!=null){
        WindowState=FormWindowState.Normal;
        StartPosition=FormStartPosition.Manual;
        Location=new Point(-30000,-30000);ShowInTaskbar=false;Opacity=0;
      }
      browser.DefaultBackgroundColor=BackColor;
      browser.Dock=DockStyle.Fill;
      Controls.Add(browser);
      launch=new LaunchMark(Icon,BackColor);
      Controls.Add(launch);launch.BringToFront();
      HandleCreated+=(s,e)=>Program.MatchTitleBar(Handle);
      Shown+=Start;
      FormClosed+=(sender,args)=>{if(Program.Active==this)Program.Active=null;};
      FormClosing+=(s,e)=>{
        if(!allowClose&&(dirty||voiceSession||encoder!=null)&&!viewDead&&web!=null&&e.CloseReason==CloseReason.UserClosing){
          e.Cancel=true;Send(new { @event="close" });return;
        }
        if(collecting!=null&&!viewDead&&e.CloseReason==CloseReason.UserClosing){
          collecting.Cancel();e.Cancel=true;return;
        }
        if(job==null&&activeJob!=null&&e.CloseReason==CloseReason.UserClosing){
          e.Cancel=true;
          if(closingQueue)return;
#if !TEST
          if(!activeJob.finalizing&&MessageBox.Show(this,UiLanguage.Pick("后台仍在渲染。退出会停止队列，未完成的任务下次可以从头重试。仍要退出吗？","Rendering is in progress. Quitting stops the queue. Unfinished jobs can be retried from the beginning next time. Quit now?"),Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){allowClose=false;Send(new {@event="keptOpen"});return;}
#endif
          // The worker may have finished while the confirmation was open.
          if(activeJob!=null){
            closingQueue=true;
            if(!activeJob.finalizing)SignalStop(activeJob);
            return;
          }
          e.Cancel=false;
        }
        StopQueue();
        if(collecting!=null)collecting.Cancel();
        AbortRender();StopSpeech();StopMatte();StopMotion();StopDepth();EndBeatReads();
      };
      FormClosed+=(s,e)=>{CloseMonitor();CancelTransfers();ClosePreviewCache();StopMcp();CloseSounds();};
#if TEST
      WindowState=FormWindowState.Normal;
      StartPosition=FormStartPosition.Manual;
      Location=new Point(-30000,-30000);ShowInTaskbar=false;
#endif
    }
#if !TEST
    static void CopyTree(string from,string to){
      Directory.CreateDirectory(to);
      foreach(var file in Directory.GetFiles(from))File.Copy(file,Path.Combine(to,Path.GetFileName(file)),true);
      foreach(var dir in Directory.GetDirectories(from))CopyTree(dir,Path.Combine(to,Path.GetFileName(dir)));
    }
#endif
    Task<string[]> installedFonts;
    Task<Obj> firstCatalog;
    static string[] ListFonts(){
      var names=new HashSet<string>();
      try{
        // A font with damaged metadata must not block startup.
        foreach(var font in FontFamily.Families){
          using(font){try{names.Add(font.Name);}catch{}}
        }
      }catch{}
      return names.OrderBy(f=>f).ToArray();
    }
    Obj HomeCatalog(){
      object[] rescues;
      try{rescues=RescueList();}catch{rescues=new object[0];}
      return new Obj{{"recent",Recent()},{"rescues",rescues},{"backup",File.Exists(recovery)}};
    }
    void PrepareProfile(){
#if !TEST
        if(!Directory.Exists(data)){
          if(Directory.Exists(studioData)){
            // Keep each release's browser profile, AI credentials and locks independent.
            Directory.CreateDirectory(data);
            foreach(var file in new[]{"recent-files.txt","recovery.pvx"}){
              string from=Path.Combine(studioData,file);
              try{if(File.Exists(from))File.Copy(from,Path.Combine(data,file),false);}catch{}
            }
            try{
              var rescues=Path.Combine(studioData,"Rescues");
              if(Directory.Exists(rescues)){
                Directory.CreateDirectory(rescueDir);
                foreach(var from in Directory.GetFiles(rescues,"*.pvx"))File.Copy(from,Path.Combine(rescueDir,Path.GetFileName(from)),false);
              }
            }catch{}
          }
          else if(Directory.Exists(legacyData))CopyTree(legacyData,data);
          else if(Directory.Exists(olderData))CopyTree(olderData,data);
        }
#endif
        Directory.CreateDirectory(data);
        UiLanguage.Load(data);
    }
    static void PrepareProtocol(){
      Task.Run(()=>{
        try{
          var codec=new JavaScriptSerializer();
          var request=codec.Deserialize<Obj>("{\"cmd\":\"init\"}");
          codec.Serialize(new {id="",data=(object)request});
        }catch(Exception err){Program.LogCrash("Startup IPC "+err);}
      });
    }
    async void Start(object sender,EventArgs e){
      try{
        await profileReady;
        if(IsDisposed||Disposing)return;
        if(job!=null)WatchWorkerStartup();
        var env=job==null?await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"WebView")):
          await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"QueueWebView32"),new CoreWebView2EnvironmentOptions{AdditionalBrowserArguments="--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"});
        if(IsDisposed||Disposing)return;
        // Prepare the small IPC codec off-thread during browser startup.
        // No project data, video frames or recent files are read here.
        PrepareProtocol();
        await browser.EnsureCoreWebView2Async(env);
        if(IsDisposed||Disposing)return;
        if(job!=null){
          if(job.cancel){Close();return;}
          await web.AddScriptToExecuteOnDocumentCreatedAsync("window.__paxRenderJob=true;");
        }
        web.Settings.AreDefaultContextMenusEnabled=false;
        web.Settings.AreBrowserAcceleratorKeysEnabled=false;
        web.Settings.IsZoomControlEnabled=false;
        web.Settings.IsPinchZoomEnabled=false;
        web.Settings.IsStatusBarEnabled=false;
        browser.SizeChanged+=(s,a)=>FitControls();
        FitControls();
        web.Settings.AreDevToolsEnabled=false;
        web.Settings.AreHostObjectsAllowed=false;
        web.SetVirtualHostNameToFolderMapping("studio.tideframe.local",Path.Combine(root,"ui"),CoreWebView2HostResourceAccessKind.Deny);
        web.NewWindowRequested+=(s,a)=>a.Handled=true;
        web.NavigationStarting+=(s,a)=>{if(a.Uri!=host+"index.html"&&a.Uri!=host)a.Cancel=true;else {voiceSession=false;microphoneTicket=DateTime.MinValue;CancelTransfers();CancelPreviewJobs();}};
        web.PermissionRequested+=(s,a)=>{
          a.State=CoreWebView2PermissionState.Deny;
          if(a.PermissionKind!=CoreWebView2PermissionKind.Microphone||!(a.Uri==host.TrimEnd('/')||a.Uri.StartsWith(host,StringComparison.Ordinal))||DateTime.UtcNow>microphoneTicket)return;
          microphoneTicket=DateTime.MinValue;
          try{a.SavesInProfile=false;}catch{}
          if(microphoneOK||MessageBox.Show(this,UiLanguage.Pick("允许使用麦克风录制配音吗？录音在本机处理，点击「加入时间轴」才会保存音频。","Allow microphone access for voiceover? Audio is processed locally and saved only when you choose Add to timeline."),UiLanguage.Pick("PAXALLAX3.2 · 麦克风","PAXALLAX3.2 · Microphone"),MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes){
            microphoneOK=true;a.State=CoreWebView2PermissionState.Allow;
          }
        };
        web.WebMessageReceived+=Message;
        web.ProcessFailed+=(s,a)=>{
          try{
            var k=a.ProcessFailedKind;
            if(job!=null){
              if(k==CoreWebView2ProcessFailedKind.RenderProcessExited||k==CoreWebView2ProcessFailedKind.BrowserProcessExited){
                job.failure=UiLanguage.Pick("后台渲染进程已退出","Background renderer exited");BeginInvoke((Action)Close);
              }
              return;
            }
            string desc="",rsn="";int exitCode=0;
            try{desc=a.ProcessDescription??"";}catch{}
            try{rsn=a.Reason.ToString();}catch{}
            try{exitCode=a.ExitCode;}catch{}
            string kind,cause,reason,advice;
            if(k==CoreWebView2ProcessFailedKind.RenderProcessExited){
              kind=UiLanguage.Pick("界面渲染进程崩溃","The interface renderer crashed");
              cause=rsn=="OutOfMemory"?UiLanguage.Pick("渲染内存不足","Insufficient rendering memory"):UiLanguage.Pick("渲染进程意外退出","Renderer exited unexpectedly");
              reason=UiLanguage.Pick("界面渲染进程已退出","The interface renderer exited")+(desc.Length>0?UiLanguage.Pick("（"," (")+desc+UiLanguage.Pick("）",")"):"")+(rsn.Length>0?UiLanguage.Pick("，原因：",", reason  ")+ProcessReasonText(rsn):"")+(exitCode!=0?UiLanguage.Pick("，退出码 ",", exit code ")+exitCode:"")+"。";
              advice=UiLanguage.Pick("正在重新载入编辑器。请在主页查看恢复副本或自动草稿。如果重复出现，请降低预览精度和缓存上限。","Reloading the editor. Check Home for a recovery copy or autosave. Lower the preview resolution and cache limit if this happens again.");
            }else if(k==CoreWebView2ProcessFailedKind.RenderProcessUnresponsive){
              kind=UiLanguage.Pick("界面渲染进程无响应","The interface renderer stopped responding");
              cause=UiLanguage.Pick("界面渲染繁忙或卡住","Renderer busy or unresponsive");
              reason=UiLanguage.Pick("界面渲染进程长时间没有响应","The renderer has not responded for a while")+(desc.Length>0?UiLanguage.Pick("（"," (")+desc+UiLanguage.Pick("）",")"):"")+"。";
              if((DateTime.UtcNow-lastHang).TotalSeconds<60)return;
              lastHang=DateTime.UtcNow;
              advice=UiLanguage.Pick("复杂工程或大素材可能需要更长时间。可先继续等待。若一直无响应，可重启并在主页查找恢复副本。","Large assets or complex projects can take longer. You can keep waiting. If the editor stays unresponsive, restart and look for a recovery copy on Home.");
            }else if(k==CoreWebView2ProcessFailedKind.BrowserProcessExited){
              kind=UiLanguage.Pick("WebView2 浏览器进程崩溃","WebView2 browser process crashed");
              cause=rsn=="OutOfMemory"?UiLanguage.Pick("内存不足","Out of memory"):UiLanguage.Pick("浏览器核心进程退出","Browser process exited");
              reason=UiLanguage.Pick("内嵌浏览器核心进程已退出","The embedded browser process exited")+(rsn.Length>0?UiLanguage.Pick("，原因：",", reason  ")+ProcessReasonText(rsn):"")+(exitCode!=0?UiLanguage.Pick("，退出码 ",", exit code ")+exitCode:"")+"。";
              advice=UiLanguage.Pick("请重启并在主页查找恢复副本。如果重复出现，请检查 WebView2 运行时和诊断日志。","Restart and check Home for a recovery copy. If this happens again, check the WebView2 Runtime and diagnostic log.");
            }else if(k==CoreWebView2ProcessFailedKind.GpuProcessExited){
              kind=UiLanguage.Pick("图形加速进程崩溃","GPU process crashed");
              cause=rsn=="OutOfMemory"?UiLanguage.Pick("显存不足","Insufficient graphics memory"):UiLanguage.Pick("图形进程异常退出","GPU process exited unexpectedly");
              reason=UiLanguage.Pick("图形加速进程已退出","The GPU process exited")+(rsn.Length>0?UiLanguage.Pick("，原因：",", reason  ")+ProcessReasonText(rsn):"")+(exitCode!=0?UiLanguage.Pick("，退出码 ",", exit code ")+exitCode:"")+"。";
              advice=UiLanguage.Pick("WebView2 会自动重启图形进程；若预览画面异常，请重新载入界面，或更新显卡驱动、降低预览精度与缓存上限。","WebView2 will restart the GPU process. If the preview looks wrong, reload, update the graphics driver or lower the preview resolution and cache limit.");
            }else if(k==CoreWebView2ProcessFailedKind.UtilityProcessExited){
              kind=UiLanguage.Pick("WebView2 组件进程异常","WebView2 component error");
              cause=UiLanguage.Pick("浏览器组件进程退出","Browser component exited");
              reason=UiLanguage.Pick("内嵌浏览器的辅助组件进程已退出","An embedded browser helper exited")+(desc.Length>0?UiLanguage.Pick("（"," (")+desc+UiLanguage.Pick("）",")"):"")+(exitCode!=0?UiLanguage.Pick("，退出码 ",", exit code ")+exitCode:"")+"。";
              advice=UiLanguage.Pick("尝试重新载入界面或重启 PAXALLAX3.2；若反复出现，请把 crash.log 提供给开发者。","Reload or restart PAXALLAX3.2. If this continues, share crash.log with the developer.");
            }else{
              kind=UiLanguage.Pick("WebView2 进程异常","WebView2 process error");
              cause=UiLanguage.Pick("内嵌浏览器进程异常","Embedded browser error");
              reason=UiLanguage.Pick("内嵌浏览器的子进程异常：","Embedded browser subprocess failed  ")+k+(desc.Length>0?UiLanguage.Pick("（"," (")+desc+UiLanguage.Pick("）",")"):"")+(rsn.Length>0?UiLanguage.Pick("，原因：",", reason  ")+ProcessReasonText(rsn):"")+"。";
              advice=UiLanguage.Pick("如果界面显示异常，请重新载入界面或重启 PAXALLAX3.2。","If the interface looks wrong, reload or restart PAXALLAX3.2.");
            }
            var sb=new StringBuilder();
            sb.Append(UiLanguage.Pick("时间：","Time  ")).Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")).Append("\r\n");
            sb.Append(UiLanguage.Pick("版本：PAXALLAX3.2\r\n","Version PAXALLAX3.2\r\n"));
            sb.Append(UiLanguage.Pick("进程事件：","Process event  ")).Append(k).Append("\r\n");
            sb.Append(UiLanguage.Pick("进程说明：","Process details  ")).Append(desc).Append("\r\n");
            sb.Append(UiLanguage.Pick("失败原因状态：","Failure status  ")).Append(rsn).Append("\r\n");
            sb.Append(UiLanguage.Pick("退出码：","Exit code  ")).Append(exitCode).Append("\r\n");
            sb.Append(UiLanguage.Pick("日志文件：","Log file  ")).Append(Program.CrashLogFile);
            if(k==CoreWebView2ProcessFailedKind.RenderProcessExited||k==CoreWebView2ProcessFailedKind.BrowserProcessExited){
              if(collecting!=null)collecting.Cancel();
              AbortRender();StopSpeech();StopMatte();StopMotion();StopDepth();EndBeatReads();
              CloseMonitor();viewDead=true;
              if(k==CoreWebView2ProcessFailedKind.RenderProcessExited){
                try{
                  if((DateTime.UtcNow-lastReload).TotalSeconds<25||web==null)throw new InvalidOperationException();
                  lastReload=DateTime.UtcNow;reloaded=true;web.Reload();
                }catch{advice=UiLanguage.Pick("自动重载已停止。请重新启动软件，在主页查看恢复副本或自动草稿。","Automatic reload stopped. Restart the app and check Home for a recovery copy or autosave.");}
              }
            }
            // Never start a modal message loop inside WebView2 callbacks.
            ReportCrashLater(kind,cause,reason,advice,sb.ToString());
          }catch(Exception pfErr){Program.LogCrash("ProcessFailed "+pfErr);}
        };
        web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
        web.WebResourceRequested+=(s,a)=>{
          try{
            Uri u;
            if(!Uri.TryCreate(a.Request.Uri,UriKind.Absolute,out u))return;
            if(u.Scheme=="data"||u.Scheme=="blob")return;
            if(u.Scheme=="https"&&u.Host=="studio.tideframe.local")return;
            string file=null;
            lock(gate){files.TryGetValue(a.Request.Uri,out file);}
            if(file!=null){ServeMedia(a,file);return;}
            a.Response=env.CreateWebResourceResponse(null,403,"Denied","Content-Type: text/plain");
          }catch(Exception err){
            Program.LogCrash("Resource "+err);
            try{a.Response=env.CreateWebResourceResponse(null,500,"Error","Content-Type: text/plain");}catch{}
          }
        };
        web.NavigationCompleted+=(sender2,reply)=>{
          if(job!=null&&!reply.IsSuccess){job.failure="Could not start the background renderer";BeginInvoke((Action)Close);return;}
          if(launch==null)return;
          // A failed navigation must also reveal the built-in error page.
          if(!reply.IsSuccess){ShowEditor();return;}
          // Release the cover on the first drawn frame. The fallback is
          // only for startup script failure or a suspended/hidden renderer.
          DismissIfSuspended();
        };
#if TEST
        if(job==null)web.NavigationCompleted+=Smoke;
#endif
        web.Navigate(host+"index.html");
      }catch(Exception err){
        if(job!=null){job.failure=err.Message;if(!IsDisposed)Close();return;}
#if TEST
        File.WriteAllText(Path.Combine(root,"failure.log"),err.ToString());
#else
        ReportCrash(UiLanguage.Pick("启动失败","Startup failed"),UiLanguage.Pick("编辑器初始化失败","Editor initialization failed"),err.Message,UiLanguage.Pick("请确认软件目录完整、用户目录可以写入，并已安装 Edge WebView2 运行时。","Check that all app files are present, the user folder is writable and the Edge WebView2 Runtime is installed."),Program.ExceptionDetail(err),true);
#endif
        allowClose=true;Close();
      }
    }
    async void DismissIfSuspended(){
      await Task.Delay(450);
      if(!IsDisposed&&!Disposing)ShowEditor();
    }
    void Send(object data){
      try{
        if(IsDisposed)return;
        string text;
        try{text=json.Serialize(data);}catch{return;}
        if(text==null)return;
        if(Thread.CurrentThread.ManagedThreadId!=uiThreadId||InvokeRequired){
          try{BeginInvoke((Action)(()=>{try{if(!IsDisposed&&web!=null)web.PostWebMessageAsJson(text);}catch{}}));}catch{}
          return;
        }
        if(web==null)return;
        web.PostWebMessageAsJson(text);
      }catch{}
    }
    static string S(Obj m,string key,string fallback=""){return m.ContainsKey(key)&&m[key]!=null?Convert.ToString(m[key],CultureInfo.InvariantCulture):fallback;}
    static int N(Obj m,string key,int min,int max){
      int n=int.Parse(S(m,key));if(n<min||n>max)throw new Exception("参数超出范围 "+key);return n;
    }
    static double D(Obj m,string key,double min,double max){
      double d=double.Parse(S(m,key),CultureInfo.InvariantCulture);
      if(double.IsNaN(d)||double.IsInfinity(d)||d<min||d>max)throw new Exception("参数超出范围 "+key);
      return d;
    }
    static string safeName(string name){return String.Join("_",name.Split(Path.GetInvalidFileNameChars())).Trim().TrimEnd('.');}
    static string Local(string path){
      if(String.IsNullOrWhiteSpace(path)||!Path.IsPathRooted(path)||path.StartsWith(@"\\")||path.Substring(2).Contains(":"))throw new Exception("请选择本地文件");
      path=Path.GetFullPath(path);
      if(!File.Exists(path))throw new Exception("找不到文件 "+Path.GetFileName(path));
      return path;
    }
    static bool Has(string path, string suffixes){
      return suffixes.Split(';').Contains("*"+Path.GetExtension(path).ToLowerInvariant());
    }
    void FitControls(){
      if(browser.Width<50||web==null)return;
      using(var graphics=browser.CreateGraphics()){
        var cssWidth=browser.Width*96.0/graphics.DpiX;
        var cssHeight=browser.Height*96.0/graphics.DpiY;
        browser.ZoomFactor=Math.Min(1,Math.Max(.56,Math.Min(cssWidth/1190,cssHeight/685)));
      }
    }
    sealed class MediaSlice:Stream {
      readonly FileStream file;
      readonly long first,length;
      public MediaSlice(string path,long start,long size) {
        file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete,65536,FileOptions.RandomAccess);
        first=start;length=size;file.Position=start;
      }
      public override bool CanSeek {get{return true;}}
      public override bool CanRead {get{return true;}}
      public override bool CanWrite {get{return false;}}
      public override long Length {get{return length;}}
      public override long Position {
        get{return file.Position-first;}
        set{if(value<0)throw new IOException("Negative media position");file.Position=first+value;}
      }
      public override int Read(byte[] buffer,int offset,int count){
        try{
          if(count<=0||buffer==null||offset<0||offset+buffer.Length<count)return 0;
          long left=length-Position;
          if(left<=0)return 0;
          return file.Read(buffer,offset,(int)Math.Min((long)count,left));
        }catch{return 0;}
      }
      public override long Seek(long offset,SeekOrigin origin){
        long basePos=origin==SeekOrigin.Current?Position:origin==SeekOrigin.End?Length:0;
        long target=basePos+offset;
        if(target<0)target=0;
        if(target>length)target=length;
        try{file.Position=first+target;}catch{}
        return target;
      }
      public override void Flush(){}
      public override void SetLength(long len){throw new NotSupportedException();}
      public override void Write(byte[] data,int offset,int count){throw new NotSupportedException();}
      protected override void Dispose(bool disposing){if(disposing)file.Dispose();base.Dispose(disposing);}
    }
    void ServeMedia(CoreWebView2WebResourceRequestedEventArgs e,string path){
      try{
        string ext=Path.GetExtension(path).ToLowerInvariant();
        string mime=ext==".jpg"||ext==".jpeg"?"image/jpeg":ext==".mp3"?"audio/mpeg":ext==".m4a"?"audio/mp4":
          (ext==".psd"||ext==".fbx")?"application/octet-stream":ext==".glb"?"model/gltf-binary":ext==".gltf"?"model/gltf+json":ext==".obj"?"text/plain":
          Has(path,"*.png;*.bmp;*.avif;*.webp")?"image/"+ext.Substring(1):
          Has(path,"*.wav;*.flac;*.aac;*.ogg;*.opus")?"audio/"+ext.Substring(1):
          ext==".webm"?"video/webm":ext==".mov"?"video/quicktime":"video/mp4";
        string headers="Access-Control-Allow-Origin: https://studio.tideframe.local\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nContent-Type: "+mime+"\r\n";
        long size=new FileInfo(path).Length;
        if(size<0)size=0;
        long start=0,end=Math.Max(0,size-1);
        bool partial=false;
        string rangeHeader=null;
        try{if(e.Request.Headers.Contains("Range"))rangeHeader=e.Request.Headers.GetHeader("Range");}catch{}
        if(!String.IsNullOrEmpty(rangeHeader)&&size>0){
          try{
            var range=rangeHeader.Replace("bytes=","").Split('-');
            long a=0,b=size-1;
            if(range.Length>0&&range[0].Length>0)a=long.Parse(range[0],CultureInfo.InvariantCulture);
            if(range.Length>1&&range[1].Length>0)b=long.Parse(range[1],CultureInfo.InvariantCulture);
            if(a<0)a=0;
            if(b>=size)b=size-1;
            if(a<=b&&a<size){start=a;end=b;partial=true;}
          }catch{partial=false;start=0;end=Math.Max(0,size-1);}
        }
#if TEST
        if(size>4194304)Log("Range "+(partial?rangeHeader:"full")+" / "+size);
#endif
        // A media element can open bytes=0- for a thumbnail or soundtrack.
        // WebView can otherwise occupy the host bridge for the whole file,
        // stalling timestamp reads even when the decoder and disk are idle.
        // Keep fixed ranges, HEAD and full downloads unchanged.
        if(partial&&e.Request.Method=="GET"&&rangeHeader.EndsWith("-",StringComparison.Ordinal)&&Has(path,"*.mp4;*.m4v;*.mov")){
          const long span=1024*1024;
          if(end-start>=span)end=start+span-1;
        }
        long count=size>0?Math.Max(0,end-start+1):0;
        if(partial)headers+="Content-Range: bytes "+start+"-"+end+"/"+size+"\r\n";
        headers+="Content-Length: "+count+"\r\n";
        Stream content=null;
        if(e.Request.Method!="HEAD"&&count>0)content=new MediaSlice(path,start,count);
        e.Response=web.Environment.CreateWebResourceResponse(content,partial?206:200,partial?"Partial Content":"OK",headers);
      }catch(Exception err){
        try{Program.LogCrash("Media "+path+" "+err.Message);}catch{}
        try{e.Response=web.Environment.CreateWebResourceResponse(null,416,"Range Not Satisfiable","Content-Type: text/plain");}catch{}
      }
    }
    // The media element and its audio track may still be reading an open-ended
    // range from WebView. Small preview requests must not wait for that stream.
    // Resolve strictly through the same per-session file table as ServeMedia.
    // The UI thread lends a private buffer to each read and only returns
    // it after copying into WebView. Keeping one spare per size (1 KiB ..
    // 2 MiB) avoids repeated large allocations and retains under 4 MiB.
    const int PreviewMinBlock=1024,PreviewBuckets=12,PreviewMaxBlock=PreviewMinBlock<<(PreviewBuckets-1);
    readonly byte[][] previewScratch=new byte[PreviewBuckets][];
    int previewBytesInFlight;
    async Task PreviewRange(string request,Obj m){
      string key=S(m,"url"),file;
      lock(gate){files.TryGetValue(key,out file);}
      long first;
      if(file==null||!Has(file,"*.mp4;*.m4v;*.mov")||!long.TryParse(S(m,"start"),NumberStyles.None,CultureInfo.InvariantCulture,out first)||first<0)
        throw new IOException("未找到预览素材");
      int length=N(m,"length",1,PreviewMaxBlock),bucket=0,capacity=PreviewMinBlock;
      while(capacity<length){capacity<<=1;bucket++;}
      if(previewBytesInFlight+capacity>16777216)throw new IOException("预览缓冲区忙");
      var bytes=previewScratch[bucket];
      previewScratch[bucket]=null;
      previewBytesInFlight+=capacity;
      try{
        var received=await Task.Run(()=>{
          // Read the requested slice directly into our buffer. A separate
          // FileStream read-ahead buffer would be discarded after this call.
          using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete,1,FileOptions.RandomAccess)){
            if(first>=stream.Length)throw new IOException("超出视频长度");
            int count=(int)Math.Min((long)length,stream.Length-first);
            if(bytes==null)bytes=new byte[capacity];
            stream.Position=first;
            for(int written=0;written<count;){
              int n=stream.Read(bytes,written,count-written);
              if(n<=0)throw new EndOfStreamException();
              written+=n;
            }
            return count;
          }
        });
        if(web==null||IsDisposed)return;
        // Only the exact bytes read are visible to the renderer, including at EOF.
        using(var region=web.Environment.CreateSharedBuffer((ulong)received)){
          using(var sink=region.OpenStream())sink.Write(bytes,0,received);
          web.PostSharedBufferToScript(region,CoreWebView2SharedBufferAccess.ReadOnly,
            json.Serialize(new {purpose="previewRange",request=request}));
        }
      }finally{
        previewBytesInFlight-=capacity;
        if(previewScratch[bucket]==null)previewScratch[bucket]=bytes;
      }
    }
    string Url(string path){
      lock(gate){
        string url;
        if(urls.TryGetValue(path,out url))return url;
        url="https://media.tideframe.local/"+Guid.NewGuid().ToString("N")+Path.GetExtension(path).ToLowerInvariant();
        files[url]=path;
        urls[path]=url;
        return url;
      }
    }
    // Only resolve local, non-linked companions underneath a model the user
    // already opened. Never use the file's URI as a network request.
    string ModelCompanion(Obj m){
      string origin=Local(S(m,"path")),relative=S(m,"name").Replace('/','\\');
      if(!sources.Contains(origin)||!Has(origin,"*.gltf;*.obj;*.fbx")||Path.IsPathRooted(relative)||relative.Length>540)return null;
      string baseDir=Path.GetDirectoryName(origin),file=baseDir;
      foreach(var piece in relative.Split('\\')){
        if(String.IsNullOrWhiteSpace(piece)||piece=="."||piece==".."||piece.EndsWith(".")||piece.EndsWith(" ")||piece.IndexOfAny(Path.GetInvalidFileNameChars())>=0)return null;
        file=Path.Combine(file,piece);
        if(!File.Exists(file)&&!Directory.Exists(file))return null;
        if((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)return null;
      }
      if(!File.Exists(file)||!Has(file,"*.bin;*.mtl;*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.avif"))return null;
      if(!Path.GetFullPath(file).StartsWith(baseDir.TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))return null;
      long size=new FileInfo(file).Length;
      if(size>(Has(file,"*.mtl")?4194304:Has(file,"*.bin")?268435456:67108864))throw new Exception("模型引用文件过大，请缩小贴图或简化模型");
      sources.Add(file);
      RecordCompanion(origin,file);
      return Url(file);
    }
    string recentPath{get{return Path.Combine(data,"recent-files.txt");}}
    string[] Recent(){
      try{
        if(File.Exists(recentPath))return File.ReadAllLines(recentPath,Encoding.UTF8).Where(x=>Has(x,"*.pvx")).Take(12).ToArray();
      }catch{}
      return new string[0];
    }
    readonly object recentGate=new object();
    Task<string[]> Remember(string path,bool remove){
      bool add=!remove&&documents.Contains(path);
      return Task.Run(()=>{
        lock(recentGate){
          var entries=Recent().Where(x=>!x.Equals(path,StringComparison.OrdinalIgnoreCase));
          if(add)entries=(new[]{path}).Concat(entries);
          var result=entries.Take(12).ToArray();
          Write(recentPath,String.Join(Environment.NewLine,result));
          return result;
        }
      });
    }
    async Task<object> Document(string path){
      path=Local(path);
      if(!Has(path,"*.pvx"))throw new Exception("请选择有效的 .pvx 工程");
      documents.Add(path);
      return new {project=await ReadProjectData(path),path=path};
    }
    async Task<object> ReadOne(string path){
      path=Local(path);
      var name=Path.GetFileName(path);
      if(Has(path,"*.pvx"))return await Document(path);
      if(Has(path,"*.txt;*.srt;*.lrc")){
        if(new FileInfo(path).Length>2000000)throw new Exception("歌词文件过大");
        string lyrics;
        try{lyrics=File.ReadAllText(path,new UTF8Encoding(false,true));}
        catch(DecoderFallbackException){lyrics=File.ReadAllText(path,Encoding.GetEncoding(936));}
        return new {lyrics=lyrics,name=name};
      }
      if(!Has(path,supported))throw new Exception("不支持的文件 "+name);
      string type=Has(path,"*.glb;*.gltf;*.obj;*.fbx")?"model":
        Has(path,"*.jpg;*.jpeg;*.png;*.bmp;*.webp;*.avif;*.psd")?"image":
        Has(path,"*.mp3;*.wav;*.ogg;*.aac;*.flac;*.m4a;*.opus;*.wma")?"audio":"video";
      if(type=="model"&&new FileInfo(path).Length>268435456)throw new Exception("模型文件过大，请控制在 256 MB 以内");
      bool hasAudio=type=="audio";
      if(type=="video")hasAudio=await Task.Run(()=>HasAudio(path));
      sources.Add(path);
      var stamp=type=="video"||type=="image"?PreviewStamp(path):null;
      return new {name=name,path=path,type=type,url=Url(path),hasAudio=hasAudio,previewStamp=stamp};
    }
    async Task<List<object>> Media(string[] files){
      var list=new List<object>();
      foreach(string path in files){
        try{list.Add(await ReadOne(path));}catch(Exception e){list.Add(new {error=e.Message});}
      }
      return list;
    }
    string MediaPath(Obj m){
      var path=Local(S(m,"path"));
      if(!sources.Contains(path))throw new Exception("请先导入素材");
      return path;
    }
    static void Replace(string tmp,string final){
      // Never delete the destination to bypass a lock. Retry the atomic operation
      // only while this is still the file the user elected to replace.
      var old=new FileInfo(final);
      if(!old.Exists){File.Move(tmp,final);return;}
      long length=old.Length;
      DateTime modified=old.LastWriteTimeUtc;
      for(int attempt=0;;attempt++){
        try{File.Replace(tmp,final,null);return;}
        catch(IOException io){
          if(!File.Exists(tmp)||!File.Exists(final))throw;
          if(attempt==5)throw new IOException("无法替换「"+Path.GetFileName(final)+"」。请确认文件未被其他程序占用，或另存为新文件。"+io.Message,io);
          Thread.Sleep(30<<attempt);
          old.Refresh();
          if(!old.Exists||old.Length!=length||old.LastWriteTimeUtc!=modified)throw new IOException("目标文件在保存期间发生变化，请另存为新文件。",io);
        }
      }
    }
    static void CommitFile(string path,bool durable,string expected,Action<Stream> fill){
      string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
      try{
        using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
          fill(stream);
          if(durable)stream.Flush(true);
        }
        if(expected!=null&&Revision(path)!=expected)throw new IOException(UiLanguage.Pick("原工程已移动或被外部修改，请另存为新工程。","The project was moved or modified externally. Use Save As."));
        Replace(tmp,path);
      }
      finally{try{if(File.Exists(tmp))File.Delete(tmp);}catch(IOException){}}
    }
    static string Write(string path,string text,bool durable=false,string expected=null,bool receipt=false){
      if(path.EndsWith(".pvx",StringComparison.OrdinalIgnoreCase)&&Encoding.UTF8.GetByteCount(text)>MaxProjectBytes)throw new IOException(ProjectSizeError);
      string digest=null;
      CommitFile(path,durable,expected,stream=>{
        using(var hash=receipt?SHA256.Create():null)
        using(var pipe=receipt?new CryptoStream(stream,hash,CryptoStreamMode.Write,true):null){
          using(var writer=new StreamWriter((Stream)pipe??stream,new UTF8Encoding(false),32768,true))writer.Write(text);
          if(pipe!=null){pipe.FlushFinalBlock();digest=Convert.ToBase64String(hash.Hash);}
        }
      });
      return digest;
    }
    // A collected project is written with portable media links, while the
    // recovery document keeps the original absolute paths. Only retire a
    // draft that still belongs to this exact document snapshot.
    void RetireDraft(string projectText,string digest){
      lock(draftGate){
        var stamp=Revision(recovery);
        if(stamp==null)return;
        if(String.IsNullOrEmpty(digest)){
          if(File.ReadAllText(recovery)!=projectText)return;
        }else{
          using(var file=new FileStream(recovery,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan))
          using(var hash=SHA256.Create()){
            if(file.Length>MaxProjectBytes||Convert.ToBase64String(hash.ComputeHash(file))!=digest)return;
          }
        }
        if(Revision(recovery)==stamp)File.Delete(recovery);
      }
    }
    // An unchanged recovery snapshot is already UTF-8 on disk. Avoid a
    // second JSON walk, UTF-8 conversion and WebView transfer on the UI.
    // Open the same file for verification and copy under a read lock.
    string SaveCurrentDraft(string path,string expected,string digest){
      lock(draftGate){
        if(!File.Exists(recovery))return null;
        string snapshot;
        using(var file=new FileStream(recovery,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan)){
          if(file.Length<2||file.Length>MaxProjectBytes)return null;
          snapshot=Revision(recovery);
          using(var hash=SHA256.Create())if(Convert.ToBase64String(hash.ComputeHash(file))!=digest)return null;
          file.Position=0;
          CommitFile(path,true,expected,stream=>file.CopyTo(stream,65536));
        }
        try{if(Revision(recovery)==snapshot)File.Delete(recovery);}catch{}
        return Revision(path);
      }
    }
    string SavePath(string name,string ext,string desc){
#if TEST
      return Path.Combine(root,(name.StartsWith("StabQA",StringComparison.Ordinal)?"stabilized.":"result.")+ext);
#else
      using(var dialog=new SaveFileDialog{FileName=safeName(name),Filter=desc+"|*."+ext,DefaultExt=ext,AddExtension=true,OverwritePrompt=true,RestoreDirectory=true}){
        if(dialog.ShowDialog(this)!=DialogResult.OK)return null;
        if(!Has(dialog.FileName,"*."+ext))throw new Exception("请选择 ."+ext+" 扩展名");
        if(sources.Contains(dialog.FileName))throw new Exception("不能覆盖工程中的原始素材");
        return dialog.FileName;
      }
#endif
    }
    bool ReportCrash(string kind,string cause,string reason,string advice,string detail,bool popup){
      try{
        kind=String.IsNullOrEmpty(kind)?UiLanguage.Pick("程序异常","Application error"):kind;
        cause=String.IsNullOrEmpty(cause)?UiLanguage.Pick("未知原因","Unknown cause"):cause;
        reason=String.IsNullOrEmpty(reason)?UiLanguage.Pick("未提供错误信息","No error message provided"):reason;
        advice=String.IsNullOrEmpty(advice)?UiLanguage.Pick("可以重试当前操作；若问题反复出现，请把 crash.log 提供给开发者。","Try again. If the issue persists, share crash.log with the developer."):advice;
        reason=Program.Redact(reason);detail=Program.Redact(detail);
        bool logged=Program.WriteCrashLog(kind,cause,reason,detail);
#if TEST
        try{Log("Crash "+kind+" | "+cause+" | "+reason);}catch{}
#endif
        if(popup)QueueCrashPopup(kind,cause,reason,advice,detail);
        return logged;
      }catch{return false;}
    }
    void ReportCrashLater(string kind,string cause,string reason,string advice,string detail){
      ReportCrash(kind,cause,reason,advice,detail,false);
      try{
        if(IsDisposed)return;
        BeginInvoke((Action)(()=>QueueCrashPopup(kind,cause,reason,advice,detail)));
      }catch{}
    }
    internal void ReportException(string kind,Exception error,bool popup){
      try{
        Exception inner=error;
        while(inner!=null&&(inner is AggregateException||inner is System.Reflection.TargetInvocationException)&&inner.InnerException!=null)inner=inner.InnerException;
        string cause,reason,advice;
        Program.AnalyzeException(inner,out cause,out reason,out advice);
        ReportCrash(kind,cause,reason,advice,Program.ExceptionDetail(error),popup);
      }catch{}
    }
    void QueueCrashPopup(string kind,string cause,string reason,string advice,string detail){
#if TEST
      return;
#else
      try{
        if(IsDisposed)return;
        string key=kind+"|"+reason;
        var now=DateTime.UtcNow;
        if(key==lastCrashKey&&(now-lastCrashAt).TotalSeconds<6)return;
        lastCrashKey=key;lastCrashAt=now;
        if(InvokeRequired){try{BeginInvoke((Action)(()=>ShowCrash(kind,cause,reason,advice,detail)));}catch{}return;}
        ShowCrash(kind,cause,reason,advice,detail);
      }catch{}
#endif
    }
    // The renderer can be gone or busy. Copy the last complete file without
    // asking WebView2 for data, never changing an original project or a draft.
    static void DuplicateDraft(string source,string target){
      if(!Has(target,"*.pvx"))throw new IOException(UiLanguage.Pick("请选择 .pvx 工程文件","Choose a .pvx project file"));
      if(File.Exists(target))throw new IOException(UiLanguage.Pick("请换一个新文件名，以免覆盖现有工程","Use a new name to avoid overwriting an existing project"));
      string stage=target+"."+Guid.NewGuid().ToString("N")+".tmp";
      try{
        using(var input=new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)){
          if(input.Length<2)throw new IOException(UiLanguage.Pick("最近的自动草稿没有可恢复的内容","The latest autosave contains no recoverable data"));
          using(var output=new FileStream(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
            input.CopyTo(output);
            output.Flush(true);
          }
        }
        File.Move(stage,target);
      }finally{try{if(File.Exists(stage))File.Delete(stage);}catch{}}
    }
    async Task<bool> ExportDraft(IWin32Window owner){
      string target;
      using(var dialog=new SaveFileDialog{FileName=UiLanguage.Pick("恢复工程 ","Recover project ")+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".pvx",Filter=UiLanguage.Pick("PAXALLAX3.2 工程|*.pvx","PAXALLAX3.2 project|*.pvx"),DefaultExt="pvx",AddExtension=true,OverwritePrompt=false,RestoreDirectory=true}){
        if(dialog.ShowDialog(owner)!=DialogResult.OK)return false;
        target=dialog.FileName;
      }
      await Task.Run(()=>DuplicateDraft(recovery,target));
      return true;
    }
    void ShowCrash(string kind,string cause,string reason,string advice,string detail){
#if TEST
      return;
#else
      if(crashDialogOpen||IsDisposed)return;
      try{
        crashDialogOpen=true;
        bool hang=kind=="界面渲染进程无响应"||kind=="The interface renderer stopped responding";
        bool canRestart=hang||viewDead;
        string last="";
        if(canRestart||kind=="界面渲染进程崩溃"||kind=="The interface renderer crashed"){
          try{if(File.Exists(recovery))last=File.GetLastWriteTime(recovery).ToString("MM-dd HH:mm:ss");}catch{}
          if(last.Length==0&&dirty)advice+=UiLanguage.Pick(" 暂未找到自动草稿。"," No autosave found.");
        }
        using(var dlg=new CrashDialog(kind,cause,Program.Redact(reason),advice,Program.Redact(detail),canRestart,hang,last,ExportDraft)){
          try{
            if(Visible&&IsHandleCreated)dlg.ShowDialog(this);
            else dlg.ShowDialog();
            if(dlg.RequestRestart&&!IsDisposed){
              var start=new ProcessStartInfo(Application.ExecutablePath){WorkingDirectory=root,UseShellExecute=true};
              try{
                if(Process.Start(start)==null)throw new InvalidOperationException(UiLanguage.Pick("系统未能创建新的应用窗口","Windows could not create a new app window"));
                allowClose=true;Close();
              }catch(Exception ex){
                MessageBox.Show(this,UiLanguage.Pick("无法重新启动。可以手动打开软件，再从主页恢复工程。\n","Restart failed. Open the app manually and recover your project from Home.\n")+ex.Message,"PAXALLAX3.2",MessageBoxButtons.OK,MessageBoxIcon.Error);
              }
            }
          }catch{}
        }
      }catch{
        try{MessageBox.Show(Program.DescribeCrash(kind,cause,reason,advice,detail),"PAXALLAX3.2 · "+kind,MessageBoxButtons.OK,MessageBoxIcon.Error);}catch{}
      }finally{crashDialogOpen=false;}
#endif
    }
    static string ProcessReasonText(string reason){
      switch(reason){
        case "Crashed":return UiLanguage.Pick("进程崩溃","Process crashed");
        case "OutOfMemory":return UiLanguage.Pick("内存不足","Out of memory");
        case "Unresponsive":return UiLanguage.Pick("无响应","Not responding");
        case "Terminated":return UiLanguage.Pick("被终止","Terminated");
        case "LaunchFailed":return UiLanguage.Pick("启动失败","Startup failed");
        case "ProfileDeleted":return UiLanguage.Pick("用户数据目录被删除","User data folder deleted");
        case "AbnormalExit":return UiLanguage.Pick("异常退出","Unexpected exit");
        case "NormalExit":return UiLanguage.Pick("正常退出","Normal exit");
        case "IntegrityFailure":return UiLanguage.Pick("完整性校验失败","Integrity check failed");
        case "Unexpected":return UiLanguage.Pick("意外错误","Unexpected error");
        default:return String.IsNullOrEmpty(reason)?UiLanguage.Pick("未知原因","Unknown cause"):reason;
      }
    }
    static void EnsureTls(){
      try{ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;}catch{}
    }
    static object AiHttp(Obj m){
      string url=S(m,"url").Trim();
      Uri uri;
      if(!Uri.TryCreate(url,UriKind.Absolute,out uri)||(uri.Scheme!="http"&&uri.Scheme!="https"))throw new Exception("AI 接口地址需以 http:// 或 https:// 开头");
      string method=S(m,"method","POST").ToUpperInvariant();
      if(method!="POST"&&method!="GET"&&method!="HEAD")method="POST";
      string body=S(m,"body","");
      int timeout=120000;
      try{
        if(m.ContainsKey("timeoutMs")&&m["timeoutMs"]!=null){
          int parsed=Convert.ToInt32(m["timeoutMs"],CultureInfo.InvariantCulture);
          timeout=Math.Max(1000,Math.Min(300000,parsed));
        }
      }catch{}
      try{
        EnsureTls();
        HttpWebRequest req=(HttpWebRequest)WebRequest.Create(uri);
        bool accountRead=method=="GET"&&S(m,"redirect")=="error";
        req.Method=method;req.Timeout=timeout;req.ReadWriteTimeout=timeout;req.AllowAutoRedirect=!accountRead;req.KeepAlive=false;
        req.UserAgent="PAXALLAX3.2-AI/3.2";
        try{req.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;}catch{}
        bool hasContentType=false;
        if(m.ContainsKey("headers")&&m["headers"]!=null){
          var headers=m["headers"] as Obj;
          if(headers!=null){
            foreach(var pair in headers){
              string name=pair.Key??"";
              string value=Convert.ToString(pair.Value,CultureInfo.InvariantCulture)??"";
              if(name.Length==0)continue;
              string lower=name.ToLowerInvariant();
              if(lower=="content-type"){req.ContentType=value;hasContentType=true;}
              else if(lower=="accept"){req.Accept=value;}
              else if(lower=="user-agent"){req.UserAgent=value;}
              else if(lower=="connection"||lower=="content-length"||lower=="host"||lower=="expect"||lower=="date"||lower=="range"||lower=="referer"||lower=="proxy-connection"||lower=="transfer-encoding")continue;
              else {try{req.Headers[name]=value;}catch{}}
            }
          }
        }
        if(method=="POST"){
          byte[] payload=Encoding.UTF8.GetBytes(body??"");
          if(!hasContentType)req.ContentType="application/json";
          req.ContentLength=payload.Length;
          using(Stream requestStream=req.GetRequestStream())requestStream.Write(payload,0,payload.Length);
        }
        HttpWebResponse resp=null;
        int status=200;
        string text="";
        try{
          resp=(HttpWebResponse)req.GetResponse();
          status=(int)resp.StatusCode;
          text=ReadResponseText(resp,accountRead);
        }catch(WebException we){
          HttpWebResponse errorResp=we.Response as HttpWebResponse;
          if(errorResp==null)throw new Exception("网络请求失败："+we.Message);
          resp=errorResp;status=(int)errorResp.StatusCode;text=ReadResponseText(errorResp,accountRead);
        }finally{
          if(resp!=null){try{resp.Close();}catch{}}
        }
        if(text.Length>8000000)text=text.Substring(0,8000000);
        return new Obj{{"status",status},{"body",text}};
      }catch(Exception ex){
        string msg=ex.Message??"";
        if(msg.StartsWith("网络请求失败：")||msg.StartsWith("AI 接口地址"))throw;
        throw new Exception("网络请求失败："+msg);
      }
    }
    static string ReadResponseText(HttpWebResponse resp,bool accountRead){
      if(resp==null)return "";
      using(Stream stream=resp.GetResponseStream()){
        if(stream==null)return "";
        using(var reader=new StreamReader(stream,Encoding.UTF8,true)){
          if(!accountRead)return reader.ReadToEnd();
          if((int)resp.StatusCode!=200)return "";
          char[] buffer=new char[32769];
          int size=reader.ReadBlock(buffer,0,buffer.Length);
          return size>=buffer.Length?"":new string(buffer,0,size);
        }
      }
    }
    string mcpTokenPath{get{return Path.Combine(data,"mcp-token.txt");}}
    string LoadMcpToken(){
      try{
        if(File.Exists(mcpTokenPath)){
          string existing=File.ReadAllText(mcpTokenPath,Encoding.UTF8).Trim();
          if(existing.Length>=16)return existing;
        }
      }catch{}
      string token=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
      try{Directory.CreateDirectory(data);File.WriteAllText(mcpTokenPath,token,new UTF8Encoding(false));}catch{}
      return token;
    }
    bool McpAuthorized(string auth,string query){
      string expected=mcpToken;
      if(String.IsNullOrEmpty(expected))return false;
      string token=null;
      if(!String.IsNullOrEmpty(auth)){
        string a=auth.Trim();
        if(a.StartsWith("Bearer ",StringComparison.OrdinalIgnoreCase))token=a.Substring(7).Trim();
      }
      if(String.IsNullOrEmpty(token)&&!String.IsNullOrEmpty(query)){
        foreach(string part in query.Split('&')){
          int eq=part.IndexOf('=');
          if(eq<=0)continue;
          string key=part.Substring(0,eq),value=part.Substring(eq+1);
          if(key=="token"){try{token=Uri.UnescapeDataString(value);}catch{token=value;}break;}
        }
      }
      if(String.IsNullOrEmpty(token))return false;
      if(token.Length!=expected.Length)return false;
      int diff=0;
      for(int i=0;i<token.Length;i++)diff|=(token[i]^expected[i]);
      return diff==0;
    }
    object McpStatus(){
      bool running=mcpListener!=null;
      return new Obj{{"running",running},{"port",mcpPort},{"url",running?"http://127.0.0.1:"+mcpPort+"/mcp":""},{"token",mcpToken??""}};
    }
    object StartMcp(Obj m){
      int requested=17321;
      try{
        if(m.ContainsKey("port")&&m["port"]!=null){
          int parsed=int.Parse(S(m,"port","17321"),CultureInfo.InvariantCulture);
          if(parsed>=0&&parsed<=65535)requested=parsed;
        }
      }catch{}
      bool restart=false;
      try{if(m.ContainsKey("restart")&&m["restart"]!=null)restart=(bool)m["restart"];}catch{}
      if(mcpListener!=null&&!restart)return McpStatus();
      StopMcp();
      mcpToken=LoadMcpToken();
      TcpListener listener=null;int bound=0;
      if(requested>0){
        for(int i=0;i<20;i++){
          int candidate=requested+i;
          if(candidate>65535)break;
          try{
            var test=new TcpListener(IPAddress.Loopback,candidate);
            test.Start();listener=test;bound=candidate;break;
          }catch(SocketException){}
          catch(Exception){}
        }
      }
      if(listener==null){
        try{
          var fallback=new TcpListener(IPAddress.Loopback,0);
          fallback.Start();listener=fallback;bound=((IPEndPoint)fallback.LocalEndpoint).Port;
        }catch(Exception ex){throw new Exception("无法启动 MCP 服务："+ex.Message);}
      }
      mcpListener=listener;mcpPort=bound;mcpStopping=false;
      mcpThread=new Thread(McpLoop){IsBackground=true};
      mcpThread.Start();
      return McpStatus();
    }
    void StopMcp(){
      mcpStopping=true;
      TcpListener listener=mcpListener;
      mcpListener=null;
      if(listener!=null){try{listener.Stop();}catch{}}
      List<McpPending> pendingList=null;
      lock(mcpGate){
        pendingList=new List<McpPending>(mcpPending.Values);
        mcpPending.Clear();
      }
      if(pendingList!=null){
        foreach(McpPending p in pendingList){
          try{p.Json="";p.Done.Set();}catch{}
        }
      }
      Thread thread=mcpThread;mcpThread=null;
      if(thread!=null&&thread.IsAlive){try{thread.Join(600);}catch{}}
      mcpPort=0;
    }
    void McpLoop(){
      while(!mcpStopping){
        TcpListener listener=mcpListener;
        if(listener==null)break;
        TcpClient client=null;
        try{client=listener.AcceptTcpClient();}
        catch{break;}
        if(client==null)continue;
        try{ThreadPool.QueueUserWorkItem(new WaitCallback(McpClientWorker),client);}
        catch{try{client.Close();}catch{}}
      }
    }
    void McpClientWorker(object state){
      TcpClient client=(TcpClient)state;
      try{
        client.ReceiveTimeout=15000;client.SendTimeout=15000;
        using(client)
        using(NetworkStream stream=client.GetStream()){
          MemoryStream headBuffer=new MemoryStream();
          int match=0;
          while(headBuffer.Length<65536){
            int b=stream.ReadByte();
            if(b<0)break;
            headBuffer.WriteByte((byte)b);
            if((match==0||match==2)&&b=='\r')match++;
            else if((match==1||match==3)&&b=='\n'){match++;if(match==4)break;}
            else match=(b=='\r')?1:0;
          }
          if(match!=4)return;
          string head=Encoding.ASCII.GetString(headBuffer.ToArray());
          string[] lines=head.Split(new string[]{"\r\n"},StringSplitOptions.None);
          if(lines.Length==0)return;
          string[] requestLine=lines[0].Split(' ');
          if(requestLine.Length<2)return;
          string method=requestLine[0].ToUpperInvariant();
          string target=requestLine[1];
          int contentLength=0;string auth="";bool chunked=false;
          for(int i=1;i<lines.Length;i++){
            int colon=lines[i].IndexOf(':');
            if(colon<=0)continue;
            string name=lines[i].Substring(0,colon).Trim();
            string value=lines[i].Substring(colon+1).Trim();
            if(name.Equals("Content-Length",StringComparison.OrdinalIgnoreCase)){int.TryParse(value,out contentLength);}
            else if(name.Equals("Transfer-Encoding",StringComparison.OrdinalIgnoreCase)){if(value.IndexOf("chunked",StringComparison.OrdinalIgnoreCase)>=0)chunked=true;}
            else if(name.Equals("Authorization",StringComparison.OrdinalIgnoreCase))auth=value;
          }
          if(!chunked&&(contentLength<0||contentLength>4*1024*1024)){
            WriteMcpHttp(stream,413,"Payload Too Large","application/json; charset=utf-8","{\"error\":\"request too large\"}");
            return;
          }
          byte[] bodyBytes=null;
          int read=0;
          if(chunked){
            bool tooLarge=false;
            bodyBytes=ReadMcpChunked(stream,out tooLarge);
            if(bodyBytes==null){
              if(tooLarge)WriteMcpHttp(stream,413,"Payload Too Large","application/json; charset=utf-8","{\"error\":\"request too large\"}");
              else WriteMcpHttp(stream,400,"Bad Request","application/json; charset=utf-8","{\"error\":\"invalid chunked body\"}");
              return;
            }
            read=bodyBytes.Length;
          }else{
            bodyBytes=new byte[contentLength];
            while(read<contentLength){
              int n=stream.Read(bodyBytes,read,contentLength-read);
              if(n<=0)break;
              read+=n;
            }
          }
          string path=target,query="";
          int qi=target.IndexOf('?');
          if(qi>=0){path=target.Substring(0,qi);query=target.Substring(qi+1);}
          if(method=="OPTIONS"){
            WriteMcpHttp(stream,204,"No Content","text/plain; charset=utf-8","");
            return;
          }
          if(!McpAuthorized(auth,query)){
            WriteMcpHttp(stream,401,"Unauthorized","application/json; charset=utf-8","{\"error\":\"MCP token required\"}");
            return;
          }
          if(path!="/mcp"){
            WriteMcpHttp(stream,404,"Not Found","application/json; charset=utf-8","{\"error\":\"not found\"}");
            return;
          }
          if(method!="POST"){
            WriteMcpHttp(stream,405,"Method Not Allowed","application/json; charset=utf-8","{\"error\":\"use POST /mcp\"}");
            return;
          }
          if(mcpListener==null){
            WriteMcpHttp(stream,503,"Service Unavailable","application/json; charset=utf-8","{\"error\":\"MCP server stopped\"}");
            return;
          }
          string body=Encoding.UTF8.GetString(bodyBytes,0,read);
          string reply=ForwardMcp(body);
          if(reply==null||reply.Length==0){
            WriteMcpHttp(stream,202,"Accepted","application/json; charset=utf-8","");
            return;
          }
          WriteMcpHttp(stream,200,"OK","application/json; charset=utf-8",reply);
        }
      }catch{}
      finally{try{client.Close();}catch{}}
    }
    static string ReadMcpLine(NetworkStream stream){
      MemoryStream line=new MemoryStream();
      while(line.Length<1024){
        int b=stream.ReadByte();
        if(b<0)return null;
        if(b=='\n'){
          byte[] arr=line.ToArray();
          int len=arr.Length;
          if(len>0&&arr[len-1]=='\r')len--;
          return Encoding.ASCII.GetString(arr,0,len);
        }
        line.WriteByte((byte)b);
      }
      return null;
    }
    static byte[] ReadMcpChunked(NetworkStream stream,out bool tooLarge){
      tooLarge=false;
      MemoryStream body=new MemoryStream();
      while(true){
        string sizeLine=ReadMcpLine(stream);
        if(sizeLine==null)return null;
        int semi=sizeLine.IndexOf(';');
        if(semi>=0)sizeLine=sizeLine.Substring(0,semi);
        sizeLine=sizeLine.Trim();
        if(sizeLine.Length==0)return null;
        int size=0;
        if(!Int32.TryParse(sizeLine,NumberStyles.HexNumber,CultureInfo.InvariantCulture,out size)||size<0)return null;
        if(size==0){
          while(true){
            string trailer=ReadMcpLine(stream);
            if(trailer==null||trailer.Length==0)break;
          }
          return body.ToArray();
        }
        if((long)body.Length+size>4*1024*1024){tooLarge=true;return null;}
        byte[] chunk=new byte[size];
        int got=0;
        while(got<size){
          int n=stream.Read(chunk,got,size-got);
          if(n<=0)return null;
          got+=n;
        }
        body.Write(chunk,0,size);
        string end=ReadMcpLine(stream);
        if(end==null||end.Length!=0)return null;
      }
    }
    string ForwardMcp(string body){
      string rid=Interlocked.Increment(ref mcpCounter).ToString(CultureInfo.InvariantCulture);
      McpPending pending=new McpPending();
      lock(mcpGate){mcpPending[rid]=pending;}
      try{
        Send(new { @event="mcpRequest", data=new Obj{{"rid",rid},{"body",body}} });
        if(!pending.Done.Wait(60000)){
          return "{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32000,\"message\":\"PAXALLAX3.2 界面未及时响应，请确认应用窗口处于编辑状态\"}}";
        }
        return pending.Json??"";
      }finally{
        lock(mcpGate){mcpPending.Remove(rid);}
      }
    }
    static void WriteMcpHttp(NetworkStream stream,int status,string statusText,string contentType,string body){
      byte[] payload=Encoding.UTF8.GetBytes(body??"");
      StringBuilder sb=new StringBuilder();
      sb.Append("HTTP/1.1 ").Append(status).Append(" ").Append(statusText).Append("\r\n");
      sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
      sb.Append("Content-Length: ").Append(payload.Length).Append("\r\n");
      sb.Append("Cache-Control: no-store\r\n");
      if(status==401)sb.Append("WWW-Authenticate: Bearer\r\n");
      if(status==405)sb.Append("Allow: POST\r\n");
      sb.Append("Connection: close\r\n\r\n");
      byte[] head=Encoding.ASCII.GetBytes(sb.ToString());
      stream.Write(head,0,head.Length);
      if(payload.Length>0&&status!=204)stream.Write(payload,0,payload.Length);
      stream.Flush();
    }
    async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e){
      string id="";
      try{
        string source=null;
        try{source=e.Source;}catch{}
        if(String.IsNullOrEmpty(source)||!source.StartsWith(host,StringComparison.Ordinal))return;
        var m=json.Deserialize<Obj>(e.WebMessageAsJson);
        if(m==null)return;
        id=S(m,"id");string cmd=S(m,"cmd");
        if(cmd=="firstPaint"){ShowEditor();return;}
        if(cmd=="pvxReady"){ConfirmProject(m);return;}
        if(cmd=="previewAck"){PreviewAck(m);return;}
        if(cmd.StartsWith("preview",StringComparison.Ordinal)&&cmd!="previewRange"){
          var result=await HandlePreviewCache(cmd,id,m);
          if(cmd!="previewRestore")Send(new {id=id,data=result});
          return;
        }
        if((cmd=="save"||cmd=="backup"||cmd=="rescueWrite"||cmd=="shotSave"||cmd=="queueAdd")&&m.ContainsKey("projectBytes")){
          m["json"]=await ReceiveUpload(id,N(m,"projectBytes",1,MaxProjectBytes),false);
        }
        object answer=null;
        switch(cmd){
          case "language":
            var code=S(m,"language");
            if(code!="en"&&code!="zh-CN")throw new ArgumentException("Unsupported interface language");
            UiLanguage.Code=code;
            Write(Path.Combine(data,"language.txt"),code);
            answer=code;break;
          case "init":
            var catalog=firstCatalog;
            firstCatalog=null;
            var info=await (catalog??Task.Run(()=>HomeCatalog()));
            info["uiLanguage"]=UiLanguage.Code;
            if(installedFonts.Status==TaskStatus.RanToCompletion)info["fonts"]=installedFonts.Result;
            viewDead=false;
            if(!reloaded&&!m.ContainsKey("skipInitial")&&!String.IsNullOrEmpty(initial)&&File.Exists(initial)&&Has(initial,"*.pvx")){
              info["path"]=Local(initial);documents.Add(Local(initial));info["project"]=await ReadProjectData(initial);
            }
            answer=info;break;
          case "fonts":answer=await installedFonts;break;
          case "dirty":dirty=(bool)m["dirty"];break;
          case "backup":
            var draftText=S(m,"json");
            bool receipt=m.ContainsKey("receipt")&&true.Equals(m["receipt"]);
            answer=await Task.Run(()=>{lock(draftGate){return Write(recovery,draftText,false,null,receipt);}});break;
          case "rescueList":answer=await Task.Run(()=>RescueList());break;
          case "rescueWrite":
            var emergency=S(m,"json");var draftTitle=S(m,"title");
            answer=await Task.Run(()=>SaveRescue(emergency,draftTitle));break;
          case "rescueRead":
            var fileKey=S(m,"key");
            var rescuePath=RescueFiles().FirstOrDefault(f=>Path.GetFileNameWithoutExtension(f)==fileKey);
            if(rescuePath==null)throw new Exception("这份恢复副本已经过期，请选择其他版本");
            answer=await ReadProjectData(rescuePath);break;
          case "hasDraft":answer=File.Exists(recovery);break;
          case "recover":answer=File.Exists(recovery)?await ReadProjectData(recovery):null;break;
          case "close":allowClose=true;Close();return;
          case "drop":
            var paths=new List<string>();
            System.Collections.IEnumerable extra=null;
            try{extra=e.AdditionalObjects;}catch(Exception dropErr){Program.LogCrash("Drop "+dropErr);}
            if(extra!=null){
              foreach(var obj in extra){
                var fileObj=obj as CoreWebView2File;
                if(fileObj==null)continue;
                string filePath=null;
                try{filePath=fileObj.Path;}catch{}
                if(!String.IsNullOrEmpty(filePath))paths.Add(filePath);
              }
            }
            answer=await Media(paths.ToArray());break;
          case "import":
            await Task.Yield();
            using(var dialog=new OpenFileDialog{Multiselect=!(bool)m["single"],RestoreDirectory=true,Filter=S(m,"filter")=="psd"?"PSD|*.psd":S(m,"filter")=="shelf"?UiLanguage.Pick("图片、视频或独立 GLB|","Images, videos or standalone GLB|")+shelfTypes:S(m,"filter")=="sound"?UiLanguage.Pick("音效|","Sound effects|")+soundTypes:S(m,"filter")=="speech"?UiLanguage.Pick("音视频|*.mp3;*.wav;*.ogg;*.m4a;*.aac;*.opus;*.flac;*.wma;*.mp4;*.mov;*.mkv;*.avi;*.webm;*.wmv;*.m4v","Audio and video|*.mp3;*.wav;*.ogg;*.m4a;*.aac;*.opus;*.flac;*.wma;*.mp4;*.mov;*.mkv;*.avi;*.webm;*.wmv;*.m4v"):S(m,"filter")=="model"?UiLanguage.Pick("三维模型|*.glb;*.gltf;*.obj;*.fbx","3D models|*.glb;*.gltf;*.obj;*.fbx"):S(m,"filter")=="image"?UiLanguage.Pick("贴图|*.jpg;*.jpeg;*.png;*.bmp;*.webp;*.avif","Textures|*.jpg;*.jpeg;*.png;*.bmp;*.webp;*.avif"):UiLanguage.Pick("视频、图片、音频、模型及歌词|","Video, images, audio, models and lyrics|")+supported+UiLanguage.Pick(";*.lrc;*.srt;*.txt|所有文件|*.*",";*.lrc;*.srt;*.txt|All files|*.*")}){
              if(dialog.ShowDialog(this)==DialogResult.OK)answer=await Media(dialog.FileNames);
            }
            break;
          case "legacySource":
            var legacy=S(m,"name");
            if(legacy!="skyline.png"&&legacy!="skyline.wav")throw new Exception("请重新链接旧版素材");
            answer=await ReadOne(Path.GetFullPath(Path.Combine(root,"..","Tideframe","ui","assets",legacy)));break;
          case "shelfList":answer=await Task.Run(()=>ShelfList(m));break;
          case "shelfSave":
            var shelfSource=MediaPath(m);
            answer=await Task.Run(()=>ShelfSave(m,shelfSource));break;
          case "shelfUpdate":answer=await Task.Run(()=>ShelfUpdate(m));break;
          case "shelfRead":answer=await ReadOne(ShelfFile(m));break;
          case "modelCompanion":answer=ModelCompanion(m);break;
          case "shotSave":answer=await StoreShot(m);break;
          case "shotList":answer=await Task.Run(()=>ShotCatalog());break;
          case "shotArchive":ArchiveShot(m);break;
          case "queueList":OwnQueue();answer=JobList();break;
          case "queueAdd":await Task.Yield();answer=await QueueAdd(m);break;
          case "queueAction":await Task.Yield();answer=QueueAction(m);break;
          case "queueRead":
            if(job==null||workerReady)throw new InvalidOperationException();
            workerReady=true;
            answer=new {project=await ReadProjectData(job.path),settings=json.Deserialize<Obj>(job.settings),language=UiLanguage.Code};
            break;
          case "queueFinish":
            if(job==null)throw new InvalidOperationException();
            job.failure=S(m,"error");job.actualEncoder=S(m,"encoder");
            BeginInvoke((Action)Close);return;
          case "shotRead":answer=await ReadShot(m);break;
          case "packProject":answer=await CollectProject(m,id);break;
          case "packCancel":if(collecting!=null&&packageTicket==S(m,"ticket"))collecting.Cancel();break;
          case "packResolve":answer=await ReadOne(ResolvePackage(m));break;
          case "packShow":
            if(latestCollection!=null&&File.Exists(latestCollection))Process.Start("explorer.exe","/select,\""+latestCollection+"\"");
            break;
          case "previewRange":await PreviewRange(id,m);return;
          case "resolve":answer=await ReadOne(S(m,"path"));break;
          case "dxOpen":await OpenMonitor(id);return;
          case "dxVideo":answer=await DirectVideo(m);break;
          case "dxFrame":answer=await DirectFrame(m);break;
          case "dxHide":if(directDevice!=null&&S(m,"ticket")==directDevice.ticket)HideMonitor();break;
          case "dxClose":if(directDevice!=null&&S(m,"ticket")==directDevice.ticket)CloseMonitor();break;
          case "depthOpen":OpenDepth(id,S(m,"device")=="cpu");return;
          case "depthRun":answer=await RunDepth(m);break;
          case "depthClose":if(S(m,"ticket")==depthTicket)StopDepth();answer=true;break;
          case "motionOpen":answer=OpenMotion(S(m,"protocol")=="split");break;
          case "motionRun":answer=await RunMotion(m);break;
          case "motionCancel":answer=CancelPreviewMotion(m);break;
          case "motionClose":if(!motionBusy&&S(m,"ticket")==motionToken)StopMotion();answer=true;break;
          case "segment":answer=await Segment(m);break;
          case "segmentStop":StopMatte();answer=true;break;
          case "speech":{
            var sourcePath=MediaPath(m);
            answer=await Listen(m,sourcePath);break;
          }
          case "speechCancel":StopSpeech();answer=true;break;
          case "voiceArm":microphoneTicket=DateTime.UtcNow.AddSeconds(8);voiceSession=true;answer=true;break;
          case "voiceDisarm":microphoneTicket=DateTime.MinValue;answer=true;break;
          case "voiceEnd":microphoneTicket=DateTime.MinValue;voiceSession=false;answer=true;break;
          case "voiceSave":{
            if(!voiceSession)throw new Exception("请先录制配音。");
            var length=N(m,"sampleCount",4800,48000*60*30);
            var recording=await ReceiveUpload(id,length*2,true);
            answer=await ReadOne(recording);
            break;
          }
          case "saveGradeCube":{
            string text=S(m,"text");
            if(text.Length>4194304||!text.StartsWith("TITLE ",StringComparison.Ordinal)||!text.Contains("LUT_3D_SIZE 33"))throw new Exception("LUT 文件内容有误");
            string dest=SavePath(S(m,"name"),"cube",UiLanguage.Pick("3D 调色查找表","3D color lookup table"));
            if(!String.IsNullOrEmpty(dest)){Write(dest,text,true);answer=dest;}
            break;
          }
          case "saveCaptions":{
            string ext=S(m,"format")=="lrc"?"lrc":"srt",text=S(m,"text");
            if(text.Length>16777216||text.Length==0)throw new Exception("请先生成字幕");
            string dest=SavePath(S(m,"name"),ext,UiLanguage.Pick("字幕文件","Caption file"));
            if(!String.IsNullOrEmpty(dest)){Write(dest,text,true);answer=dest;}
            break;
          }
          case "renderMappedAudio":answer=await MappedAudio(m);break;
          case "beatSamples":answer=await BeatSamples(m);break;
          case "beatCancel":EndBeatRead(S(m,"ticket"));answer=true;break;
          case "peaks":var audioPath=MediaPath(m);answer=await Task.Run(()=>Peaks(audioPath));break;
          case "proxy":var b=MediaPath(m);var proxy=await Task.Run(()=>Transcode(b));answer=Url(proxy);break;
          case "recent":
            var item=S(m,"path");
            if(!Recent().Contains(item,StringComparer.OrdinalIgnoreCase))throw new Exception("此工程已从最近记录移除");
            if(!File.Exists(item))throw new Exception("找不到文件，请重新打开或移除此记录");
            answer=await Document(item);break;
          case "remember":answer=await Remember(S(m,"path"),false);break;
          case "forget":answer=await Remember(S(m,"path"),true);break;
          case "open":
            await Task.Yield();
            using(var dialog=new OpenFileDialog{RestoreDirectory=true,Filter=UiLanguage.Pick("PAXALLAX3.2 工程|*.pvx","PAXALLAX3.2 project|*.pvx")}){
              if(dialog.ShowDialog(this)==DialogResult.OK)answer=await Document(dialog.FileName);
            }
            break;
          case "depthSave":
          case "boardSave":{
            await Task.Yield();
            string outName=SavePath(S(m,"name"),"png",cmd=="depthSave"?UiLanguage.Pick("深度图 PNG","Depth map PNG"):UiLanguage.Pick("画板 PNG","Canvas PNG"));
            if(outName==null)break;
            byte[] png=Convert.FromBase64String(S(m,"base64"));
            if(png.Length<32||png.Length>44*1024*1024||BitConverter.ToUInt64(png,0)!=0x0A1A0A0D474E5089UL)throw new Exception("PNG 数据不完整，请缩小图片重试。");
            string partialFile=outName+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{await Task.Run(()=>{File.WriteAllBytes(partialFile,png);Replace(partialFile,outName);});}
            finally{if(File.Exists(partialFile))File.Delete(partialFile);}
            answer=outName;break;
          }
          case "meshSave":{
            await Task.Yield();
            var targetPath=SavePath(S(m,"name"),"glb",UiLanguage.Pick("GLB 三维模型","GLB 3D model"));
            if(targetPath==null)break;
            var fileData=Convert.FromBase64String(S(m,"base64"));
            if(fileData.Length<20||fileData.Length>44*1024*1024||BitConverter.ToUInt32(fileData,0)!=0x46546c67||BitConverter.ToUInt32(fileData,4)!=2||BitConverter.ToUInt32(fileData,8)!=fileData.Length)throw new Exception("无法写入，GLB 模型数据不完整");
            string staging=targetPath+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{await Task.Run(()=>{File.WriteAllBytes(staging,fileData);Replace(staging,targetPath);});}
            finally{if(File.Exists(staging))File.Delete(staging);}
            answer=targetPath;break;
          }
          case "save":
            await Task.Yield();
            var path=S(m,"path");
            string expected=null;
            if(m.ContainsKey("automatic")&&true.Equals(m["automatic"])){
              if(!documents.Contains(path)||!revisions.TryGetValue(path,out expected)||expected==null)
                throw new IOException(UiLanguage.Pick("请先手动保存当前工程。","Save this project manually first."));
              if(m.ContainsKey("fromDraft")){
                string digest=S(m,"fromDraft");
                string next=await Task.Run(()=>SaveCurrentDraft(path,expected,digest));
                if(next==null){answer=false;break;}
                revisions[path]=next;answer=path;break;
              }
            }else if(!documents.Contains(path))path=SavePath(S(m,"name"),"pvx",UiLanguage.Pick("PAXALLAX3.2 工程","PAXALLAX3.2 project"));
            if(path!=null){
              var projectText=S(m,"json");
              bool purgeDraft=!m.ContainsKey("preserve");
              string draftDigest=m.ContainsKey("clearDraft")?S(m,"clearDraft"):null;
              revisions[path]=await Task.Run(()=>{
                Write(path,projectText,true,expected);
                var revision=Revision(path);
                if(purgeDraft){
                  try{RetireDraft(projectText,draftDigest);}catch{}
                }
                return revision;
              });
              documents.Add(path);answer=path;
            }
            break;
          case "probeNvenc":answer=await ProbeNvenc(m);break;
          case "begin":await Task.Yield();await WaitForRun();answer=BeginRender(m);ReportFrame();break;
          case "frame":await WaitForRun();await AcceptFrame(m.ContainsKey("repeat")&&true.Equals(m["repeat"]));ReportFrame();break;
          case "end":
            await WaitForRun();
            if(job!=null){job.finalizing=true;job.changed();}
            answer=await FinishRender();break;
          case "abort":AbortRender();break;
          case "reveal":
            if(exported!=null&&(File.Exists(exported)||Directory.Exists(exported)))Process.Start("explorer.exe","/select,\""+exported+"\"");
            break;
          case "crash":{
            var crashKind=S(m,"kind");var crashCause=S(m,"cause");var crashReason=S(m,"reason");
            var crashAdvice=S(m,"advice");var crashDetail=S(m,"detail");
            bool crashPopup=true;
            try{if(m.ContainsKey("popup")&&m["popup"]!=null)crashPopup=(bool)m["popup"];}catch{}
            if(job!=null)crashPopup=false;
            if(crashPopup)ReportCrashLater(crashKind,crashCause,crashReason,crashAdvice,crashDetail);
            else if(!ReportCrash(crashKind,crashCause,crashReason,crashAdvice,crashDetail,false))throw new Exception("写入诊断日志失败");
            answer=m.ContainsKey("withPath")?(object)Program.CrashLogFile:true;break;
          }
          case "tripo":answer=await Tripo(m);break;
          case "aiHttp":answer=await Task.Run(()=>AiHttp(m));break;
          case "mcpStart":answer=StartMcp(m);break;
          case "mcpStop":StopMcp();answer=McpStatus();break;
          case "mcpStatus":answer=McpStatus();break;
          case "mcpReply":{
            var mcpRid=S(m,"rid");var mcpJson=S(m,"json");
            McpPending mcpWait=null;
            lock(mcpGate){if(mcpRid.Length>0)mcpPending.TryGetValue(mcpRid,out mcpWait);}
            if(mcpWait!=null){mcpWait.Json=mcpJson;try{mcpWait.Done.Set();}catch{}}
            answer=true;break;
          }
          default:throw new Exception("未知操作");
        }
        Send(new {id=id,data=answer});
      }catch(Exception err){try{Send(new {id=id,error=String.IsNullOrEmpty(err.Message)?"操作失败":err.Message});}catch{}}
    }
  }
  sealed class CrashDialog:Form {
    static Color Bg=Color.FromArgb(12,12,13);
    static Color PanelBg=Color.FromArgb(21,21,22);
    static Color TextCol=Color.FromArgb(239,239,239);
    static Color SubCol=Color.FromArgb(174,174,174);
    static Color Danger=Color.FromArgb(255,141,116);
    static Label FieldName(string text){
      return new Label{Text=text,AutoSize=true,ForeColor=SubCol,Font=new Font("Microsoft YaHei UI",9F),Margin=new Padding(0,7,8,5)};
    }
    static Label FieldValue(string text,Color color,bool bold){
      var label=new Label{
        Text=text,AutoSize=true,Dock=DockStyle.Fill,ForeColor=color,UseMnemonic=false,
        Font=new Font("Microsoft YaHei UI",bold?10F:9.2F,bold?FontStyle.Bold:FontStyle.Regular),
        Margin=new Padding(0,4,0,6)
      };
      return label;
    }
    public bool RequestRestart{get;private set;}
    public CrashDialog(string kind,string cause,string reason,string advice,string detail,bool canRestart=false,bool hang=false,string draftTime="",Func<IWin32Window,Task<bool>> saveDraft=null){
      HandleCreated+=(s,e)=>Program.MatchTitleBar(Handle);
      bool hasDraft=draftTime.Length>0&&saveDraft!=null;
      Text="PAXALLAX3.2 · "+kind;
      StartPosition=FormStartPosition.CenterParent;
      FormBorderStyle=FormBorderStyle.Sizable;
      MaximizeBox=false;MinimizeBox=false;ShowInTaskbar=false;
      AutoScaleMode=AutoScaleMode.None;
      BackColor=Bg;ForeColor=TextCol;
      Font=new Font("Microsoft YaHei UI",9F);
      ShowIcon=false;
      float dpi;
      using(var graphics=CreateGraphics()){dpi=Math.Max(1,graphics.DpiX/96f);}
      Func<int,int> px=v=>(int)Math.Round(v*dpi);
      var space=Screen.FromControl(this).WorkingArea;
      int width=Math.Min(px(624),space.Width-40),height=Math.Min(px(hasDraft?435:388),space.Height-90);
      ClientSize=new Size(width,height);
      MinimumSize=new Size(Math.Min(px(524),width),Math.Min(px(385),height));
      int left=px(UiLanguage.Code=="en"?116:86);
      var root=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=2,BackColor=Bg,Margin=Padding.Empty};
      root.RowStyles.Add(new RowStyle(SizeType.Absolute,px(54)));
      root.RowStyles.Add(new RowStyle(SizeType.Percent,100));

      var head=new Panel{Dock=DockStyle.Fill,BackColor=PanelBg,Padding=new Padding(0,0,px(12),0),Margin=Padding.Empty};
      var accent=new Panel{Dock=DockStyle.Left,Width=px(3),BackColor=Danger};
      var title=new Label{Text=hang?UiLanguage.Pick("编辑器暂时没有响应","The editor is temporarily unresponsive"):UiLanguage.Pick("程序遇到问题","Something went wrong"),ForeColor=Color.White,Font=new Font("Microsoft YaHei UI",12F,FontStyle.Bold),Padding=new Padding(px(16),0,0,0),Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,BackColor=PanelBg,AutoEllipsis=true};
      head.Controls.Add(title);head.Controls.Add(accent);

      var body=new TableLayoutPanel{AutoScroll=true,Dock=DockStyle.Fill,ColumnCount=2,RowCount=8,Padding=new Padding(px(18),px(12),px(18),px(12)),BackColor=Bg};
      body.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,left));
      body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      for(int i=0;i<6;i++)body.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      body.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      body.RowStyles.Add(new RowStyle(SizeType.AutoSize));

      body.Controls.Add(FieldName(hang?UiLanguage.Pick("程序状态","Application status"):UiLanguage.Pick("错误类型","Error type")),0,0);
      body.Controls.Add(FieldValue(kind,Danger,true),1,0);
      body.Controls.Add(FieldName(UiLanguage.Pick("原因分类","Category")),0,1);
      body.Controls.Add(FieldValue(cause,TextCol,true),1,1);
      body.Controls.Add(FieldName(UiLanguage.Pick("出错原因","Cause")),0,2);
      body.Controls.Add(FieldValue(Truncate(reason,420),TextCol,false),1,2);
      body.Controls.Add(FieldName(UiLanguage.Pick("处理建议","Suggested fix")),0,3);
      body.Controls.Add(FieldValue(Truncate(advice,420),SubCol,false),1,3);
      body.Controls.Add(FieldName(UiLanguage.Pick("日志位置","Log location")),0,4);
      body.Controls.Add(FieldValue(Program.CrashLogFile,SubCol,false),1,4);
      Button backup=null;
      if(hasDraft){
        body.Controls.Add(FieldName(UiLanguage.Pick("本机草稿","Local draft")),0,5);
        var rescue=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,Margin=Padding.Empty,Padding=new Padding(0,0,0,px(6))};
        backup=new Button{Text=UiLanguage.Pick("另存最近草稿","Save draft as"),AutoSize=true,MinimumSize=new Size(px(94),px(28)),Padding=new Padding(px(5),0,px(5),0),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(50,50,50),ForeColor=TextCol,Cursor=Cursors.Hand,Margin=Padding.Empty};
        backup.FlatAppearance.BorderColor=Color.FromArgb(96,96,96);
        rescue.Controls.Add(backup);
        var date=FieldValue(UiLanguage.Pick("最后写入 ","Last saved ")+draftTime,SubCol,false);date.Margin=new Padding(px(9),px(5),0,0);
        rescue.Controls.Add(date);
        body.Controls.Add(rescue,1,5);
      }
      body.Controls.Add(FieldName(UiLanguage.Pick("详细错误","Error details")),0,6);
      var box=new TextBox{
        Text=String.IsNullOrEmpty(detail)?UiLanguage.Pick("（没有更多详情）","(no further details)"):detail,
        Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,WordWrap=true,Dock=DockStyle.Fill,
        BackColor=Color.FromArgb(10,10,10),ForeColor=Color.FromArgb(206,206,206),BorderStyle=BorderStyle.FixedSingle,
        Font=new Font("Consolas",8.8F),Margin=new Padding(0,4,0,8)
      };
      body.Controls.Add(box,1,6);
      box.MinimumSize=new Size(0,px(70));
      EventHandler fitFields=(s,e)=>{
        int available=Math.Max(120,body.ClientSize.Width-left-body.Padding.Horizontal-px(12));
        for(int i=0;i<5;i++){
          var ctl=body.GetControlFromPosition(1,i);
          if(ctl!=null&&ctl.MaximumSize.Width!=available)ctl.MaximumSize=new Size(available,0);
        }
      };
      body.SizeChanged+=fitFields;

      var actions=new FlowLayoutPanel{Dock=DockStyle.Fill,AutoSize=true,FlowDirection=FlowDirection.RightToLeft,WrapContents=true,BackColor=Bg,Margin=new Padding(0,4,0,0)};
      var close=new Button{Text=hang?UiLanguage.Pick("继续等待","Keep waiting"):canRestart?UiLanguage.Pick("关闭提示","Dismiss"):UiLanguage.Pick("关闭","Close"),AutoSize=true,MinimumSize=new Size(88,32),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(243,243,243),ForeColor=Color.FromArgb(10,10,10),Cursor=Cursors.Hand};
      close.FlatAppearance.BorderSize=0;
      close.Click+=(s,e)=>Close();
      var openLog=new Button{Text=UiLanguage.Pick("打开日志文件夹","Open log folder"),AutoSize=true,MinimumSize=new Size(110,32),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(32,32,32),ForeColor=TextCol,Cursor=Cursors.Hand};
      openLog.FlatAppearance.BorderColor=Color.FromArgb(63,63,63);
      openLog.Click+=(s,e)=>{
        try{
          if(File.Exists(Program.CrashLogFile))Process.Start("explorer.exe","/select,\""+Program.CrashLogFile+"\"");
          else Process.Start("explorer.exe","\""+Program.CrashDir+"\"");
        }catch{}
      };
      var copy=new Button{Text=UiLanguage.Pick("复制错误详情","Copy error details"),AutoSize=true,MinimumSize=new Size(118,32),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(32,32,32),ForeColor=TextCol,Cursor=Cursors.Hand};
      copy.FlatAppearance.BorderColor=Color.FromArgb(63,63,63);
      copy.Click+=(s,e)=>{
        try{
          string text=UiLanguage.Pick("崩溃类型：","Error type  ")+kind+UiLanguage.Pick("\r\n原因分类：","\r\nCategory  ")+cause+UiLanguage.Pick("\r\n出错原因：","\r\nCause  ")+reason+UiLanguage.Pick("\r\n处理建议：","\r\nSuggested fix  ")+advice+"\r\n\r\n"+detail;
          Clipboard.SetText(text);
          copy.Text=UiLanguage.Pick("已复制","Copied");
        }catch{copy.Text=UiLanguage.Pick("复制失败","Copy failed");}
      };
      actions.Controls.Add(close);
      if(canRestart){
        var restart=new Button{Text=UiLanguage.Pick("重启到主页","Restart to Home"),AutoSize=true,MinimumSize=new Size(100,32),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(32,32,32),ForeColor=TextCol,Cursor=Cursors.Hand};
        restart.FlatAppearance.BorderColor=Color.FromArgb(63,63,63);
        restart.Click+=(s,e)=>{
          if(restart.Tag==null){
            restart.Tag=true;restart.Text=UiLanguage.Pick("确认重启","Confirm restart");
            title.Text=UiLanguage.Pick("重启会中断导出，最近未写入草稿的修改可能丢失","Restarting interrupts the export. Changes since the last autosave may be lost.");
            title.Font=new Font("Microsoft YaHei UI",10F,FontStyle.Bold);title.ForeColor=Danger;return;
          }
          RequestRestart=true;Close();
        };
        actions.Controls.Add(restart);
      }
      actions.Controls.Add(openLog);actions.Controls.Add(copy);
      if(backup!=null){
        bool saving=false;
        FormClosing+=(s,e)=>{if(saving&&e.CloseReason==CloseReason.UserClosing)e.Cancel=true;};
        backup.Click+=async (s,e)=>{
          if(saving)return;
          bool success=false;
          try{
            saving=true;backup.Enabled=false;actions.Enabled=false;
            success=await saveDraft(this);
            if(success)backup.Text=UiLanguage.Pick("草稿已另存","Draft saved as a copy");
          }catch(Exception ex){
            title.Text=UiLanguage.Pick("另存草稿未完成，请查看详细信息","Could not save a copy of the draft. See details.");
            title.ForeColor=Danger;
            box.Text=Program.Redact(ex.Message)+"\r\n"+box.Text;
            box.SelectionStart=0;box.ScrollToCaret();
          }finally{
            saving=false;
            if(!IsDisposed){actions.Enabled=true;backup.Enabled=!success;close.Focus();}
          }
        };
      }
      body.Controls.Add(actions,0,7);
      body.SetColumnSpan(actions,2);

      foreach(Control b in actions.Controls){
        b.MinimumSize=new Size(Math.Max(b.MinimumSize.Width,px(68)),px(30));
        b.Padding=new Padding(px(6),0,px(6),0);
        b.Margin=new Padding(px(5),px(2),0,0);
      }
      root.Controls.Add(head,0,0);
      root.Controls.Add(body,0,1);
      Controls.Add(root);
      AcceptButton=close;CancelButton=close;
      Shown+=(s,e)=>{try{Activate();BringToFront();close.Focus();}catch{}};
    }
    static string Truncate(string text,int max){
      if(String.IsNullOrEmpty(text))return "";
      return text.Length<=max?text:text.Substring(0,max)+"…";
    }
  }
}

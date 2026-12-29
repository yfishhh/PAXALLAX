using System;
using System.Linq;
using System.IO;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Windows.Forms;
using System.Text;
using System.Web.Script.Serialization;
using Obj=System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // Only the owner STA mutates the catalog or opens file pickers. A render
    // runs on a second STA with its own WebView2 process group and encoder.
    // Progress and controls cross the boundary; the editor document never does.
    sealed class QueueRun {
      public string key,path,format,settings,destination;
      public volatile bool cancel,pause,completed,finalizing;
      public volatile int count,total;
      public volatile Studio worker;
      public string failure="",actualEncoder="";
      public Action changed;
    }
    QueueRun job,activeJob;
    readonly List<Obj> renderJobs=new List<Obj>();
    readonly HashSet<string> destinations=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    FileStream queueLease;
    bool queueExiting,queueStopped,adding,closingQueue,workerReady;
    async void WatchWorkerStartup(){
      await Task.Delay(45000);
      if(!IsDisposed&&!Disposing&&!workerReady){job.failure=UiLanguage.Pick("后台渲染器启动超时","Renderer startup timed out");Close();}
    }
    string RenderRoot {get{return Path.Combine(data,"RenderQueue32");}}
    string JobFile(string key){
      Guid g;
      if(!Guid.TryParseExact(key,"N",out g))throw new IOException("Invalid render id");
      return PackFile(RenderRoot,key+".pvx",false);
    }
    string RenderIndex {get{return PackFile(RenderRoot,"queue.json",false);}}
    bool InProgress(Obj row){return activeJob!=null&&S(row,"key")==activeJob.key;}
    void OwnQueue(){
      if(job!=null||queueExiting)throw new InvalidOperationException("Invalid render session");
      if(queueLease!=null)return;
      Directory.CreateDirectory(RenderRoot);
      if((File.GetAttributes(RenderRoot)&FileAttributes.ReparsePoint)!=0)throw new IOException("Invalid queue folder");
      try{queueLease=new FileStream(PackFile(RenderRoot,"session.lock",false),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
      catch(IOException){throw new IOException(UiLanguage.Pick("另一个窗口正在管理渲染队列。","Another window owns the render queue."));}
      try{
        if(!File.Exists(RenderIndex))return;
        if(new FileInfo(RenderIndex).Length>8*1024*1024)throw new IOException("Invalid queue size");
        var list=json.Deserialize<List<Obj>>(File.ReadAllText(RenderIndex));
        foreach(var row in list){
          string key=S(row,"key");
          JobFile(key);
          var settings=row["settings"] as Obj;
          if(settings==null||!ValidRenderFormat(S(settings,"format")))continue;
          // A reopened session never silently resumes writing to an old
          // destination. Ask for a fresh output name on explicit retry.
          if(S(row,"state")!="done"&&S(row,"state")!="failed"&&S(row,"state")!="cancelled"){
            row["state"]="interrupted";
            row["error"]=UiLanguage.Pick("上次关闭时未完成，请重新选择位置并重试。","Stopped at shutdown. Retry with a new destination.");
          }
          if(renderJobs.All(r=>S(r,"key")!=key))renderJobs.Add(row);
        }
      }catch{
        queueLease.Dispose();queueLease=null;renderJobs.Clear();
        throw new IOException(UiLanguage.Pick("无法读取渲染队列，原记录已保留。","Could not read the queue. Original records are unchanged."));
      }
    }
    void PersistJobs(){
      Write(RenderIndex,json.Serialize(renderJobs),true);
    }
    object JobList(){
      var rows=renderJobs.Select(row=>{
        var item=new Obj(row);
        if(InProgress(row)){
          var current=activeJob;
          item["done"]=current.count;item["total"]=current.total;
          if(current.finalizing)item["state"]="finishing";
        }
        return item;
      }).ToArray();
      return new {items=rows,stopped=queueStopped};
    }
    void Pulse(){if(!queueExiting)Send(new {@event="queueStatus",data=JobList()});}
    void ProgressDelta(QueueRun now){
      if(!queueExiting&&activeJob==now)Send(new {@event="queueProgress",data=new {key=now.key,done=now.count,total=now.total,finishing=now.finalizing}});
    }
    static bool ValidRenderFormat(string type){
      return type=="mp4"||type=="png"||type=="pngseq"||type=="mov"||type=="prores";
    }
    static string VideoExt(string type){return type=="prores"?"mov":type;}
    static string FormatLabel(string type){
      if(type=="mov")return "ProRes 4444";
      if(type=="prores")return "ProRes 422 HQ";
      if(type=="pngseq")return UiLanguage.Pick("PNG 序列","PNG sequence");
      return type=="png"?UiLanguage.Pick("PNG 图片","PNG image"):UiLanguage.Pick("H.264 视频","H.264 video");
    }
    bool OutputTaken(string path){
      return File.Exists(path)||Directory.Exists(path)||renderJobs.Any(x=>S(x,"output").Equals(path,StringComparison.OrdinalIgnoreCase)&&
        new[]{"queued","rendering","paused","cancelling","held"}.Contains(S(x,"state")));
    }
    string SequenceDestination(string name){
      string parent;
#if TEST
      parent=root;
#else
      using(var picker=new FolderBrowserDialog{Description=UiLanguage.Pick("选择父文件夹，自动新建独立的 PNG 序列文件夹。","Choose a parent directory for a new PNG sequence folder."),ShowNewFolderButton=true}){
        if(picker.ShowDialog(this)!=DialogResult.OK)return null;
        parent=picker.SelectedPath;
      }
#endif
      if(String.IsNullOrWhiteSpace(parent)||!Directory.Exists(parent)||parent.StartsWith(@"\\",StringComparison.Ordinal))throw new IOException("Choose a local folder");
      string leaf=safeName(name);
      if(leaf.Length>64)leaf=leaf.Substring(0,64);
      string stem=Path.Combine(parent,PackPart(leaf+"_PNG")),path=stem;
      for(int i=2;OutputTaken(path);i++)path=stem+" ("+i+")";
      return path;
    }
    string ChooseOutput(string title,string format){
      if(!ValidRenderFormat(format))throw new IOException("Unsupported render format");
      if(format=="pngseq")return SequenceDestination(title);
      string ext=VideoExt(format);
      var path=SavePath(title+"."+ext,ext,FormatLabel(format));
      if(path==null)return null;
      // Queued writes may run long after the picker closes. Use a unique
      // name and File.Move at publication, never replace another file.
      string stem=Path.Combine(Path.GetDirectoryName(path),Path.GetFileNameWithoutExtension(path));
      for(int i=2;OutputTaken(path);i++)path=stem+" ("+i+")."+ext;
      return path;
    }
    async Task<object> QueueAdd(Obj m){
      OwnQueue();
      if(adding)throw new IOException("Queue busy");
      if(renderJobs.Count>=128)throw new IOException(UiLanguage.Pick("队列最多保留 128 项，请先移除旧任务。","Remove old jobs before adding more than 128 entries."));
      adding=true;
      try{
        string key=Guid.NewGuid().ToString("N"),title=S(m,"title"),text=S(m,"json");
        Obj options=m["settings"] as Obj;
        if(options==null||text.Length<2||text[0]!='{'||text[text.Length-1]!='}'||json.Serialize(options).Length>8192)throw new IOException("Invalid render snapshot");
        if(title.Length>110)title=title.Substring(0,110);
        string output=ChooseOutput(title,S(options,"format"));
        if(output==null)return null;
        string path=JobFile(key);
        await Task.Run(()=>Write(path,text,true));
        if(queueExiting)return null;
        var row=new Obj{{"key",key},{"title",title},{"output",output},{"state","queued"},{"settings",options},{"done",0},{"total",0},{"error",""}};
        renderJobs.Add(row);destinations.Add(key);
        try{PersistJobs();}catch{renderJobs.Remove(row);destinations.Remove(key);throw;}
        PumpQueue();Pulse();return JobList();
      }finally{adding=false;}
    }
    void PersistAlert(){
      try{PersistJobs();}catch(Exception e){
        queueStopped=true;
        Program.LogCrash(e);
        Send(new {@event="queueError",data=UiLanguage.Pick("队列记录写入失败，请检查磁盘空间。","Cannot save queue. Check available disk space.")});
      }
    }
    void PumpQueue(){
      if(queueStopped||activeJob!=null||queueExiting||closingQueue||queueLease==null)return;
      var item=renderJobs.FirstOrDefault(row=>S(row,"state")=="queued");
      if(item==null)return;
      var opt=(Obj)item["settings"];
      string key=S(item,"key");
      if(!destinations.Contains(key))throw new IOException("Please choose an output");
      var run=new QueueRun{key=key,path=JobFile(key),destination=S(item,"output"),format=S(opt,"format"),settings=json.Serialize(opt)};
      run.changed=()=>{try{BeginInvoke((Action)(()=>ProgressDelta(run)));}catch{}};
      item["state"]="rendering";activeJob=run;PersistAlert();
      var thread=new Thread(()=>{
        try{
          if(!run.cancel){
            using(var worker=new Studio(null,run)){
              run.worker=worker;
              if(!run.cancel)Application.Run(worker);
              run.worker=null;
            }
          }
        }catch(Exception e){run.failure=e.Message;}
        finally{
          run.worker=null;
          try{BeginInvoke((Action)(()=>JobEnded(item,run)));}catch{}
        }
      });
      thread.SetApartmentState(ApartmentState.STA);
      thread.Name="PAXALLAX Export";
      thread.IsBackground=true;
      try{thread.Start();}catch(Exception e){run.failure=e.Message;JobEnded(item,run);}
    }
    void JobEnded(Obj item,QueueRun run){
      if(queueExiting||activeJob!=run)return;
      activeJob=null;
      item["state"]=run.completed?"done":run.cancel?"cancelled":"failed";
      item["done"]=run.count;item["total"]=run.total;item["actualEncoder"]=run.actualEncoder;
      if(run.completed){
        // Delete only the internal working copy, not the user's project.
        try{File.Delete(JobFile(run.key));}catch{}
      }else if(!run.cancel){
        string error=String.IsNullOrEmpty(run.failure)?UiLanguage.Pick("渲染进程未正常结束","Render process exited unexpectedly"):run.failure;
        item["error"]=error.Substring(0,Math.Min(error.Length,1500));
      }
      PersistAlert();
      if(closingQueue){BeginInvoke((Action)Close);return;}
      PumpQueue();Pulse();
    }
    void SignalStop(QueueRun r){
      r.cancel=true;r.pause=false;
      var worker=r.worker;
      if(worker==null)return;
      try{worker.BeginInvoke((Action)(()=>{
        if(!worker.IsDisposed){
          worker.Send(new {@event="queueCancel"});
          worker.CancelWorkerSoon();
        }
      }));}catch{}
    }
    async void CancelWorkerSoon(){
      await Task.Delay(3500);
      if(!IsDisposed&&!Disposing&&job!=null&&job.cancel&&!job.finalizing){allowClose=true;Close();}
    }
    object QueueAction(Obj m){
      OwnQueue();
      var action=S(m,"action");string key=S(m,"key");
      if(action=="stop"||action=="start"){
        queueStopped=action=="stop";
        if(activeJob!=null&&!activeJob.finalizing&&!activeJob.cancel){
          activeJob.pause=queueStopped;
          var current=renderJobs.FirstOrDefault(InProgress);
          if(current!=null)current["state"]=queueStopped?"paused":"rendering";
        }
      }else{
        var entry=renderJobs.FirstOrDefault(row=>S(row,"key")==key);
        if(entry==null)throw new IOException("Render job no longer exists");
        var phase=S(entry,"state");
        if(action=="remove"&&!InProgress(entry)){
          renderJobs.Remove(entry);destinations.Remove(key);
          try{File.Delete(JobFile(key));}catch{}
        }else if(action=="show"&&phase=="done"){
          string target=S(entry,"output");
          if(!Path.IsPathRooted(target)||target.StartsWith(@"\\")||target.Contains("\"")||(!File.Exists(target)&&!Directory.Exists(target)))throw new IOException("Output not found");
          Process.Start("explorer.exe","/select,\""+Path.GetFullPath(target)+"\"");
        }else if(action=="retry"&&!InProgress(entry)&&(phase=="cancelled"||phase=="failed"||phase=="interrupted")){
          if(!File.Exists(JobFile(key)))throw new IOException("Missing project snapshot");
          var settings=(Obj)entry["settings"];
          if(!destinations.Contains(key)||OutputTaken(S(entry,"output"))){
            string path=ChooseOutput(S(entry,"title"),S(settings,"format"));
            if(path==null)return JobList();
            destinations.Add(key);entry["output"]=path;
          }
          if(S(m,"cpu")=="yes")settings["encoder"]="x264";
          entry["state"]="queued";entry["error"]="";entry["done"]=0;
        }else if(action=="cancel"&&InProgress(entry)&&!activeJob.finalizing){
          entry["state"]="cancelling";SignalStop(activeJob);
        }else if(action=="cancel"&&(phase=="queued"||phase=="held")){
          entry["state"]="cancelled";
        }else if(action=="up"&&!InProgress(entry)&&phase=="queued"){
          renderJobs.Remove(entry);renderJobs.Insert(0,entry);
        }else if((action=="pause"||action=="resume")&&InProgress(entry)&&!activeJob.finalizing&&!activeJob.cancel){
          activeJob.pause=action=="pause";entry["state"]=activeJob.pause?"paused":"rendering";
          if(action=="resume")queueStopped=false;
        }else if(action=="pause"&&phase=="queued")entry["state"]="held";
        else if(action=="resume"&&phase=="held")entry["state"]="queued";
      }
      PersistAlert();PumpQueue();Pulse();return JobList();
    }
    async Task WaitForRun(){
      if(job==null)return;
      while(job.pause&&!job.cancel)await Task.Delay(55);
      if(job.cancel)throw new OperationCanceledException();
    }
    readonly Stopwatch pulseTimer=new Stopwatch();
    void ReportFrame(){
      if(job==null)return;
      job.count=framesWritten;job.total=framesTotal;
      if(!pulseTimer.IsRunning||pulseTimer.ElapsedMilliseconds>=160||framesTotal==framesWritten){
        pulseTimer.Restart();job.changed();
      }
    }
    void StopQueue(){
      if(job!=null||queueExiting)return;
      queueExiting=true;
      if(activeJob!=null&&!activeJob.finalizing)SignalStop(activeJob);
      if(queueLease!=null){queueLease.Dispose();queueLease=null;}
    }
  }
}

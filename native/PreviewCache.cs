using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Security.Cryptography;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  // Optional raw, lossless RGBA8 blocks. A frame is its own bounded block.
  // All path construction, quotas, epochs and deletion live on the host.
  partial class Studio {
    const long CacheGiB=1073741824L;
    const int CacheMaxBlock=32*1024*1024,CacheHeader=96;
    const string CacheMagic="PAXPV001";
    readonly string previewSession=Guid.NewGuid().ToString("N");
    static readonly Regex previewName=new Regex(@"\A[0-9a-f]{32}\.[0-9a-f]{32}\.[0-9a-f]{64}\.[0-9]{9}\.pvc\z");
    readonly Dictionary<string,TaskCompletionSource<bool>> previewTransfers=new Dictionary<string,TaskCompletionSource<bool>>();
    string previewFolder,previewBuild;
    volatile int previewQuota;
    volatile bool previewKeep,previewTemporary;
    int previewGeneration,previewJobs;
    string PreviewSetting{get{return Path.Combine(data,"preview-location.txt");}}
    static string PreviewHex(string s,int n){
      if(s==null||s.Length!=n||s.Any(c=>!"0123456789abcdef".Contains(c)))throw new IOException("预览索引无效");
      return s;
    }
    static byte[] PreviewHash(byte[] source){using(var digest=SHA256.Create())return digest.ComputeHash(source);}
    static string PreviewDigest(string file){
      using(var input=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read,262144,FileOptions.SequentialScan))
      using(var digest=SHA256.Create())return ShelfDigest(digest.ComputeHash(input));
    }
    // Capture the source identity at import, before a decoder is attached.
    // A path can point at a different file by the time the editor is idle.
    static string PreviewStamp(string file){
      try{
        var stat=new FileInfo(file);
        if(!stat.Exists||(stat.Attributes&FileAttributes.ReparsePoint)!=0)return null;
        return stat.Length+"-"+stat.CreationTimeUtc.Ticks+"-"+stat.LastWriteTimeUtc.Ticks;
      }catch(IOException){return null;}
      catch(UnauthorizedAccessException){return null;}
    }
    string PreviewSourceDigest(string file,string stamp,int generation){
      if(String.IsNullOrEmpty(stamp)||PreviewStamp(file)!=stamp)throw new IOException("素材版本已改变");
      using(var source=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete,262144,FileOptions.SequentialScan))
      using(var hash=SHA256.Create()){
        var bytes=new byte[262144];
        for(;;){
          if(generation!=Volatile.Read(ref previewGeneration)||!previewKeep)throw new IOException("已暂停素材校验");
          int n=source.Read(bytes,0,bytes.Length);
          if(n<=0)break;
          hash.TransformBlock(bytes,0,n,null,0);
        }
        hash.TransformFinalBlock(bytes,0,0);
        if(PreviewStamp(file)!=stamp)throw new IOException("校验期间素材已改变");
        return ShelfDigest(hash.Hash);
      }
    }
    static void CheckPreviewPath(string folder){
      string path=Path.GetFullPath(folder);
      if(!Path.IsPathRooted(path)||path.StartsWith(@"\\")||path.Substring(2).Contains(":")||path.Length>104)
        throw new IOException("请选择路径较短的本地目录");
      for(var dir=new DirectoryInfo(path);dir!=null;dir=dir.Parent){
        if(dir.Exists&&(dir.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("预览目录不可指向链接");
      }
    }
    static bool PlainPreviewFile(string path){
      if(!File.Exists(path))return false;
      return (File.GetAttributes(path)&(FileAttributes.ReparsePoint|FileAttributes.Directory))==0;
    }
    string PreviewRoot(){
      if(previewFolder==null){
        string parent=data;
        if(PlainPreviewFile(PreviewSetting)){
          var pref=new FileInfo(PreviewSetting);
          if(pref.Length>0&&pref.Length<2048)parent=File.ReadAllText(PreviewSetting).Trim();
        }
        previewFolder=Path.Combine(parent,"PreviewCache","v1");
      }
      CheckPreviewPath(previewFolder);
      return previewFolder;
    }
    // The lock file also contains the directory generation. Clearing from
    // another window prevents an old writer from reviving expired pictures.
    static FileStream PreviewLock(string location,out string epoch){
      CheckPreviewPath(location);
      Directory.CreateDirectory(location);
      CheckPreviewPath(location);
      string file=Path.Combine(location,"index.lock");
      for(int attempt=0;;attempt++){
        if(File.Exists(file)&&!PlainPreviewFile(file))throw new IOException("预览索引不可用");
        FileStream handle=null;
        try{
          handle=new FileStream(file,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
          if(handle.Length==0)WritePreviewEpoch(handle);
          if(handle.Length!=32)throw new IOException("预览索引无效，请更换缓存目录");
          var bytes=new byte[32];handle.Position=0;
          if(handle.Read(bytes,0,32)!=32)throw new IOException("读取预览索引失败");
          epoch=PreviewHex(Encoding.ASCII.GetString(bytes),32);
          return handle;
        }catch(IOException){
          if(handle!=null){handle.Dispose();throw;}
          if(attempt>=20)throw new IOException("预览缓存正在被其他窗口使用");
          Thread.Sleep(15);
        }catch{if(handle!=null)handle.Dispose();throw;}
      }
    }
    static string WritePreviewEpoch(FileStream file){
      string epoch=Guid.NewGuid().ToString("N");
      var bytes=Encoding.ASCII.GetBytes(epoch);
      file.Position=0;file.Write(bytes,0,bytes.Length);file.SetLength(bytes.Length);file.Flush(true);
      return epoch;
    }
    static IEnumerable<FileInfo> PreviewFiles(string folder){
      if(!Directory.Exists(folder))yield break;
      foreach(var file in new DirectoryInfo(folder).EnumerateFiles("*.pvc",SearchOption.TopDirectoryOnly)){
        if(!previewName.IsMatch(file.Name)||(file.Attributes&FileAttributes.ReparsePoint)!=0||file.Length<CacheHeader+4||file.Length>CacheMaxBlock+CacheHeader)continue;
        yield return file;
      }
    }
    Obj PreviewStatus(string folder,string epoch,long used=-1,long requested=0){
      CheckPreviewPath(folder);
      var drive=new DriveInfo(Path.GetPathRoot(folder));
      long available=drive.AvailableFreeSpace;
      long reserve=Math.Max(5*CacheGiB,drive.TotalSize/20);
      if(used<0)used=PreviewFiles(folder).Sum(f=>f.Length);
      long limit=previewQuota*CacheGiB;
      string warning=previewQuota==0?"":available-requested<reserve?"磁盘剩余空间低，已暂停写入":used+requested>=limit?"已达到本地配额，仍可读取已有副本":"";
      return new Obj{{"location",folder},{"space",available},{"reserve",reserve},{"used",used},{"limit",limit},
        {"active",previewQuota>0},{"write",previewQuota>0&&warning.Length==0},{"generation",epoch},{"warning",warning},{"build",previewBuild}};
    }
    Obj PreviewInfo(bool open){
      var folder=PreviewRoot();
      if(!open&&!Directory.Exists(folder))return PreviewStatus(folder,"",0);
      string epoch;
      using(var guard=PreviewLock(folder,out epoch)){
        if(previewBuild==null)previewBuild=PreviewDigest(Path.Combine(root,"ui","studio.js"))+"."+
          PreviewDigest(Path.Combine(root,"ui","decode-worker.js"))+"."+PreviewDigest(Application.ExecutablePath);
        return PreviewStatus(folder,epoch);
      }
    }
    async Task<object> ChoosePreviewFolder(){
      using(var picker=new FolderBrowserDialog{ShowNewFolderButton=true,Description=UiLanguage.Pick("选择本地上级目录。预览仅保存在其中的 PreviewCache\\v1 子目录。","Select a local parent folder. Only its PreviewCache\\v1 subfolder will store previews.")}){
        if(picker.ShowDialog(this)!=DialogResult.OK)return null;
        string next=Path.GetFullPath(picker.SelectedPath);
        string dest=Path.Combine(next,"PreviewCache","v1");
        CheckPreviewPath(dest);
        string old=null;
        try{old=PreviewRoot();}
        catch(IOException){}
        catch(UnauthorizedAccessException){}
        if(String.Equals(dest,old,StringComparison.OrdinalIgnoreCase))return await Task.Run(()=>PreviewInfo(true));
        CancelPreviewJobs();
        return await Task.Run(()=>{
          string epoch;
          using(var guard=PreviewLock(dest,out epoch)){}
          if(previewTemporary&&old!=null){
            // An old drive can be disconnected. It must not prevent an
            // explicit switch to a usable directory on this computer.
            try{RemovePreview(old,"session","");}
            catch(IOException){}
            catch(UnauthorizedAccessException){}
          }
          Write(PreviewSetting,next,true);
          previewFolder=dest;
          return PreviewInfo(true);
        });
      }
    }
    sealed class PreviewBlock {
      public string name,folder,epoch;
      public int width,height,frame,size,generation;
      public double cost;
      public bool persistent;
      public string file{get{return Path.Combine(folder,name);}}
    }
    PreviewBlock ParsePreview(Obj m,bool frame){
      if(previewQuota<=0)throw new IOException("硬盘缓存未开启");
      var block=new PreviewBlock{folder=PreviewRoot(),epoch=PreviewHex(S(m,"epoch"),32),
        width=N(m,"width",1,16384),height=N(m,"height",1,16384),generation=previewGeneration,
        persistent=S(m,"persistent")=="True"};
      if(block.persistent&&!previewKeep)throw new IOException("尚未启用跨会话保存");
      block.size=checked(block.width*block.height*4);
      if(block.size>CacheMaxBlock)throw new IOException("单帧超过 32 MiB");
      block.name=(block.persistent?new String('0',32):previewSession)+"."+PreviewHex(S(m,"group"),32)+"."+PreviewHex(S(m,"key"),64)+".";
      if(frame){
        block.frame=N(m,"f",0,999999999);
        block.name+=block.frame.ToString("D9")+".pvc";
        if(m.ContainsKey("cost"))block.cost=D(m,"cost",0,3600000);
      }
      return block;
    }
    void CheckPreviewGeneration(PreviewBlock b,string actual){
      if(previewQuota==0||b.generation!=previewGeneration||b.epoch!=actual||b.folder!=previewFolder)
        throw new IOException("预览缓存任务已过期");
    }
    static bool RegisteredPreview(BinaryReader input,string name,PreviewBlock expected,out double cost){
      cost=0;
      try{
        if(Encoding.ASCII.GetString(input.ReadBytes(8))!=CacheMagic)return false;
        int w=input.ReadInt32(),h=input.ReadInt32(),f=input.ReadInt32(),n=input.ReadInt32();
        cost=input.ReadDouble();
        if(w<=0||h<=0||n<=0||n>CacheMaxBlock||(long)w*h*4!=n||input.BaseStream.Length!=CacheHeader+n||
          double.IsNaN(cost)||double.IsInfinity(cost)||cost<0||cost>3600000||!name.EndsWith("."+f.ToString("D9")+".pvc",StringComparison.Ordinal))return false;
        if(expected!=null&&(w!=expected.width||h!=expected.height||f!=expected.frame||n!=expected.size))return false;
        return input.ReadBytes(32).SequenceEqual(PreviewHash(Encoding.ASCII.GetBytes(name)));
      }catch(IOException){return false;}
    }
    static bool RegisteredPreview(FileInfo file,PreviewBlock expected,out double cost){
      cost=0;
      if(!PlainPreviewFile(file.FullName))return false;
      try{
        using(var input=new BinaryReader(File.Open(file.FullName,FileMode.Open,FileAccess.Read,FileShare.Read)))
          return RegisteredPreview(input,file.Name,expected,out cost);
      }catch(IOException){return false;}
      catch(UnauthorizedAccessException){return false;}
    }
    object ListPreview(PreviewBlock pattern){
      string epoch;
      using(var guard=PreviewLock(pattern.folder,out epoch)){
        CheckPreviewGeneration(pattern,epoch);
        var rows=new List<object>();
        long used=0;
        foreach(var f in PreviewFiles(pattern.folder)){
          used+=f.Length;
          if(!f.Name.StartsWith(pattern.name,StringComparison.Ordinal)||rows.Count>=32768)continue;
          pattern.frame=Int32.Parse(f.Name.Substring(pattern.name.Length,9));
          double cost;
          if(RegisteredPreview(f,pattern,out cost))rows.Add(new {f=pattern.frame,cost=cost});
        }
        return new {rows=rows,status=PreviewStatus(pattern.folder,epoch,used)};
      }
    }
    Obj RemovePreview(string folder,string scope,string group){
      if(scope!="all"&&scope!="project"&&scope!="session")throw new IOException("请指定清理范围");
      if(scope=="project")PreviewHex(group,32);
      string epoch;
      using(var guard=PreviewLock(folder,out epoch)){
        if(scope!="session")epoch=WritePreviewEpoch(guard);
        int removed=0;
        foreach(var f in PreviewFiles(folder)){
          if(scope=="project"&&f.Name.Substring(33,32)!=group||scope=="session"&&!f.Name.StartsWith(previewSession+".",StringComparison.Ordinal))continue;
          double cost;
          if(!RegisteredPreview(f,null,out cost))continue;
          try{f.Delete();removed++;}catch(IOException){}catch(UnauthorizedAccessException){}
        }
        var result=PreviewStatus(folder,epoch);
        result["removed"]=removed;
        return result;
      }
    }
    object StorePreviewBlock(PreviewBlock b,Stream pixels){
      string epoch;
      byte[] raw=new byte[b.size];
      for(int pos=0;pos<raw.Length;){
        int n=pixels.Read(raw,pos,raw.Length-pos);
        if(n<=0)throw new EndOfStreamException("显卡画面传输中断");
        pos+=n;
      }
      byte[] digest=PreviewHash(raw);
      using(var guard=PreviewLock(b.folder,out epoch)){
        CheckPreviewGeneration(b,epoch);
        long used=PreviewFiles(b.folder).Sum(f=>f.Length);
        bool repair=PlainPreviewFile(b.file);
        if(repair){
          double knownCost;
          if(!RegisteredPreview(new FileInfo(b.file),b,out knownCost))throw new IOException("预览块名称冲突，请清理已登记的缓存");
          // Valid immutable files can be reused. A damaged payload is
          // replaced only when it was registered with the same complete key.
          using(var input=File.OpenRead(b.file)){
            input.Position=64;
            var check=new byte[32];
            if(input.Read(check,0,32)==32&&check.SequenceEqual(digest)){
              using(var hash=SHA256.Create())if(hash.ComputeHash(input).SequenceEqual(digest))return new {saved=true,status=PreviewStatus(b.folder,epoch,used)};
            }
          }
          used-=new FileInfo(b.file).Length;
        }
        var info=PreviewStatus(b.folder,epoch,used,b.size+CacheHeader);
        if(!(bool)info["write"])return new {saved=false,status=info};
        var temp=Path.Combine(b.folder,previewSession+"-"+Guid.NewGuid().ToString("N")+".tmp");
        bool made=false;
        try{
          using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None,65536,FileOptions.SequentialScan)){
            made=true;
            using(var output=new BinaryWriter(file,Encoding.ASCII,true)){
              output.Write(Encoding.ASCII.GetBytes(CacheMagic));output.Write(b.width);output.Write(b.height);
              output.Write(b.frame);output.Write(b.size);output.Write(b.cost);
              output.Write(PreviewHash(Encoding.ASCII.GetBytes(b.name)));output.Write(digest);output.Write(raw);
            }
            file.Flush(true);
          }
          CheckPreviewGeneration(b,epoch);
          CheckPreviewPath(b.folder);
          if(repair){
            double knownCost;
            if(!RegisteredPreview(new FileInfo(b.file),b,out knownCost))throw new IOException("预览块已更改");
            File.Replace(temp,b.file,null);
          }else File.Move(temp,b.file);
          made=false;
          if(!b.persistent)previewTemporary=true;
          return new {saved=true,status=PreviewStatus(b.folder,epoch,used+b.size+CacheHeader)};
        }finally{
          if(made&&PlainPreviewFile(temp))try{File.Delete(temp);}catch(IOException){}
        }
      }
    }
    byte[] ReadPreviewBlock(PreviewBlock b){
      string epoch;
      using(var guard=PreviewLock(b.folder,out epoch)){
        CheckPreviewGeneration(b,epoch);
        if(!PlainPreviewFile(b.file))throw new IOException("本机预览已移除");
        using(var file=new FileStream(b.file,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan))
        using(var input=new BinaryReader(file)){
          double cost;
          if(!RegisteredPreview(input,b.name,b,out cost))throw new IOException("预览规格已变化");
          var digest=input.ReadBytes(32);
          var raw=input.ReadBytes(b.size);
          if(raw.Length!=b.size||!digest.SequenceEqual(PreviewHash(raw)))throw new IOException("预览块校验失败");
          CheckPreviewGeneration(b,epoch);
          return raw;
        }
      }
    }
    async Task<object> TransferPreview(string request,PreviewBlock b,bool upload){
      if(previewJobs>=2)throw new IOException("本机预览队列繁忙");
      previewJobs++;
      string ticket=Guid.NewGuid().ToString("N");
      string id=ticket+"-"+b.epoch;
      var done=new TaskCompletionSource<bool>();
      previewTransfers[id]=done;
      try{
        byte[] raw=null;
        if(!upload)raw=await Task.Run(()=>ReadPreviewBlock(b));
        CheckPreviewGeneration(b,b.epoch);
        using(var region=web.Environment.CreateSharedBuffer((ulong)b.size)){
          if(raw!=null)using(var stream=region.OpenStream())stream.Write(raw,0,raw.Length);
          var meta=new {purpose="previewCache",request=request,ticket=ticket,epoch=b.epoch,frame=b.frame,direction=upload?"write":"read"};
          web.PostSharedBufferToScript(region,upload?CoreWebView2SharedBufferAccess.ReadWrite:CoreWebView2SharedBufferAccess.ReadOnly,json.Serialize(meta));
          if(await Task.WhenAny(done.Task,Task.Delay(4500))!=done.Task||!await done.Task)throw new IOException("本机预览传输未完成");
          CheckPreviewGeneration(b,b.epoch);
          if(upload)using(var stream=region.OpenStream())return await Task.Run(()=>StorePreviewBlock(b,stream));
          return null;
        }
      }finally{
        previewTransfers.Remove(id);previewJobs--;
      }
    }
    void PreviewAck(Obj m){
      TaskCompletionSource<bool> job;
      if(previewTransfers.TryGetValue(S(m,"ticket")+"-"+S(m,"epoch"),out job))job.TrySetResult(S(m,"ok")=="1");
    }
    void CancelPreviewJobs(){
      Interlocked.Increment(ref previewGeneration);
      var items=previewTransfers.Values.ToArray();
      previewTransfers.Clear();
      foreach(var item in items)item.TrySetCanceled();
    }
    void ClosePreviewCache(){
      CancelPreviewJobs();
      previewQuota=0;
      if(previewTemporary&&previewFolder!=null){
        try{RemovePreview(previewFolder,"session","");}catch{}
      }
    }
    async Task<object> HandlePreviewCache(string command,string request,Obj m){
      switch(command){
        case "previewCancel":CancelPreviewJobs();return true;
        case "previewConfigure":{
          int quota=N(m,"quota",0,20);
          if(quota!=0&&quota!=5&&quota!=10&&quota!=20)throw new IOException("硬盘配额无效");
          CancelPreviewJobs();previewQuota=quota;previewKeep=quota>0&&S(m,"keep")=="True";
          return await Task.Run(()=>PreviewInfo(quota>0));
        }
        case "previewInfo":return await Task.Run(()=>PreviewInfo(false));
        case "previewChoose":return await ChoosePreviewFolder();
        case "previewReveal":{
          string folder=PreviewRoot();
          if(!Directory.Exists(folder))throw new IOException("请先开启本地缓存");
          Process.Start("explorer.exe","\""+folder+"\"");return true;
        }
        case "previewClear":{
          CancelPreviewJobs();
          string location=PreviewRoot();
          if(!Directory.Exists(location))return PreviewStatus(location,"",0);
          return await Task.Run(()=>RemovePreview(location,S(m,"scope"),S(m,"group")));
        }
        case "previewSourceDigest":{
          if(!previewKeep)throw new IOException("跨会话保存尚未启用");
          string file=MediaPath(m);
          if(!PlainPreviewFile(file)||!Has(file,"*.mp4;*.mov;*.m4v;*.jpg;*.jpeg;*.png;*.bmp"))throw new IOException("无法确认外部素材");
          string stamp=S(m,"stamp");
          int generation=Volatile.Read(ref previewGeneration);
          return await Task.Run(()=>PreviewSourceDigest(file,stamp,generation));
        }
        case "previewIndex":{
          var key=ParsePreview(m,false);
          return await Task.Run(()=>ListPreview(key));
        }
        case "previewStore":case "previewRestore":
          return await TransferPreview(request,ParsePreview(m,true),command=="previewStore");
        default:throw new IOException("未知预览操作");
      }
    }
  }
}

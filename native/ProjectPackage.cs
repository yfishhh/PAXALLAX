using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Collections;
using System.Windows.Forms;
using System.Diagnostics;
using System.Security.Cryptography;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // A package includes only files admitted by this WebView and companions
    // actually opened while loading the model. Never walk a user's directory.
    readonly Dictionary<string,HashSet<string>> modelLinks=new Dictionary<string,HashSet<string>>(StringComparer.OrdinalIgnoreCase);
    CancellationTokenSource collecting;
    string packageTicket,latestCollection;
    void RecordCompanion(string model,string path){
      HashSet<string> links;
      if(!modelLinks.TryGetValue(model,out links))modelLinks[model]=links=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      links.Add(path);
    }
    static string PackPart(string name){
      if(String.IsNullOrWhiteSpace(name)||name=="."||name==".."||name!=name.Trim()||name.EndsWith(".")||
        name.IndexOfAny(Path.GetInvalidFileNameChars())>=0||
        System.Text.RegularExpressions.Regex.IsMatch(name,@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))
        throw new IOException(UiLanguage.Pick("打包文件名无效。","Invalid package file name."));
      return name;
    }
    static string PackRelative(string input){
      string path=input.Replace('\\','/');
      if(!path.StartsWith("./Media/",StringComparison.Ordinal)||path.Length>500)throw new IOException("Invalid package entry");
      string[] parts=path.Substring(2).Split('/');
      if(parts.Length<3)throw new IOException("Invalid package path");
      return String.Join("\\",parts.Select(PackPart));
    }
    static string PackFile(string parent,string relative,bool read){
      string full=parent;
      foreach(string part in relative.Split('\\')){
        full=Path.Combine(full,PackPart(part));
        if((read||File.Exists(full)||Directory.Exists(full))&&(File.GetAttributes(full)&FileAttributes.ReparsePoint)!=0)
          throw new IOException(UiLanguage.Pick("工程包内不能使用目录链接。","Links inside a package are not supported."));
      }
      if(!Path.GetFullPath(full).StartsWith(Path.GetFullPath(parent).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))
        throw new IOException("Invalid package root");
      return full;
    }
    string ResolvePackage(Obj m){
      string project=S(m,"project"),relative=PackRelative(S(m,"file"));
      if(!documents.Contains(project)||!Has(project,"*.pvx")||!Has(relative,supported))
        throw new IOException(UiLanguage.Pick("无法定位工程包内的文件。","Cannot locate the packaged file."));
      return PackFile(Path.GetDirectoryName(project),relative,true);
    }
    sealed class PackageEntry {
      internal string Source,Relative;
      internal long Bytes;
    }
    List<PackageEntry> PackageList(Obj m){
      var entries=new List<PackageEntry>();
      var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      foreach(object obj in (IEnumerable)m["files"]){
        var f=(Obj)obj;
        string source=S(f,"path"),dest=PackRelative(S(f,"dest"));
        if(!sources.Contains(source)||!Has(source,supported)||!String.Equals(Path.GetExtension(source),Path.GetExtension(dest),StringComparison.OrdinalIgnoreCase)||
          !names.Add(dest))throw new IOException(UiLanguage.Pick("请先重新链接素材。","Relink the media first."));
        entries.Add(new PackageEntry{Source=source,Relative=dest});
        HashSet<string> links;
        if(!modelLinks.TryGetValue(source,out links))continue;
        string rootDir=Path.GetDirectoryName(source).TrimEnd('\\')+"\\";
        foreach(string link in links.OrderBy(x=>x,StringComparer.OrdinalIgnoreCase)){
          if(!sources.Contains(link)||!link.StartsWith(rootDir,StringComparison.OrdinalIgnoreCase))throw new IOException("Invalid model companion");
          string relative=PackRelative("./"+Path.GetDirectoryName(dest)+"\\"+link.Substring(rootDir.Length));
          if(!names.Add(relative))throw new IOException(UiLanguage.Pick("模型外部文件重名。","Conflicting external model files."));
          entries.Add(new PackageEntry{Source=link,Relative=relative});
        }
      }
      return entries;
    }
    string ChoosePackageParent(){
#if TEST
      string test=Path.Combine(root,"collected");
      Directory.CreateDirectory(test);
      return test;
#else
      using(var picker=new FolderBrowserDialog{Description=UiLanguage.Pick("选择目标文件夹，软件将在其中新建一个工程文件夹。","Choose a destination for the new project folder."),ShowNewFolderButton=true}){
        if(picker.ShowDialog(this)!=DialogResult.OK)return null;
        string directory=Path.GetFullPath(picker.SelectedPath);
        if(!Directory.Exists(directory)||directory.StartsWith(@"\\",StringComparison.Ordinal))throw new IOException(UiLanguage.Pick("请选择本地文件夹。","Choose a local directory."));
        return directory;
      }
#endif
    }
    async Task<object> CollectProject(Obj m,string request){
      if(collecting!=null)throw new IOException(UiLanguage.Pick("正在打包其他工程。","Another collection is running."));
      string ticket=packageTicket=S(m,"ticket");
      using(var stop=collecting=new CancellationTokenSource()){
        try{
          await Task.Yield();
          if(m.ContainsKey("projectBytes"))m["json"]=await ReceiveUpload(request,N(m,"projectBytes",1,MaxProjectBytes),false);
          string title=PackPart(S(m,"name")),text=S(m,"json");
          if(text.Length<2||text[0]!='{'||text[text.Length-1]!='}'||text.IndexOf('\0')>=0)throw new IOException("Invalid project");
          var entries=PackageList(m);
          if(stop.IsCancellationRequested)return null;
          var parent=ChoosePackageParent();
          if(parent==null)return null;
          var result=await Task.Run(()=>WriteCollection(parent,title,text,entries,stop.Token,(percent,file)=>
            Send(new {@event="packProgress",data=new {ticket=ticket,percent=percent,file=file}})));
          latestCollection=result;
          return new {path=result,files=entries.Count,bytes=entries.Sum(x=>x.Bytes)};
        }catch(OperationCanceledException){return null;}
        finally{collecting=null;packageTicket=null;}
      }
    }
    static string WriteCollection(string parent,string title,string text,List<PackageEntry> entries,CancellationToken cancel,Action<int,string> progress){
      if(Encoding.UTF8.GetByteCount(text)>MaxProjectBytes)throw new IOException(ProjectSizeError);
      long total=0,done=0;
      foreach(var item in entries){
        cancel.ThrowIfCancellationRequested();
        item.Bytes=new FileInfo(Local(item.Source)).Length;
        total=checked(total+item.Bytes);
      }
      var volume=new DriveInfo(Path.GetPathRoot(parent));
      if(volume.AvailableFreeSpace<total+Encoding.UTF8.GetByteCount(text)+1048576L)
        throw new IOException(UiLanguage.Pick("目标磁盘空间不足。","Insufficient free space on the destination drive."));
      string dest=Path.Combine(parent,title),project=title+".pvx";
      for(int n=2;Directory.Exists(dest)||File.Exists(dest);n++)dest=Path.Combine(parent,title+" ("+n+")");
      // Publish by a single rename in the selected parent, protecting existing
      // projects (including a destination created after the initial check).
      string stage=Path.Combine(parent,".pax-"+Guid.NewGuid().ToString("N"));
      if(Directory.Exists(stage)||File.Exists(stage))throw new IOException("Package staging conflict");
      var written=new List<string>();
      var dirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      Directory.CreateDirectory(stage);
      bool committed=false;
      try{
        byte[] buf=new byte[1024*1024];
        var index=new StringBuilder();
        var elapsed=Stopwatch.StartNew();
        foreach(var item in entries){
          cancel.ThrowIfCancellationRequested();
          string file=PackFile(stage,item.Relative,false);
          for(var dir=Path.GetDirectoryName(file);dir.Length>stage.Length;dir=Path.GetDirectoryName(dir))dirs.Add(dir);
          Directory.CreateDirectory(Path.GetDirectoryName(file));
          using(var input=new FileStream(item.Source,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan))
          using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None,65536,FileOptions.SequentialScan))
          using(var hash=SHA256.Create()){
            written.Add(file);
            if(input.Length!=item.Bytes)throw new IOException(UiLanguage.Pick("复制前素材发生了变化。","A source changed before copying."));
            int n;
            while((n=input.Read(buf,0,buf.Length))!=0){
              cancel.ThrowIfCancellationRequested();
              output.Write(buf,0,n);
              hash.TransformBlock(buf,0,n,null,0);
              done+=n;
              if(elapsed.ElapsedMilliseconds>110){
                progress((int)(99.0*done/Math.Max(1,total)),Path.GetFileName(file));
                elapsed.Restart();
              }
            }
            if(output.Length!=item.Bytes)throw new IOException(UiLanguage.Pick("复制长度不一致。","File length mismatch."));
            output.Flush(true);
            hash.TransformFinalBlock(buf,0,0);
            index.Append(BitConverter.ToString(hash.Hash).Replace("-","").ToLowerInvariant()).Append("  ").AppendLine(item.Relative.Replace('\\','/'));
          }
        }
        cancel.ThrowIfCancellationRequested();
        string pvx=PackFile(stage,project,false),list=PackFile(stage,"Media.sha256",false);
        written.Add(pvx);Write(pvx,text,true);
        written.Add(list);Write(list,index.ToString(),true);
        cancel.ThrowIfCancellationRequested();
        Directory.Move(stage,dest);
        committed=true;
        return Path.Combine(dest,project);
      }finally{
        if(!committed){
          // Only remove this attempt's own files and empty directories.
          foreach(var file in written)try{File.Delete(file);}catch{}
          foreach(var dir in dirs.OrderByDescending(x=>x.Length))try{Directory.Delete(dir,false);}catch{}
          try{Directory.Delete(stage,false);}catch{}
        }
      }
    }
  }
}

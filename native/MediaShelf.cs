using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // Keep the personal media collection outside the application, project,
    // WebView profile and temporary proxy cache. The immutable file address
    // survives labels, changes to the original file and archiving an entry.
    const string soundTypes="*.mp3;*.wav;*.ogg;*.aac;*.flac;*.m4a;*.opus;*.wma";
    const string pictureTypes="*.jpg;*.jpeg;*.png;*.bmp;*.webp;*.avif";
    const string shelfTypes=pictureTypes+";*.mp4;*.mov;*.m4v;*.mkv;*.webm;*.avi;*.ts;*.mpg;*.wmv;*.glb";
    string ShelfRoot{get{return Path.Combine(data,"MediaLibrary");}}
    string ShelfDir(string name){
      string dir=Path.Combine(ShelfRoot,name);
      Directory.CreateDirectory(dir);
      if(((File.GetAttributes(dir)|File.GetAttributes(ShelfRoot))&FileAttributes.ReparsePoint)!=0)
        throw new IOException("素材库目录指向了其他位置，请检查本机媒体库。");
      return dir;
    }
    static string ShelfKind(string path){
      if(Has(path,soundTypes))return "audio";
      if(Has(path,pictureTypes))return "image";
      if(Has(path,"*.glb"))return "model";
      if(Has(path,shelfTypes))return "video";
      throw new IOException("请选择图片、视频、独立 GLB 或音频文件。");
    }
    string ShelfKey(Obj m){
      string key=S(m,"key");
      if(!Regex.IsMatch(key,@"\A[a-f0-9]{64}\.[a-z0-9]{2,5}\z"))throw new IOException("素材编号无效");
      ShelfKind(key);
      return key;
    }
    static string ShelfLabel(string value,int limit){
      value=Regex.Replace(value,@"[\p{Cc}\p{Cf}]"," ").Trim();
      if(value.Length>limit)value=value.Substring(0,limit).Trim();
      return value;
    }
    static string ShelfDigest(byte[] data){
      return BitConverter.ToString(data).Replace("-","").ToLowerInvariant();
    }
    string ShelfFile(Obj m){
      var path=Path.Combine(ShelfDir("files"),ShelfKey(m));
      if(!File.Exists(path))throw new IOException("库内文件缺失，请从原文件重新存入或重新链接。");
      if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("素材库文件不能是链接。");
      return path;
    }
    FileStream ShelfLock(){
      Directory.CreateDirectory(ShelfRoot);
      var path=Path.Combine(ShelfRoot,"write.lock");
      for(int i=0;;i++){
        try{return new FileStream(path,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
        catch(IOException){if(i>=60)throw new IOException("其他窗口正在更新素材库，请稍后重试。");Thread.Sleep(35);}
      }
    }
    Obj ReadShelfRow(string path){
      if(new FileInfo(path).Length>262144)throw new IOException("素材索引异常。");
      var row=new JavaScriptSerializer().Deserialize<Obj>(File.ReadAllText(path));
      var key=ShelfKey(row);
      if(Path.GetFileName(path)!=key+".json"||S(row,"type")!=ShelfKind(key))throw new IOException("素材记录损坏。");
      if(!File.Exists(Path.Combine(ShelfRoot,"files",key)))row["missing"]=true;
      return row;
    }
    static void WriteShelfRow(string path,Obj row){
      row.Remove("missing");
      row["revision"]=Guid.NewGuid().ToString("N");
      Write(path,new JavaScriptSerializer().Serialize(row),true);
    }
    object ShelfList(Obj m){
      var folder=ShelfDir("index");
      string after=S(m,"after");
      var paths=Directory.EnumerateFiles(folder,"*.json")
        .Where(p=>String.CompareOrdinal(Path.GetFileName(p),after)>0)
        .OrderBy(p=>p,StringComparer.Ordinal).Take(97).ToArray();
      var rows=new List<Obj>();
      int broken=0;
      foreach(string file in paths.Take(96)){
        try{rows.Add(ReadShelfRow(file));}catch(Exception){broken++;}
      }
      return new {items=rows,broken=broken,after=paths.Length>96?Path.GetFileName(paths[95]):"",directory=ShelfRoot};
    }
    object ShelfSave(Obj m,string source){
      string type=ShelfKind(source);
      if(type!=S(m,"type"))throw new IOException("文件类型与素材不一致。");
      string folder=ShelfDir("files"),catalog=ShelfDir("index");
      string pending=Path.Combine(folder,Guid.NewGuid().ToString("N")+".part");
      try{
        string key;long size;
        // Stream through a staging file before publishing the metadata. Large
        // clips never cross the JavaScript bridge or occupy a single buffer.
        using(var src=new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan))
        using(var dst=new FileStream(pending,FileMode.CreateNew,FileAccess.Write,FileShare.None,131072))
        using(var digest=SHA256.Create()){
          var buf=new byte[262144];int n;
          if(src.Length==0)throw new IOException("空文件无法存入素材库。");
          while((n=src.Read(buf,0,buf.Length))>0){digest.TransformBlock(buf,0,n,buf,0);dst.Write(buf,0,n);}
          digest.TransformFinalBlock(buf,0,0);
          size=dst.Length;
          if(size!=src.Length)throw new IOException("复制未完成，请重新存入。");
          dst.Flush(true);
          key=ShelfDigest(digest.Hash)+Path.GetExtension(source).ToLowerInvariant();
        }
        var final=Path.Combine(folder,key);
        var index=Path.Combine(catalog,key+".json");
        using(ShelfLock()){
          bool known=File.Exists(index),duplicate=known&&File.Exists(final);
          if(!File.Exists(final))File.Move(pending,final);
          else if((File.GetAttributes(final)&FileAttributes.ReparsePoint)!=0||new FileInfo(final).Length!=size)
            throw new IOException("已有副本异常，未覆盖文件。请检查素材库并恢复备份。");
          Obj row;
          if(known){
            row=ReadShelfRow(index);
            if(S(row,"archived")=="True"||!duplicate){
              duplicate=false;row["archived"]=false;WriteShelfRow(index,row);
            }
          }else{
            string name=ShelfLabel(S(m,"name"),180);
            if(name.Length==0)name=Path.GetFileName(source);
            string preview=S(m,"preview");
            if(preview.Length>140000||!Regex.IsMatch(preview,@"\A(?:data:image/webp;base64,[A-Za-z0-9+/=]+|[A-Za-z0-9+/=]{0,512})\z"))preview="";
            row=new Obj{{"key",key},{"name",name},{"type",type},{"size",size},{"group",ShelfLabel(S(m,"group"),48)},
              {"archived",false},{"pinned",false},{"preview",preview},{"created",(long)(DateTime.UtcNow-new DateTime(1970,1,1)).TotalMilliseconds},
              {"duration",D(m,"duration",0,1e9)},{"width",D(m,"width",0,1e9)},{"height",D(m,"height",0,1e9)},
              {"hasAudio",type=="audio"||S(m,"hasAudio")=="True"}};
            WriteShelfRow(index,row);
          }
          return new {item=row,duplicate=duplicate,path=final};
        }
      }finally{
        try{if(File.Exists(pending))File.Delete(pending);}catch(IOException){}
      }
    }
    object ShelfUpdate(Obj m){
      var index=Path.Combine(ShelfDir("index"),ShelfKey(m)+".json");
      using(ShelfLock()){
        var row=ReadShelfRow(index);
        if(S(m,"revision")!=S(row,"revision"))throw new IOException("素材已在其他窗口修改，请刷新后重试。");
        if(m.ContainsKey("name")){
          var label=ShelfLabel(S(m,"name"),180);
          if(label.Length==0)throw new IOException("请输入名称。");
          row["name"]=label;
        }
        if(m.ContainsKey("group"))row["group"]=ShelfLabel(S(m,"group"),48);
        foreach(var k in new[]{"pinned","archived"})if(m.ContainsKey(k))row[k]=S(m,k)=="True";
        WriteShelfRow(index,row);
        return ReadShelfRow(index);
      }
    }
  }
}

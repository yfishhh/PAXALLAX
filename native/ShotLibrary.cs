using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Linq;
using System.Web.Script.Serialization;
using Obj=System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // Same admission and companion rules as Collect Project. An archive
    // marker leaves media valid for projects already using this shot.
    string ShotRoot(){
      string dir=Path.Combine(data,"Shots32");
      Directory.CreateDirectory(dir);
      if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new IOException("Invalid template directory");
      return dir;
    }
    string ShotDir(string key){
      Guid g;
      if(!Guid.TryParseExact(key,"N",out g))throw new IOException("Invalid template identifier");
      return PackFile(ShotRoot(),key,true);
    }
    async Task<object> StoreShot(Obj m){
      var media=PackageList(m);
      string rootPath=ShotRoot(),key=Guid.NewGuid().ToString("N"),text=S(m,"json");
      if(text.Length<2||text[0]!='{'||text[text.Length-1]!='}')throw new IOException("Invalid template");
      string meta=json.Serialize(m["meta"]);
      if(meta.Length>200000)throw new IOException("Template description too large");
      return await Task.Run(()=>{
        string file=WriteCollection(rootPath,key,text,media,CancellationToken.None,(n,label)=>{});
        string path=Path.GetDirectoryName(file);
        Write(PackFile(path,"shot.json",false),meta,true);
        return key;
      });
    }
    object ShotCatalog(){
      var serializer=new JavaScriptSerializer();
      var result=new List<Obj>();
      foreach(string dir in Directory.EnumerateDirectories(ShotRoot())){
        try{
          string key=Path.GetFileName(dir),path=ShotDir(key);
          string file=PackFile(path,"shot.json",true);
          if(new FileInfo(file).Length>250000)continue;
          var item=serializer.Deserialize<Obj>(File.ReadAllText(file));
          item["id"]=key;item["archived"]=File.Exists(Path.Combine(path,"archive.txt"));
          result.Add(item);
        }catch(Exception e){System.Diagnostics.Debug.WriteLine(e.Message);}
      }
      return result;
    }
    void ArchiveShot(Obj m){
      var file=PackFile(ShotDir(S(m,"key")),"archive.txt",false);
      if(m.ContainsKey("archive")&&true.Equals(m["archive"]))Write(file,"1");
      else if(File.Exists(file))File.Delete(file);
    }
    Task<object> ReadShot(Obj m){
      string key=S(m,"key");
      return Document(PackFile(ShotDir(key),key+".pvx",true));
    }
  }
}

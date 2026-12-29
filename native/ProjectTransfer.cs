using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    // Documents remain plain UTF-8 PVX on disk. Larger payloads use a
    // separate shared view so they are never embedded in a JSON RPC string.
    const int MaxProjectBytes=192*1024*1024;
    const int DirectReadLimit=1024*1024;
    const string ProjectSizeError="工程超过 192 MB。请先另存部分内容或缩短抠图和烘焙范围。原文件保持不变。";
    readonly Dictionary<string,TaskCompletionSource<bool>> transfers=new Dictionary<string,TaskCompletionSource<bool>>();
    long allocatedProjectBytes;
    void CancelTransfers(){
      var tasks=new List<TaskCompletionSource<bool>>(transfers.Values);
      transfers.Clear();
      foreach(var job in tasks)job.TrySetCanceled();
    }
    void ConfirmProject(Obj data){
      TaskCompletionSource<bool> job;
      string ticket=S(data,"ticket");
      if(transfers.TryGetValue(ticket,out job))job.TrySetResult(S(data,"ok")=="1");
    }
    // Voice data goes directly from a bounded shared view to a private WAV.
    // The web side supplies neither an output path nor a file header.
    string WriteVoice(Stream pcm,int length){
      string dir=Path.Combine(data,"Voiceovers");
      Directory.CreateDirectory(dir);
      if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new IOException("录音目录不可用。");
      string key=DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,12);
      string path=Path.Combine(dir,"配音-"+key+".wav"),partial=path+".part";
      using(var file=new FileStream(partial,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
        try{
          using(var output=new BinaryWriter(file,Encoding.ASCII,true)){
            output.Write(Encoding.ASCII.GetBytes("RIFF"));output.Write(length+36);
            output.Write(Encoding.ASCII.GetBytes("WAVEfmt "));output.Write(16);
            output.Write((short)1);output.Write((short)1);output.Write(48000);output.Write(96000);
            output.Write((short)2);output.Write((short)16);
            output.Write(Encoding.ASCII.GetBytes("data"));output.Write(length);
          }
          pcm.CopyTo(file,65536);
          if(file.Length!=length+44)throw new IOException("配音数据不完整，请重试。");
          file.Flush(true);
        }catch{file.Close();try{File.Delete(partial);}catch{} throw;}
      }
      try{File.Move(partial,path);}catch{try{File.Delete(partial);}catch{} throw;}
      return path;
    }
    async Task<string> ReceiveUpload(string id,int length,bool voice){
      if(allocatedProjectBytes+length>2L*MaxProjectBytes||transfers.Count>=4)
        throw new IOException("大型工程正在写入。请稍后保存。");
      string ticket=Guid.NewGuid().ToString("N");
      var done=new TaskCompletionSource<bool>();
      transfers[ticket]=done;
      allocatedProjectBytes+=length;
      try{
        using(var map=web.Environment.CreateSharedBuffer((ulong)length)){
          var meta=new {purpose=voice?"voiceUpload":"pvxUpload",request=id,ticket=ticket};
          web.PostSharedBufferToScript(map,CoreWebView2SharedBufferAccess.ReadWrite,json.Serialize(meta));
          var timer=Task.Delay(45000);
          if(await Task.WhenAny(done.Task,timer)!=done.Task||!await done.Task)
            throw new IOException(voice?"配音传输未完成，请重试。":"工程数据传输未完成，请保留窗口并重试保存。");
          if(voice){
            using(var pcm=map.OpenStream())return await Task.Run(()=>WriteVoice(pcm,length));
          }
          using(var reader=new StreamReader(map.OpenStream(),new UTF8Encoding(false,true),false,65536)){
            string v=await Task.Run(()=>reader.ReadToEnd());
            if(v.Length<2||v[0]!='{'||v[v.Length-1]!='}'||v.IndexOf('\0')>=0)
              throw new IOException("工程数据不完整，已取消保存。原文件保持不变。");
            return v;
          }
        }
      }finally{
        transfers.Remove(ticket);
        allocatedProjectBytes-=length;
      }
    }
    async Task<object> ReadProjectData(string path){
      // Only the memory stream is filled on a worker. The browser and the
      // owner of its shared view stay on the Windows UI thread.
      using(var file=await Task.Run(()=>new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan))){
        long size=file.Length;
        if(size>MaxProjectBytes)throw new IOException("无法打开超过 192 MB 的工程，请选择较小的版本。");
        if(documents.Contains(path))revisions[path]=Revision(path);
        if(size<=DirectReadLimit){
          using(var input=new StreamReader(file,Encoding.UTF8,true))return await Task.Run(()=>input.ReadToEnd());
        }
        string ticket=Guid.NewGuid().ToString("N");
        using(var map=web.Environment.CreateSharedBuffer((ulong)size)){
          using(var sink=map.OpenStream())await Task.Run(()=>file.CopyTo(sink,65536));
          web.PostSharedBufferToScript(map,CoreWebView2SharedBufferAccess.ReadOnly,
            json.Serialize(new {purpose="pvxDownload",ticket=ticket}));
        }
        return new {projectTicket=ticket};
      }
    }
  }
}

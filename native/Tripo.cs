using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Net;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Globalization;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  // Only this bridge sees the saved OpenAPI credential. The WebView and the
  // local MCP server receive sanitized task metadata, never a download URL.
  partial class Studio {
    const long TripoMaxModel = 256L*1024*1024;
    const string TripoRigModel="v3.0-20260909";
    const string TripoRigTypes="biped quadruped hexapod octopod avian serpentine aquatic others";
    const string TripoMotions="idle walk run dive climb jump slash shoot hurt fall turn quadruped:walk hexapod:walk octopod:walk serpentine:march aquatic:march";
    static string TripoRegion(string region){
      if(region=="global"||region=="cn")return region;
      throw new Exception("TRIPO_REGION");
    }
    static string TripoId(string value){
      if(value==null||!Regex.IsMatch(value,@"\A[A-Za-z0-9][A-Za-z0-9_-]{5,95}\z"))throw new Exception("TRIPO_TASK_ID");
      return value;
    }
    static string TripoOption(Obj m,string name,string options,string fallback){
      var value=S(m,name,fallback);
      if(!options.Split(' ').Contains(value))throw new Exception("TRIPO_PARAMETERS");
      return value;
    }
    static bool TripoFlag(Obj m,string key,bool fallback){
      if(!m.ContainsKey(key))return fallback;
      if(!(m[key] is bool))throw new Exception("TRIPO_PARAMETERS");
      return (bool)m[key];
    }
    static string TripoKeyPath(string folder,string region){
      return Path.Combine(folder,"Connections","Tripo-"+TripoRegion(region)+".bin");
    }
    static byte[] TripoSalt(string region){
      return Encoding.UTF8.GetBytes("PAXALLAX.Tripo.OpenAPI."+TripoRegion(region));
    }
    static void TripoSave(string folder,string region,string key){
      if(!Regex.IsMatch(key,@"\A[\x21-\x7e]{8,512}\z"))throw new Exception("TRIPO_KEY_INVALID");
      var path=TripoKeyPath(folder,region);
      Directory.CreateDirectory(Path.GetDirectoryName(path));
      var raw=Encoding.UTF8.GetBytes(key);
      try{
        var secret=ProtectedData.Protect(raw,TripoSalt(region),DataProtectionScope.CurrentUser);
        CommitFile(path,true,null,stream=>stream.Write(secret,0,secret.Length));
      }finally{Array.Clear(raw,0,raw.Length);}
    }
    static string TripoRead(string folder,string region){
      var path=TripoKeyPath(folder,region);
      if(!File.Exists(path))throw new Exception("TRIPO_KEY_MISSING");
      if(new FileInfo(path).Length>16384)throw new Exception("TRIPO_KEY_INVALID");
      var raw=ProtectedData.Unprotect(File.ReadAllBytes(path),TripoSalt(region),DataProtectionScope.CurrentUser);
      try{return Encoding.UTF8.GetString(raw);}
      finally{Array.Clear(raw,0,raw.Length);}
    }
    static HttpWebRequest TripoRequest(Uri uri,bool large){
      EnsureTls();
      var request=(HttpWebRequest)WebRequest.Create(uri);
      request.Timeout=large?180000:30000;
      request.ReadWriteTimeout=large?90000:30000;
      request.UserAgent="PAXALLAX3.2-Tripo/3";
      request.AllowAutoRedirect=false;
      request.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;
      request.UseDefaultCredentials=false;
      return request;
    }
    static void TripoCopy(Stream input,Stream output,long max){
      byte[] buffer=new byte[65536];
      long count=0;
      for(;;){
        int n=input.Read(buffer,0,buffer.Length);if(n==0)break;
        count+=n;
        if(count>max)throw new Exception("TRIPO_TOO_LARGE");
        output.Write(buffer,0,n);
      }
    }
    static string TripoUploadType(string path,bool image){
      string ext=Path.GetExtension(path).ToLowerInvariant();
      if(!(image?".png .jpg .jpeg":".glb .fbx .obj").Split(' ').Contains(ext))
        throw new Exception("TRIPO_FILE_TYPE");
      var info=new FileInfo(path);
      if(!info.Exists||info.Length==0)throw new Exception("TRIPO_FILE_MISSING");
      if(info.Length>(image?20:150)*1024L*1024L)throw new Exception("TRIPO_TOO_LARGE");
      return ext;
    }
    static string TripoMime(string ext){
      return ext==".png"?"image/png":ext==".jpg"||ext==".jpeg"?"image/jpeg":
        ext==".glb"?"model/gltf-binary":"application/octet-stream";
    }
    // Build multipart bodies without buffering a second copy of large models
    // or transmitting any part of the user's local path.
    static void TripoWriteUpload(HttpWebRequest req,string path){
      string ext=Path.GetExtension(path).ToLowerInvariant(),boundary="Pax"+Guid.NewGuid().ToString("N");
      bool image=ext==".png"||ext==".jpg"||ext==".jpeg";
      TripoUploadType(path,image);
      byte[] head=Encoding.ASCII.GetBytes("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"source"+ext+"\"\r\nContent-Type: "+TripoMime(ext)+"\r\n\r\n");
      byte[] tail=Encoding.ASCII.GetBytes("\r\n--"+boundary+"--\r\n");
      req.ContentType="multipart/form-data; boundary="+boundary;
      req.AllowWriteStreamBuffering=false;
      using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
        if(input.Length>(image?20:150)*1024L*1024L)throw new Exception("TRIPO_TOO_LARGE");
        req.ContentLength=head.Length+input.Length+tail.Length;
        using(var stream=req.GetRequestStream()){
          stream.Write(head,0,head.Length);
          TripoCopy(input,stream,input.Length);
          stream.Write(tail,0,tail.Length);
        }
      }
    }
    static Obj TripoJson(int http,string jsonText){
      Obj result=null;
      try{result=new JavaScriptSerializer{MaxJsonLength=2097152}.Deserialize<Obj>(jsonText);}catch{}
      int code;
      bool valid=result!=null&&Int32.TryParse(S(result,"code"),out code);
      if(!valid)throw new Exception(http<200||http>=300?"TRIPO_HTTP_"+http:"TRIPO_RESPONSE");
      // Return documented numeric errors only. The upstream error string
      // may echo input text, file tokens, signed URLs or account information.
      code=Int32.Parse(S(result,"code"),CultureInfo.InvariantCulture);
      if(code!=0)throw new Exception("TRIPO_API_"+code);
      if(http<200||http>=300)throw new Exception("TRIPO_HTTP_"+http);
      object body;
      if(!result.TryGetValue("data",out body)||!(body is Obj))throw new Exception("TRIPO_RESPONSE");
      return (Obj)body;
    }
    static Obj TripoSend(string region,string key,string route,Obj body,string upload){
      string host=TripoRegion(region)=="cn"?"openapi.tripo3d.com":"openapi.tripo3d.ai";
      var req=TripoRequest(new Uri("https://"+host+"/v3"+route),upload!=null);
      req.Method=body==null&&upload==null?"GET":"POST";
      req.Headers[HttpRequestHeader.Authorization]="Bearer "+key;
      req.Accept="application/json";
      HttpWebResponse reply;
      try{
        if(upload!=null)TripoWriteUpload(req,upload);
        else if(body!=null){
          var jsonBody=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(body));
          req.ContentType="application/json; charset=utf-8";
          req.ContentLength=jsonBody.Length;
          using(var stream=req.GetRequestStream())stream.Write(jsonBody,0,jsonBody.Length);
        }
        reply=(HttpWebResponse)req.GetResponse();
      }catch(WebException ex){
        reply=ex.Response as HttpWebResponse;
        if(reply==null)throw new Exception("TRIPO_NETWORK");
      }
      using(reply)
      using(var stream=reply.GetResponseStream())
      using(var ms=new MemoryStream()){
        TripoCopy(stream,ms,2097152);
        return TripoJson((int)reply.StatusCode,Encoding.UTF8.GetString(ms.ToArray()));
      }
    }
    // Reconstruct every paid request from an allowlist. No generic URL,
    // API path, arbitrary request body or extra headers are accepted.
    static string TripoSubmit(Obj m,string file,Func<string,Obj,string,Obj> send){
      string action=TripoOption(m,"action","text image check rig animate import","");
      bool fromFile=!String.IsNullOrEmpty(file),needsId=action=="check"||action=="rig"||action=="animate";
      string source=S(m,"taskId");
      if((fromFile&&(action=="text"||action=="animate"||source!=""))||
         (!fromFile&&(action=="image"||action=="import")))throw new Exception("TRIPO_PARAMETERS");
      if(needsId&&!fromFile)TripoId(source);
      var body=new Obj();
      string path;
      if(action=="text"||action=="image"){
        path=action=="text"?"/generation/text-to-model":"/generation/image-to-model";
        body["model"]=TripoOption(m,"model","v3.5-20261108 v3.1-20260211","v3.5-20261108");
        if(action=="text"){
          string prompt=S(m,"prompt").Trim();
          if(prompt.Length==0||prompt.Length>1024)throw new Exception("TRIPO_PROMPT");
          body["prompt"]=prompt;
        }
        string quality=TripoOption(m,"material","plain texture pbr","pbr");
        body["texture"]=quality!="plain";body["pbr"]=quality=="pbr";
        body["face_limit"]=N(m,"faceLimit",20000,100000);
      }else if(action=="check")path="/animations/rig-check";
      else if(action=="import")path="/models/import";
      else if(action=="rig"){
        path="/animations/rig";
        body["model"]=TripoRigModel;
        body["out_format"]="glb";
        string type=TripoOption(m,"rigType",TripoRigTypes,"biped");
        body["rig_type"]=type;
        if(type=="biped")body["spec"]=TripoOption(m,"spec","tripo mixamo actorcore unity unreal vrm","tripo");
      }else{
        path="/animations/retarget";
        body["out_format"]="glb";
        body["export_with_geometry"]=true;
        body["animate_in_place"]=TripoFlag(m,"inPlace",true);
        body["animation"]="preset:"+TripoOption(m,"motion",TripoMotions,"walk");
      }
      if(fromFile){
        TripoUploadType(file,action=="image");
        var uploaded=send("/files",null,file);
        source=S(uploaded,"file_token");
        if(!Regex.IsMatch(source,@"\Afile_[\w\-.:]{1,1024}\z"))throw new Exception("TRIPO_RESPONSE");
      }
      if(action!="text")body["input"]=source;
      var receipt=send(path,body,null);
      return TripoId(S(receipt,"task_id"));
    }
    static double TripoNumber(Obj d,string key,double fallback=0){
      double value;
      return Double.TryParse(S(d,key),NumberStyles.Float,CultureInfo.InvariantCulture,out value)&&
        !Double.IsInfinity(value)&&!Double.IsNaN(value)?value:fallback;
    }
    static Obj TripoOutput(Obj task){
      object raw;
      return task.TryGetValue("output",out raw)&&raw is Obj?(Obj)raw:new Obj();
    }
    static Obj TripoDetails(Obj task,string id){
      if(S(task,"task_id")!=id)throw new Exception("TRIPO_RESPONSE");
      string status=S(task,"status"),type=S(task,"type");
      if(!"queued running success failed cancelled banned expired".Split(' ').Contains(status))status="unknown";
      if(!Regex.IsMatch(type,@"\A[a-z0-9_-]{1,64}\z"))type="unknown";
      var output=TripoOutput(task);
      bool expired=S(task,"files_expired").Equals("true",StringComparison.OrdinalIgnoreCase)||status=="expired";
      var info=new Obj{{"taskId",id},{"type",type},{"status",status},{"expired",expired},
        {"progress",Math.Min(100,Math.Max(0,TripoNumber(task,"progress")))},
        {"downloadable",status=="success"&&!expired&&S(output,"model_url").Length>0}};
      if(task.ContainsKey("credits_consumed"))info["credits"]=TripoNumber(task,"credits_consumed");
      if(task.ContainsKey("error_code"))info["errorCode"]=TripoNumber(task,"error_code");
      if(output.ContainsKey("riggable"))info["riggable"]=TripoFlag(output,"riggable",false);
      if(TripoRigTypes.Split(' ').Contains(S(output,"rig_type")))info["rigType"]=S(output,"rig_type");
      return info;
    }

    // Only accept a signed model URL returned by the authenticated task query.
    // Asset requests never carry the API credential, even on a redirect.
    static Uri TripoModelUri(string url){
      Uri value;
      if(!Uri.TryCreate(url,UriKind.Absolute,out value)||value.Scheme!=Uri.UriSchemeHttps||
         !value.IsDefaultPort||value.UserInfo!=""||value.IsLoopback)throw new Exception("TRIPO_LINK");
      var host=value.DnsSafeHost.ToLowerInvariant();
      if(!new[]{".tripo3d.ai",".tripo3d.com",".tripo3d.net",".cloudfront.net",".amazonaws.com",".aliyuncs.com",".myqcloud.com"}.Any(s=>host.EndsWith(s,StringComparison.Ordinal)))throw new Exception("TRIPO_LINK");
      return value;
    }
    static void TripoGlb(Stream input,Stream output){
      byte[] header=new byte[20];
      for(int i=0;i<header.Length;){
        int n=input.Read(header,i,header.Length-i);
        if(n<1)throw new Exception("TRIPO_GLB");
        i+=n;
      }
      uint len=BitConverter.ToUInt32(header,8),chunk=BitConverter.ToUInt32(header,12);
      if(len>TripoMaxModel)throw new Exception("TRIPO_TOO_LARGE");
      if(BitConverter.ToUInt32(header,0)!=0x46546c67||BitConverter.ToUInt32(header,4)!=2||
        BitConverter.ToUInt32(header,16)!=0x4e4f534a||len<24||len%4!=0||
        chunk<4||chunk%4!=0||chunk>len-20)throw new Exception("TRIPO_GLB");
      output.Write(header,0,header.Length);
      TripoCopy(input,output,len-header.Length);
      if(output.Position!=len)throw new Exception("TRIPO_GLB");
    }
    static string TripoDownload(string folder,string region,string id,Obj task){
      var info=TripoDetails(task,id);
      if((bool)info["expired"])throw new Exception("TRIPO_EXPIRED");
      if(!(bool)info["downloadable"])throw new Exception("TRIPO_NO_MODEL");
      var uri=TripoModelUri(S(TripoOutput(task),"model_url"));
      var dir=Path.Combine(folder,"Tripo",TripoRegion(region));
      Directory.CreateDirectory(dir);
      string path=Path.Combine(dir,"Tripo-"+TripoId(id)+".glb");
      if(File.Exists(path))return path;
      for(int redirects=0;redirects<4;redirects++){
        var req=TripoRequest(uri,true);
        using(var res=(HttpWebResponse)req.GetResponse()){
          int status=(int)res.StatusCode;
          if(status>=300&&status<400){
            string location=res.Headers[HttpResponseHeader.Location];
            if(String.IsNullOrEmpty(location))throw new Exception("TRIPO_LINK");
            uri=TripoModelUri(new Uri(uri,location).AbsoluteUri);continue;
          }
          if(status!=200)throw new Exception("TRIPO_DOWNLOAD");
          if(res.ContentLength>TripoMaxModel)throw new Exception("TRIPO_TOO_LARGE");
          using(var input=res.GetResponseStream())CommitFile(path,true,null,dest=>TripoGlb(input,dest));
          return path;
        }
      }
      throw new Exception("TRIPO_LINK");
    }

    static object TripoWork(Obj m,string folder,string file){
      string region=TripoRegion(S(m,"region")),op=S(m,"op"),keyPath=TripoKeyPath(folder,region);
      if(op=="configure"||op=="forget"||op=="info"){
        if(op=="configure")TripoSave(folder,region,S(m,"key").Trim());
        if(op=="forget"&&File.Exists(keyPath))File.Delete(keyPath);
        return new {configured=File.Exists(keyPath)};
      }
      string key=TripoRead(folder,region);
      Func<string,Obj,string,Obj> send=(route,body,path)=>TripoSend(region,key,route,body,path);
      if(op=="balance"){
        var balance=send("/account/balance",null,null);
        if(!balance.ContainsKey("balance"))throw new Exception("TRIPO_RESPONSE");
        return new {balance=TripoNumber(balance,"balance"),frozen=TripoNumber(balance,"frozen")};
      }
      if(op=="submit"){
        if(!TripoFlag(m,"confirmed",false))throw new Exception("TRIPO_CONFIRM");
        return new {taskId=TripoSubmit(m,file,send)};
      }
      if(op=="status"||op=="download"){
        string taskId=TripoId(S(m,"taskId"));
        var task=send("/tasks/"+taskId,null,null);
        if(op=="download")return TripoDownload(folder,region,taskId,task);
        return TripoDetails(task,taskId);
      }
      throw new Exception("TRIPO_PARAMETERS");
    }
    async Task<object> Tripo(Obj m){
      string op=S(m,"op");
      try{
        // sources belongs to the UI thread. Resolve active media before IO.
        string path=op=="submit"&&S(m,"path")!=""?MediaPath(m):null;
        var result=await Task.Run(()=>TripoWork(m,data,path));
        if(op=="download")return await ReadOne((string)result);
        return result;
      }catch(CryptographicException){throw new Exception("TRIPO_KEY_INVALID");}
      catch(WebException ex){
        if(ex.Response!=null)ex.Response.Close();
        throw new Exception(op=="download"?"TRIPO_DOWNLOAD":"TRIPO_NETWORK");
      }catch(Exception ex){
        if(Regex.IsMatch(ex.Message,@"\ATRIPO_[A-Z0-9_]{1,48}\z"))throw;
        throw new Exception(op=="submit"?"TRIPO_SUBMIT_UNKNOWN":op=="download"?"TRIPO_DOWNLOAD":"TRIPO_LOCAL");
      }
    }
  }
}

using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  class TripoBridgeHost {
    static void Main(){Studio.CheckTripo();}
  }
  partial class Studio {
    static void VerifyTripo(bool ok){if(!ok)throw new Exception("Tripo contract assertion failed");}
    static void RejectTripo(Action request,string code){
      try{request();}catch(Exception e){if(e.Message==code)return;throw;}
      throw new Exception("Expected "+code);
    }
    public static void CheckTripo(){
      var folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"tripo-qa-"+Guid.NewGuid().ToString("N"));
      Directory.CreateDirectory(folder);
      var global=TripoKeyPath(folder,"global");
      var cn=TripoKeyPath(folder,"cn");
      var source=Path.Combine(folder,"local.png");
      var glb=Path.Combine(folder,"local.glb");
      string id="123e4567-e89b-42d3-a456-426614174000";
      try{
        string key="qa-"+Guid.NewGuid().ToString("N");
        TripoSave(folder,"global",key);
        TripoSave(folder,"cn",key+"2");
        VerifyTripo(!Encoding.UTF8.GetString(File.ReadAllBytes(global)).Contains(key));
        VerifyTripo(TripoRead(folder,"global")==key&&TripoRead(folder,"cn")==key+"2");
        TripoSave(folder,"global",key+"3");
        VerifyTripo(TripoRead(folder,"global")==key+"3");
        TripoWork(new Obj{{"region","global"},{"op","forget"}},folder,null);
        VerifyTripo(!File.Exists(global)&&File.Exists(cn));
        RejectTripo(()=>TripoRead(folder,"global"),"TRIPO_KEY_MISSING");
        RejectTripo(()=>TripoSave(folder,"cn","key\r\nunexpected"),"TRIPO_KEY_INVALID");
        RejectTripo(()=>TripoWork(new Obj{{"region","cn"},{"op","submit"}},folder,null),"TRIPO_CONFIRM");
        RejectTripo(()=>TripoRegion("custom"),"TRIPO_REGION");
        RejectTripo(()=>TripoId("../input.bin"),"TRIPO_TASK_ID");
        Console.WriteLine("PASS per-user encryption, region isolation, update, removal, submit guard");

        string route="",upload="";Obj sent=null;
        Func<string,Obj,string,Obj> fake=(r,b,f)=>{
          if(f!=null){
            VerifyTripo(r=="/files"&&b==null);
            upload=f;return new Obj{{"file_token","file_qa"}};
          }
          route=r;sent=b;
          return new Obj{{"task_id",id}};
        };
        var args=new Obj{{"action","text"},{"prompt","sample object"},{"faceLimit",60000},{"material","plain"},{"extra","unused"}};
        VerifyTripo(TripoSubmit(args,null,fake)==id&&route=="/generation/text-to-model");
        VerifyTripo(!(bool)sent["pbr"]&&!(bool)sent["texture"]&&S(sent,"prompt")=="sample object"&&!sent.ContainsKey("extra"));
        args["action"]="image";args["material"]="pbr";File.WriteAllBytes(source,new byte[]{1});
        RejectTripo(()=>TripoSubmit(args,global,fake),"TRIPO_FILE_TYPE");
        TripoSubmit(args,source,fake);
        VerifyTripo(route=="/generation/image-to-model"&&upload==source&&S(sent,"input")=="file_qa"&&(bool)sent["pbr"]&&!sent.ContainsKey("prompt"));
        File.WriteAllBytes(glb,new byte[]{1});
        foreach(string task in new[]{"check","rig","import"}){
          args["action"]=task;
          TripoSubmit(args,glb,fake);
          VerifyTripo(upload==glb&&S(sent,"input")=="file_qa");
          VerifyTripo(route==(task=="check"?"/animations/rig-check":task=="rig"?"/animations/rig":"/models/import"));
        }
        args["action"]="rig";args["taskId"]=id;args["rigType"]="biped";args["spec"]="mixamo";
        TripoSubmit(args,null,fake);
        VerifyTripo(S(sent,"input")==id&&S(sent,"spec")=="mixamo"&&S(sent,"out_format")=="glb"&&S(sent,"model")==TripoRigModel);
        args["action"]="animate";args["motion"]="turn";
        TripoSubmit(args,null,fake);
        VerifyTripo(route=="/animations/retarget"&&S(sent,"animation")=="preset:turn"&&S(sent,"out_format")=="glb"&&(bool)sent["export_with_geometry"]&&(bool)sent["animate_in_place"]&&!sent.ContainsKey("bake_animation"));
        RejectTripo(()=>TripoSubmit(args,glb,fake),"TRIPO_PARAMETERS");
        args["taskId"]="https://example.com/secret";
        RejectTripo(()=>TripoSubmit(args,null,fake),"TRIPO_TASK_ID");
        Console.WriteLine("PASS v3 text, image, upload, rig check, rig, model import, retarget payloads");
        string url="https://cdn.tripo3d.ai/output/model.glb?token=secret";
        var taskData=new Obj{{"task_id",id},{"status","success"},{"type","animate_retarget"},{"credits_consumed",2.35},{"output",new Obj{{"model_url",url},{"rig_type","biped"},{"riggable",true}}}};
        var clean=TripoDetails(taskData,id);
        VerifyTripo((bool)clean["downloadable"]&&(bool)clean["riggable"]&&S(clean,"rigType")=="biped"&&(double)clean["credits"]==2.35);
        VerifyTripo(!new JavaScriptSerializer().Serialize(clean).Contains("secret"));
        taskData["files_expired"]=true;
        RejectTripo(()=>TripoDownload(folder,"cn",id,taskData),"TRIPO_EXPIRED");
        RejectTripo(()=>TripoJson(403,"{\"code\":2010,\"message\":\"PRIVATE\"}"),"TRIPO_API_2010");
        RejectTripo(()=>TripoJson(429,"busy"),"TRIPO_HTTP_429");
        RejectTripo(()=>TripoJson(200,"{}"),"TRIPO_RESPONSE");
        VerifyTripo(S(TripoJson(200,"{\"code\":0,\"data\":{\"balance\":3}}"),"balance")=="3");
        VerifyTripo(TripoModelUri(url).Host=="cdn.tripo3d.ai");
        foreach(var uri in new[]{"http://cdn.tripo3d.ai/file.glb","https://127.0.0.1/a","https://cdn.tripo3d.ai.example.org/a","https://key@cdn.tripo3d.com/a"})
          RejectTripo(()=>TripoModelUri(uri),"TRIPO_LINK");
        byte[] model=new byte[]{103,108,84,70,2,0,0,0,24,0,0,0,4,0,0,0,74,83,79,78,123,125,32,32};
        var dst=new MemoryStream();TripoGlb(new MemoryStream(model),dst);
        VerifyTripo(model.SequenceEqual(dst.ToArray()));
        RejectTripo(()=>TripoGlb(new MemoryStream(model.Take(21).ToArray()),new MemoryStream()),"TRIPO_GLB");
        model[0]=1;
        RejectTripo(()=>TripoGlb(new MemoryStream(model),new MemoryStream()),"TRIPO_GLB");
        Console.WriteLine("PASS task projection, expiry, error privacy, download URL and GLB length");
      }finally{
        foreach(var file in new[]{global,cn,source,glb})if(File.Exists(file))File.Delete(file);
        var vault=Path.GetDirectoryName(cn);
        if(Directory.Exists(vault))Directory.Delete(vault);
        Directory.Delete(folder);
      }
    }
  }
}

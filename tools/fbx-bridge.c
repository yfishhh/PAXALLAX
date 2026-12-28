// Binary bridge for the isolated model decoder. All ufbx pointers are internal
// to one WebAssembly instance. The worker copies data before advancing a record.
#include "ufbx/ufbx.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>
#define API(sym) __attribute__((export_name(#sym)))
#define MB (1024u*1024u)
static ufbx_scene *scene;
static ufbx_baked_anim *anim;
static ufbx_error error;
static union { uint32_t u[64]; float f[64]; } out;
#define U(i) out.u[i]
#define F(i) out.f[i]
static void string_at(int at, ufbx_string v) { U(at)=(uintptr_t)v.data; U(at+1)=v.length; }
static void mat_at(int at, ufbx_matrix m) {
  for(int i=0;i<16;i++) F(at+i)=i%4==3?(float)(i==15):(float)m.v[i/4*3+i%4];
}
API(buffer) void *buffer(unsigned size) {return malloc(size);}
API(record) void *record(void) {return &out;}
API(reason) void reason(void) {string_at(0,error.description);}
API(decode) int decode(void *ptr, unsigned size) {
  ufbx_load_opts opts={0};
  opts.file_format=UFBX_FILE_FORMAT_FBX;
  opts.clean_skin_weights=true;
  opts.generate_missing_normals=true;
  opts.normalize_normals=true;
  opts.use_blender_pbr_material=true;
  opts.node_depth_limit=256;
  opts.target_axes=ufbx_axes_right_handed_y_up;
  opts.target_unit_meters=1.0;
  opts.space_conversion=UFBX_SPACE_CONVERSION_ADJUST_TRANSFORMS;
  opts.inherit_mode_handling=UFBX_INHERIT_MODE_HANDLING_HELPER_NODES;
  opts.geometry_transform_handling=UFBX_GEOMETRY_TRANSFORM_HANDLING_HELPER_NODES;
  opts.temp_allocator.memory_limit=384*MB;
  opts.result_allocator.memory_limit=512*MB;
  scene=ufbx_load_memory(ptr,size,&opts,&error);
  free(ptr);
  if(!scene)return 0;
  U(0)=scene->nodes.count;
  U(1)=scene->anim_stacks.count;
  U(2)=scene->materials.count;
  U(3)=scene->textures.count;
  F(4)=scene->settings.frames_per_second;
  return 1;
}
static ufbx_skin_deformer *skin(ufbx_mesh *m) {
  return m && m->skin_deformers.count ? m->skin_deformers.data[0] : NULL;
}
API(node) void node(unsigned index) {
  ufbx_node *n=scene->nodes.data[index];
  ufbx_mesh *m=n->mesh;
  ufbx_skin_deformer *s=skin(m);
  ufbx_transform t=n->local_transform;
  string_at(0,n->name);
  U(2)=n->parent?n->parent->typed_id:UINT32_MAX;
  U(3)=n->bone!=NULL;
  U(4)=m?m->material_parts.count:0;
  U(5)=s?s->clusters.count:0;
  U(6)=s?s->max_weights_per_vertex:0;
  U(7)=m?m->num_triangles:0;
  for(int i=0;i<3;i++){
    F(8+i)=t.translation.v[i]; F(15+i)=t.scale.v[i];
  }
  for(int i=0;i<4;i++)F(11+i)=t.rotation.v[i];
  U(18)=m?m->blend_deformers.count:0;
  U(19)=m?m->skin_deformers.count:0;
  U(20)=s?s->num_dq_weights:0;
}
API(cluster) void cluster(unsigned node_id, unsigned index) {
  ufbx_skin_cluster *c=skin(scene->nodes.data[node_id]->mesh)->clusters.data[index];
  U(0)=c->bone_node?c->bone_node->typed_id:UINT32_MAX;
  mat_at(1,c->geometry_to_bone);
}
typedef struct {
  float p[3], n[3], uv[2], color[4];
  uint16_t joints[8];
  float weights[8];
} vertex;
static vertex *verts;
static uint32_t *indices;
API(part) int part(unsigned node_id,unsigned index){
  free(verts); verts=NULL;
  free(indices); indices=NULL;
  ufbx_node *n=scene->nodes.data[node_id];
  ufbx_mesh *mesh=n->mesh;
  ufbx_mesh_part *p=&mesh->material_parts.data[index];
  if(!p->num_triangles)return 0;
  if(p->num_triangles>2400000 || mesh->max_face_triangles>2400000)return -1;
  ufbx_skin_deformer *s=skin(mesh);
  size_t num_indices=p->num_triangles*3;
  verts=calloc(num_indices,sizeof(vertex));
  indices=malloc(num_indices*sizeof(uint32_t));
  size_t capacity=mesh->max_face_triangles*3;
  uint32_t *face=malloc(capacity*sizeof(uint32_t));
  if(!verts||!indices||!face){free(face);return -1;}
  size_t count=0;
  for(size_t f=0;f<p->face_indices.count;f++){
    uint32_t id=p->face_indices.data[f];
    size_t size=3*ufbx_triangulate_face(face,capacity,mesh,mesh->faces.data[id]);
    if(count+size>num_indices){free(face);return -1;}
    for(size_t v=0;v<size;v++){
      uint32_t vi=face[v];
      vertex *dst=verts+count++;
      ufbx_vec3 pos=ufbx_get_vertex_vec3(&mesh->vertex_position,vi);
      ufbx_vec3 normal=ufbx_get_vertex_vec3(&mesh->vertex_normal,vi);
      for(int j=0;j<3;j++){dst->p[j]=pos.v[j];dst->n[j]=normal.v[j];}
      if(mesh->vertex_uv.exists){
        ufbx_vec2 uv=ufbx_get_vertex_vec2(&mesh->vertex_uv,vi);
        dst->uv[0]=uv.x;dst->uv[1]=1.0-uv.y;
      }
      if(mesh->vertex_color.exists){
        ufbx_vec4 c=ufbx_get_vertex_vec4(&mesh->vertex_color,vi);
        for(int j=0;j<4;j++)dst->color[j]=c.v[j];
      }
      uint32_t vid=mesh->vertex_indices.data[vi];
      if(s && vid<s->vertices.count){
        ufbx_skin_vertex sv=s->vertices.data[vid];
        for(unsigned j=0;j<sv.num_weights&&j<8;j++){
          ufbx_skin_weight w=s->weights.data[sv.weight_begin+j];
          dst->joints[j]=(uint16_t)w.cluster_index;
          dst->weights[j]=(float)w.weight;
        }
      }
    }
  }
  free(face);
  if(!count)return 0;
  ufbx_vertex_stream stream={verts,count,sizeof(vertex)};
  ufbx_allocator_opts alloc={0}; alloc.memory_limit=256*MB;
  size_t unique=ufbx_generate_indices(&stream,1,indices,count,&alloc,&error);
  if(!unique)return -1;
  U(0)=unique;U(1)=count;
  U(2)=(uintptr_t)verts; U(3)=(uintptr_t)indices; U(4)=sizeof(vertex);
  ufbx_material *mat=index<n->materials.count?n->materials.data[index]:NULL;
  U(5)=mat?mat->typed_id:UINT32_MAX;
  U(6)=mesh->vertex_color.exists;
  return 1;
}
static unsigned image(ufbx_material_map m) {return m.texture?m.texture->typed_id:UINT32_MAX;}
API(material) void material(unsigned index){
  ufbx_material *m=scene->materials.data[index];
  ufbx_material_pbr_maps *p=&m->pbr;
  string_at(0,m->name);
  for(int i=0;i<3;i++){
    F(2+i)=p->base_color.has_value?(float)p->base_color.value_vec3.v[i]:1.0f;
    F(12+i)=p->emission_color.has_value?(float)p->emission_color.value_vec3.v[i]:0.0f;
  }
  F(5)=p->opacity.has_value?(float)p->opacity.value_real:1.0f;
  F(6)=p->roughness.has_value?(float)p->roughness.value_real:0.52f;
  F(7)=p->metalness.has_value?(float)p->metalness.value_real:0.0f;
  U(8)=image(p->base_color);U(9)=image(p->normal_map);
  U(10)=image(p->emission_color);U(11)=image(p->ambient_occlusion);
  F(15)=p->emission_factor.has_value?(float)p->emission_factor.value_real:1.0f;
}
API(texture) void texture(unsigned index){
  ufbx_texture *t=scene->textures.data[index];
  string_at(0,t->relative_filename.length?t->relative_filename:t->filename);
  U(2)=(uintptr_t)t->content.data;U(3)=t->content.size;
}
API(clip) int clip(unsigned index){
  if(anim){ufbx_free_baked_anim(anim);anim=NULL;}
  ufbx_anim_stack *a=scene->anim_stacks.data[index];
  ufbx_bake_opts opt={0};
  opt.trim_start_time=true;
  opt.resample_rate=60.0;opt.maximum_sample_rate=240.0;
  opt.max_keyframe_segments=120000;
  opt.temp_allocator.memory_limit=256*MB; opt.result_allocator.memory_limit=256*MB;
  anim=ufbx_bake_anim(scene,a->anim,&opt,&error);
  if(!anim)return 0;
  string_at(0,a->name); U(2)=anim->nodes.count;
  F(3)=anim->playback_duration; F(4)=anim->key_time_min; F(5)=anim->key_time_max;
  return 1;
}
API(channel) void channel(unsigned index,unsigned path){
  ufbx_baked_node *n=&anim->nodes.data[index];
  U(0)=n->typed_id;
  if(path==1){
    U(1)=n->rotation_keys.count; U(2)=(uintptr_t)n->rotation_keys.data; U(3)=sizeof(ufbx_baked_quat);
  }else{
    ufbx_baked_vec3_list l=path==0?n->translation_keys:n->scale_keys;
    U(1)=l.count; U(2)=(uintptr_t)l.data; U(3)=sizeof(ufbx_baked_vec3);
  }
}

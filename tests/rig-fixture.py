# Blender --background --factory-startup --disable-autoexec --python tests/rig-fixture.py -- output
# Independent reference skeleton, mesh and two clips. No external art or assets.
import bpy, math, os, sys, json, shutil
from mathutils import Vector, Matrix, Quaternion
from math import radians, cos, sin, pi
from pathlib import Path
out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
ctx=bpy.context
scene=ctx.scene
scene.render.fps=30
scene.frame_start=1
scene.frame_end=61
def mat(name, color, metal, rough):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    bsdf=m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*color,1)
    bsdf.inputs['Metallic'].default_value=metal
    bsdf.inputs['Roughness'].default_value=rough
    return m
white=mat('Ceramic',(.82,.835,.885),.18,.29)
black=mat('Carbon',(.024,.032,.052),.38,.34)
glass=mat('Obsidian',(.013,.026,.055),.45,.17)
gold=mat('Signal',(.99,.179,.052),.39,.21)
ice=mat('Ice',(.43,.79,1.0),.04,.2)
metal=mat('Alloy',(.285,.32,.396),.73,.27)
bones={}
def bone(name,parent,start,end):
    bones[name]=(parent,Vector(start),Vector(end))
bone('Hips',None,(0,0,1.0),(0,0,1.17))
bone('Spine','Hips',(0,0,1.17),(0,0,1.37))
bone('Chest','Spine',(0,0,1.37),(0,0,1.62))
bone('Neck','Chest',(0,0,1.62),(0,0,1.71))
bone('Head','Neck',(0,0,1.71),(0,0,2.04))
for side,s in [('L',1),('R',-1)]:
    def add(name,parent,a,b): bone(name+'.'+side,parent if parent in bones else parent+'.'+side, (a[0]*s,a[1],a[2]),(b[0]*s,b[1],b[2]))
    add('Shoulder','Chest',(.075,0,1.555),(.271,0,1.555))
    add('UpperArm','Shoulder',(.271,0,1.555),(.444,0,1.265))
    add('Forearm','UpperArm',(.444,0,1.265),(.571,-.038,.998))
    add('Hand','Forearm',(.571,-.038,.998),(.613,-.05,.859))
    add('Thumb','Hand',(.55,-.069,.966),(.544,-.126,.917))
    add('Thigh','Hips',(.132,0,1.02),(.16,-.029,.59))
    add('Shin','Thigh',(.16,-.029,.59),(.169,0,.151))
    add('Foot','Shin',(.169,0,.151),(.169,-.15,.072))
arm=bpy.data.armatures.new('Quartz rig')
rig=bpy.data.objects.new('Quartz',arm)
scene.collection.objects.link(rig)
ctx.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name,(parent,a,b) in bones.items():
    e=arm.edit_bones.new(name)
    e.head=a;e.tail=b
    if parent:e.parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
parts=[]
def shell(name,b,co,dims,material,bevel=.035,ball=False,rot=None,flex=None):
    if ball:bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12)
    else:bpy.ops.mesh.primitive_cube_add()
    ob=ctx.object
    ob.name=name
    ob.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if not ball and bevel:
        mod=ob.modifiers.new('Round','BEVEL');mod.width=bevel;mod.segments=4;mod.harden_normals=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.location=co
    if rot:
        ob.rotation_mode='QUATERNION';ob.rotation_quaternion=rot
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    ob.data.materials.append(material)
    for p in ob.data.polygons:p.use_smooth=ball
    vgroup=ob.vertex_groups.new(name=b)
    if flex:
        other=ob.vertex_groups.new(name=flex)
        for vert in ob.data.vertices:
            w=max(0,min(1,(vert.co.z-1.155)/.215))
            vgroup.add([vert.index],1-w,'REPLACE');other.add([vert.index],w,'REPLACE')
    else:vgroup.add([v.index for v in ob.data.vertices],1,'REPLACE')
    parts.append(ob)
def joint(b,p,size,c=black):
    shell('Articulation',b,p,(size,)*3,c,ball=True)
def limb(b,width,depth,c,t=.5,length=.82,shift=(0,0,0),bevel=.048):
    _,a,z=bones[b]; d=z-a
    shell('Panel',b,a.lerp(z,t)+Vector(shift),(width,depth,d.length*length),c,bevel=bevel,rot=d.to_track_quat('Z','Y'))
shell('Hip','Hips',(0,0,1.069),(.403,.275,.226),white,.082)
shell('Belt','Hips',(0,-.003,1.116),(.41,.276,.058),black,.022)
shell('Core','Hips',(0,-.15,1.116),(.124,.026,.053),gold,.012)
shell('Flexible spine','Spine',(0,0,1.251),(.305,.229,.29),black,.072,flex='Chest')
for h in [1.203,1.257,1.311]:shell('Rib','Spine',(0,-.006,h),(.32,.229,.023),metal,.01,flex='Chest')
shell('Chest','Chest',(0,0,1.474),(.482,.306,.29),white,.095)
shell('Insignia','Chest',(0,-.153,1.501),(.148,.023,.052),black,.011)
shell('Insignia','Chest',(-.031,-.164,1.501),(.057,.011,.025),gold,.005)
shell('Collar','Neck',(0,0,1.652),(.194,.195,.147),metal,.044)
shell('Helmet','Head',(0,-.013,1.89),(.46,.41,.404),white,.142)
shell('Visor','Head',(0,-.145,1.888),(.451,.193,.241),glass,.092)
for suffix,s in [('.L',1),('.R',-1)]:
    shell('Eye','Head',(.089*s,-.242,1.89),(.044,.017,.086),ice,.008)
    shell('Ear','Head',(.231*s,-.004,1.884),(.063,.179,.177),gold,.03)
    shell('Ear pad','Head',(.262*s,-.004,1.884),(.018,.106,.106),black,.008)
    for name,size in [('UpperArm',.16),('Forearm',.137),('Hand',.095),('Thigh',.159),('Shin',.157),('Foot',.139)]:
        b=name+suffix
        joint(b,bones[b][1],size)
    limb('UpperArm'+suffix,.154,.156,white,.516,.696)
    limb('UpperArm'+suffix,.216,.224,white,.127,.471)
    limb('UpperArm'+suffix,.161,.177,gold,.553,.097,bevel=.01)
    limb('Forearm'+suffix,.148,.155,white,.5,.76)
    limb('Forearm'+suffix,.15,.157,metal,.36,.123,bevel=.013)
    limb('Hand'+suffix,.105,.122,black,.487,1.03,bevel=.033)
    limb('Hand'+suffix,.109,.112,white,.346,.457,shift=(s*.009,.007,.0),bevel=.018)
    limb('Thumb'+suffix,.044,.047,black,bevel=.016)
    limb('Thigh'+suffix,.18,.202,white,.5,.76)
    limb('Thigh'+suffix,.181,.204,black,.681,.113,bevel=.021)
    limb('Shin'+suffix,.167,.184,white,.508,.805)
    limb('Shin'+suffix,.169,.186,gold,.718,.071,bevel=.013)
    shell('Knee','Shin'+suffix,(.16*s,-.103,.583),(.132,.067,.143),metal,.033)
    shell('Boot','Foot'+suffix,(.169*s,-.07,.104),(.193,.327,.16),white,.056)
    shell('Sole','Foot'+suffix,(.169*s,-.069,.029),(.198,.331,.058),black,.023)
bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
ctx.view_layer.objects.active=parts[0]
bpy.ops.object.join()
mesh=ctx.object;mesh.name='Quartz Shell'
mesh.parent=rig
mod=mesh.modifiers.new('Bind','ARMATURE');mod.object=rig
mesh.select_set(False); rig.select_set(True)
ctx.view_layer.objects.active=rig
def spin(b,angles):
    pb=rig.pose.bones[b]
    mat=arm.bones[b].matrix_local.to_quaternion()
    q=Quaternion()
    for axis,angle in zip(((1,0,0),(0,1,0),(0,0,1)),angles): q=Quaternion(axis,radians(angle)) @ q
    pb.rotation_mode='QUATERNION'
    pb.rotation_quaternion=mat.inverted() @ q @ mat
rig.animation_data_create()
reference={}
for act in ['Greeting','Groove']:
    action=bpy.data.actions.new(act)
    action.use_fake_user=True
    rig.animation_data.action=action
    for frame in range(1,62,5):
        scene.frame_set(frame)
        t=(frame-1)/60; wave=sin(pi*t)**2; beat=sin(2*pi*t)
        for pb in rig.pose.bones:
            pb.rotation_mode='QUATERNION';pb.rotation_quaternion=Quaternion()
            pb.location=(0,0,0)
        hip=rig.pose.bones['Hips']
        if act=='Greeting':
            spin('UpperArm.L',(7*wave,-69*wave,0))
            spin('Forearm.L',(10*wave,(-71+32*sin(6*pi*t))*wave,0))
            spin('Hand.L',(0,-beat*25,0))
            spin('Spine',(0,-7*wave,0));spin('Head',(7*beat,13*wave,-14*wave))
            spin('UpperArm.R',(5*wave,9*wave,0))
        else:
            hip.location=arm.bones['Hips'].matrix_local.to_quaternion().inverted()@Vector((.065*beat,0,-.051*abs(beat)))
            spin('Spine',(5*wave,12*beat,15*beat))
            spin('Head',(-6*beat,-18*beat,-19*beat))
            for side,s in [('.L',1),('.R',-1)]:
                spin('UpperArm'+side,(-21*beat*s,-36*s-26*beat,0))
                spin('Forearm'+side,(-35*wave,-27*s-22*beat,0))
                spin('Thigh'+side,(21*beat*s,4*beat,0))
                spin('Shin'+side,(-25*abs(beat),-4*beat,0))
                spin('Foot'+side,(20*abs(beat)-21*beat*s,0,0))
        for pb in rig.pose.bones:
            pb.keyframe_insert('rotation_quaternion',frame=frame)
        hip.keyframe_insert('location',frame=frame)
    reference[act]=[]
    for f in [0,5,10,15,20,25,30,35,40,45,50,55,60]:
        scene.frame_set(f+1)
        deps=ctx.evaluated_depsgraph_get()
        verts=mesh.evaluated_get(deps).data.vertices
        pos=[list(v.co) for v in verts]
        reference[act].append(dict(frame=f,bones={b.name:list(b.head) for b in rig.pose.bones},bounds=[[func(v[i] for v in pos) for i in range(3)] for func in [min,max]]))
rig.animation_data.action=None
scene.frame_set(1)
(out/'reference.json').write_text(json.dumps(reference),encoding='utf8')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'Quartz.blend'))
bpy.ops.export_scene.gltf(filepath=str(out/'Quartz.glb'),export_format='GLB',export_skins=True,export_animations=True,export_yup=True,export_animation_mode='ACTIONS',export_force_sampling=True,export_frame_range=True)
bpy.ops.export_scene.fbx(filepath=str(out/'Quartz.fbx'),object_types={'MESH','ARMATURE'},add_leaf_bones=False,apply_unit_scale=True,bake_anim=True,bake_anim_use_all_actions=True,bake_anim_use_nla_strips=False,bake_anim_simplify_factor=0,bake_anim_step=1.0,axis_up='Y',axis_forward='-Z',path_mode='COPY',embed_textures=True)
shutil.copy2(out/'Quartz.blend',out/'proof.blend')
bpy.ops.wm.open_mainfile(filepath=str(out/'proof.blend'),load_ui=False,use_scripts=False)
assert len(bpy.data.objects['Quartz'].pose.bones)==21
assert {'Greeting','Groove'}.issubset({a.name for a in bpy.data.actions})
for ext in ['.glb','.fbx']:
    path=out/('Quartz'+ext)
    assert path.stat().st_size>12000
    print('PASS',path,path.stat().st_size)

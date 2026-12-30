"""GLB to FBX with textures inside, one take per animation.  usage: fbx.py <in.glb> <out.fbx> …"""
import bpy,sys
for src,dst in zip(sys.argv[1::2],sys.argv[2::2]):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps=30; bpy.ops.import_scene.gltf(filepath=src)
    for o in [o for o in bpy.data.objects if o.type=='MESH' and not o.find_armature()]: bpy.data.objects.remove(o)
    ends=[a.frame_range[1] for a in bpy.data.actions]; bpy.context.scene.frame_end=int(max(ends,default=1))
    bpy.ops.export_scene.fbx(filepath=dst,object_types={'ARMATURE','MESH','EMPTY'},add_leaf_bones=False,path_mode='COPY',embed_textures=True,bake_anim=True,bake_anim_use_nla_strips=False,bake_anim_use_all_actions=True,bake_anim_force_startend_keying=False,bake_anim_simplify_factor=.5,mesh_smooth_type='OFF',apply_scale_options='FBX_SCALE_ALL'); print('FBX',dst.split('/')[-1],len(ends),'takes',flush=True)

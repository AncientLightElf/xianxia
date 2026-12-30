"""GLB to FBX with textures inside (and beside it in Textures/, for engines that want the packed ORM map), one take per animation.  usage: fbx.py <in.glb> <out.fbx> …"""
import bpy,os,sys
for src,dst in zip(sys.argv[1::2],sys.argv[2::2]):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps=30; bpy.ops.import_scene.gltf(filepath=src)
    for o in [o for o in bpy.data.objects if o.type=='MESH' and not o.find_armature()]: bpy.data.objects.remove(o)
    folder=os.path.join(os.path.dirname(os.path.abspath(dst)),'Textures'); os.makedirs(folder,exist_ok=True)
    for im in bpy.data.images:                       # importers go by the file extension
        if not im.packed_file: continue
        path=os.path.join(folder,im.name.split('.')[0]+{'JPEG':'.jpg','PNG':'.png'}[im.file_format]); open(path,'wb').write(im.packed_file.data); im.unpack(method='REMOVE'); im.filepath=path; im.reload()
    for m in bpy.data.materials:                     # cut-outs stay in the texture's alpha; as an FBX transparency map importers disagree on what they mean
        t=m.node_tree; skin=next(n for n in t.nodes if n.type=='BSDF_PRINCIPLED'); skin.inputs['Alpha'].default_value=1
        for l in [l for l in t.links if l.to_node==skin and l.to_socket.name=='Alpha']: t.links.remove(l)
    ends=[a.frame_range[1] for a in bpy.data.actions]; bpy.context.scene.frame_end=int(max(ends,default=1))
    bpy.ops.export_scene.fbx(filepath=dst,object_types={'ARMATURE','MESH','EMPTY'},add_leaf_bones=False,path_mode='COPY',embed_textures=True,bake_anim=True,bake_anim_use_nla_strips=False,bake_anim_use_all_actions=True,bake_anim_force_startend_keying=False,bake_anim_simplify_factor=.5,mesh_smooth_type='OFF',apply_scale_options='FBX_SCALE_ALL'); print('FBX',dst.split('/')[-1],len(ends),'takes',flush=True)

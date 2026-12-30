import bpy,os,sys,numpy as np,fast_simplification as fs
S='./'
def finish(hi,p,f,name,size,nsize,ext,margin=4):
    me=bpy.data.meshes.new('lo'); me.from_pydata(p.tolist(),[],f.tolist()); me.polygons.foreach_set('use_smooth',np.ones(len(f),bool)); lo=bpy.data.objects.new('lo',me); bpy.context.scene.collection.objects.link(lo)
    for o in bpy.context.selected_objects: o.select_set(False)
    bpy.context.view_layer.objects.active=lo; lo.select_set(True); bpy.ops.object.shade_smooth_by_angle(angle=.7)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.2,island_margin=.0008); bpy.ops.object.mode_set(mode='OBJECT')
    ml=bpy.data.materials.new('lo'); ml.use_nodes=True; nd=ml.node_tree.nodes.new('ShaderNodeTexImage'); me.materials.append(ml); ml.node_tree.nodes.active=nd
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.render.threads_mode='FIXED'; s.render.threads=2; b=s.render.bake; b.use_selected_to_active=True; b.cage_extrusion=ext; b.max_ray_distance=ext*2.2; b.margin=margin
    hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active=lo
    def bake(kind,suf,z,cs,spp,**k):
        s.cycles.samples=spp; im=bpy.data.images.new(name+suf,z,z); im.colorspace_settings.name=cs; nd.image=im; bpy.ops.object.bake(type=kind,**k); im.filepath_raw=S+'bout/'+name+suf+'.png'; im.file_format='PNG'; im.save()
    bake('DIFFUSE','_c',size,'sRGB',4,pass_filter={'COLOR'})
    if nsize: bake('NORMAL','_n',nsize,'Non-Color',4)
    if nsize: bake('AO','_a',nsize//2,'Non-Color',16)
    me.calc_loop_triangles(); T=np.empty(len(me.loop_triangles)*3,'i'); me.loop_triangles.foreach_get('loops',T); vi=np.empty(len(me.loops),'i'); me.loops.foreach_get('vertex_index',vi); L=np.empty(len(me.loops)*2,'f'); me.uv_layers[0].data.foreach_get('uv',L); L=L.reshape(-1,2)
    N=np.empty(len(me.loops)*3,'f'); me.corner_normals.foreach_get('vector',N); N=N.reshape(-1,3); y=lambda a: np.stack([a[:,0],a[:,2],-a[:,1]],1)
    key=np.c_[vi,np.round(L*16384),np.round(N*6)].astype(int); _,a,i=np.unique(key,axis=0,return_index=True,return_inverse=True); i=i.ravel(); q=y(p[vi[a]]); 
    parts=[('p',q.astype('<f4')),('n',y(N[a]).astype('<f4')),('uv',np.c_[L[a][:,0],1-L[a][:,1]].astype('<f4')),('f',i[T].astype('<u4'))]; import json; head=[];blob=b''
    for k,v in parts: r=v.tobytes(); head.append((k,len(blob),len(r))); blob+=r
    open(S+'bout/'+name+'.bin','wb').write(blob); json.dump(head,open(S+'bout/'+name+'.head.json','w')); print('DONE',name,len(f),len(a),q.min(0),q.max(0),flush=True)
def hall():
    bpy.ops.wm.open_mainfile(filepath=os.environ['HALL_SRC'],load_ui=False,use_scripts=False)
    dg=bpy.context.evaluated_depsgraph_get(); P=[];F=[];n=0; objs=[o for o in bpy.data.objects if o.type=='MESH' and o.name!='Plane']
    for o in list(bpy.data.objects): o.select_set(False)
    for o in objs:
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg); me.calc_loop_triangles(); v=np.empty(len(me.vertices)*3,'f'); me.vertices.foreach_get('co',v); w=np.array(o.matrix_world); v=v.reshape(-1,3)@w[:3,:3].T+w[:3,3]; t=np.empty(len(me.loop_triangles)*3,'i'); me.loop_triangles.foreach_get('vertices',t); t=t.reshape(-1,3)
        if np.linalg.det(w[:3,:3])<0: t=t[:,::-1]
        beast=o.name.startswith('qi_feng'); k=len(t); target=2600 if beast else None
        q,g=np.unique(np.round(v,5),axis=0,return_inverse=True); g=g.ravel()[t]; g=g[(g[:,0]!=g[:,1])&(g[:,1]!=g[:,2])&(g[:,0]!=g[:,2])]
        if beast: q,g=fs.simplify(q.astype('f'),g.astype('i'),target_count=1100,agg=7)
        elif k>40000: q,g=fs.simplify(q.astype('f'),g.astype('i'),target_count=1800,agg=7)
        elif k>900 and 'Cube.017' in o.name: q,g=fs.simplify(q.astype('f'),g.astype('i'),target_count=150,agg=7)
        elif k>500 and 'HZ' not in o.name and 'plaster' not in o.name: q,g=fs.simplify(q.astype('f'),g.astype('i'),target_count=int(max(180,k*.2)),agg=7)
        print('PER',o.name[:40],k,len(g)) if len(g)>300 else None; P.append(q.astype('d'));F.append(g+n);n+=len(q)
        o.data=me; o.modifiers.clear()
    for o in objs: o.hide_render=False; o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    for u in objs:                                # joining keeps the active uv name in step
        if u.data.uv_layers: u.data.uv_layers.active.name='UV' 
    bpy.ops.object.join(); hi=bpy.context.view_layer.objects.active
    p=np.concatenate(P); f=np.concatenate(F); print('TRI',len(f),p.min(0),p.max(0),flush=True); finish(hi,p,f,'hall',2048,1024,.03)
def pavilion(part):
    bpy.ops.wm.read_factory_settings(use_empty=True); d=np.load(S+'pav.npz'); V,T,F,FT=d['v'].astype('d'),d['t'],d['f'],d['ft']; c=V[F].mean(1)
    import cv2; im=cv2.imread(os.environ['LANGYA_SRC']+'/20250502_001_RC_LOD0_u0_v0_diffuse.png'); sm=cv2.resize(im,(1024,1024),interpolation=cv2.INTER_AREA).astype('f'); uv=T[FT].mean(1); col=sm[((1-uv[:,1]%1)*1023).astype(int),(uv[:,0]%1*1023).astype(int)]
    green=(col[:,1]>col[:,2]*1.04)&(col[:,1]>col[:,0]*1.22)
    x,y,z=c.T; keep=(z>-99)&(z<123)&(x>-77)&(x<34)&(y>57.4)
    keep|=(x>-93)&(x<=-77)&(z>-74)&(z<-45)&(y>57.4)
    keep&=~((x<-70)&(z>-45)&(z<27)); keep&=~((x>12)&(z>-40)&(z<-6)); keep&=~((x>29)&(z>-6)&(z<44)); keep&=~((z>113)&(x>9.5)); keep&=~((x<-77)&(z>25)); keep&=~((x>12)&(y>86)&(z>-6)&(z<44)&(x>25))
    keep&=~green
    # drop small floating leftovers
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    F=F[keep];FT=FT[keep];c=c[keep]; q=np.unique(np.round(V,4),axis=0,return_inverse=True)[1].ravel(); G=q[F]; n=q.max()+1; e=np.r_[G[:,[0,1]],G[:,[1,2]]]; lab=connected_components(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(n,n)),directed=False)[1][G[:,0]]; cnt=np.bincount(lab); big=cnt[lab]>1500; F=F[big];FT=FT[big];c=c[big]
    tower=(c[:,2]>33)&(c[:,0]>-62)&(c[:,1]>82.5); m=tower if part=='tower' else ~tower; Fp,Tp=F[m],FT[m]
    # local frame: metres, origin at the plaza centre, tower to -Z so the entrance faces +Z
    k=.5; L=np.stack([-(V[:,0]+20)*k,(V[:,1]-59.3)*k,-(V[:,2]-10)*k],1); B=np.stack([L[:,0],-L[:,2],L[:,1]],1)
    u,i=np.unique(Fp,return_inverse=True); me=bpy.data.meshes.new('hi'); me.from_pydata(B[u].tolist(),[],i.reshape(-1,3).tolist()); me.uv_layers.new(name='UV').data.foreach_set('uv',T[Tp].astype('f').ravel()); hi=bpy.data.objects.new('hi',me); bpy.context.scene.collection.objects.link(hi)
    mt=bpy.data.materials.new('h'); mt.use_nodes=True; tx=mt.node_tree.nodes.new('ShaderNodeTexImage'); tx.image=bpy.data.images.load(os.environ['LANGYA_SRC']+'/20250502_001_RC_LOD0_u0_v0_diffuse.png'); mt.node_tree.links.new(tx.outputs[0],[a for a in mt.node_tree.nodes if a.type=='BSDF_PRINCIPLED'][0].inputs['Base Color']); me.materials.append(mt)
    w,inv=np.unique(np.round(B[u],4),axis=0,return_inverse=True); g=inv.ravel()[i.reshape(-1,3)]; g=g[(g[:,0]!=g[:,1])&(g[:,1]!=g[:,2])&(g[:,0]!=g[:,2])]; p,f=fs.simplify(w.astype('f'),g.astype('i'),target_count=30000 if part=='tower' else 13000,agg=5); print('PAV',part,len(Fp),len(f),flush=True)
    finish(hi,p.astype('d'),f,'langya-'+part,2048,0,.12)
a=sys.argv[1]; hall() if a=='hall' else pavilion(a)

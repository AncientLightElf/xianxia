import bpy,sys,xatlas,numpy as np,fast_simplification as fs
from paint import colour; from specs import SPECS,FACES,hexc,ss
from prep import weld; from detail import detail
OUT='out/'
METAL=dict(steel=(.34,.85),gold=(.38,.8),grip=(.5,.45),plate=(.5,.4),hair=(.55,0),jade=(.25,0),skin=(.62,0),leather=(.6,.05),boot=(.6,0),scale=(.5,.1),shell=(.45,0),horn=(.5,0),claw=(.4,0),armor=(.46,.75),iron=(.52,.8),bronze=(.46,.8),mirror=(.06,1),band=(.7,.05),face=(.62,0),boot2=(.6,0),rope=(.85,0),hoof=(.45,0),silver=(.42,.75),ice=(.18,.05),strap=(.6,.1),mane=(.72,0),wing=(.68,0),belly=(.42,0),beak=(.38,.05),antler=(.62,0),stele=(.85,0),ivory=(.35,0),leg=(.48,.05))
def run(n,TRI,SIZE):
    d=np.load(n+'.npz'); p,f=d['p'].astype('d'),d['f']; c,lab=colour(n,SPECS[n],d); np.savez('col_'+n+'.npz',c=c.astype('f'),lab=lab.astype('U12'))
    z=lambda a: np.stack([a[:,0],-a[:,2],a[:,1]],1)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    def mesh(name,p,f):
        me=bpy.data.meshes.new(name); me.from_pydata(p.tolist(),[],f.tolist()); me.polygons.foreach_set('use_smooth',np.ones(len(f),bool)); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o); return o
    hi=mesh('hi',z(p),f); a=hi.data.color_attributes.new('C','FLOAT_COLOR','POINT'); lin=np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4); a.data.foreach_set('color',np.c_[lin,np.ones(len(c))].astype('f').ravel())
    src=p
    if n in RIGGED:                       # magnify the face while simplifying so it keeps most of its triangles
        hx,hy=RIGGED[n]; near=(abs(p[:,0]-hx)<.03)&(abs(p[:,1]-hy+.01)<.03); C=np.array([hx,hy-.012,p[near,2].max()-.02]); R_=.12
        def lens(v,k): d_=v-C; r=np.linalg.norm(d_,axis=1); m=np.where(r<R_,(np.maximum(r,1e-6)/R_)**(k-1),1); return C+d_*m[:,None]
        src=lens(p,.38)
    focus=SPECS[n].get('spots')
    if focus:                             # beasts keep dense triangles around eyes and muzzle
        from paint import proj
        at=[]
        for _,a,x,y,*_r in focus: u,z_=proj(p,a); k=np.nonzero(np.hypot(u-x,p[:,1]-y)<.006)[0]; at.append(p[k[np.argmax(z_[k])]])
        C=np.mean(at,0); R_=.15*(1 if n!='myth_storm' else .8)
        def lens(v,k): d_=v-C; r=np.linalg.norm(d_,axis=1); return C+d_*np.where(r<R_,(np.maximum(r,1e-6)/R_)**(k-1),1)[:,None]
        src=lens(p,.55)
    q,g=fs.simplify(src.astype('f'),f.astype('i'),target_count=TRI,agg=3); q=q.astype('d')
    if n in RIGGED: q=lens(q,1/.38)
    elif focus: q=lens(q,1/.55)
    if 'p0' in d: q,g=d['p0'].astype('d'),d['f0']
    q,g=weld(q,g); lo=mesh('lo',z(q),g); bpy.context.view_layer.objects.active=lo; lo.select_set(True)
    me=lo.data; at_=xatlas.Atlas(); at_.add_mesh(q.astype('f'),g.astype('u4')); co=xatlas.ChartOptions(); co.max_cost=8; co.normal_deviation_weight=.6; co.normal_seam_weight=1; po=xatlas.PackOptions(); po.resolution=SIZE; po.padding=4; po.bilinear=True; at_.generate(co,po); _,ti,tuv=at_[0]
    me.uv_layers.new(name='u').data.foreach_set('uv',tuv[ti.ravel()].astype('f').ravel())
    if n in RIGGED:                       # faces get about three times the texels
        from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components; from scipy.spatial import cKDTree
        uv=me.uv_layers[0]; L=np.empty(len(me.loops)*2,'f'); uv.data.foreach_get('uv',L); L=L.reshape(-1,2); vi=np.empty(len(me.loops),'i'); me.loops.foreach_get('vertex_index',vi); V=q[vi]; hx,hy=RIGGED[n]
        node=np.unique(np.c_[vi,np.round(L*8192).astype(int)],axis=0,return_inverse=True)[1].ravel(); tri=node.reshape(-1,3); N_=node.max()+1; isl=connected_components(coo_matrix((np.ones(2*len(tri)),(np.r_[tri[:,0],tri[:,1]],np.r_[tri[:,1],tri[:,2]])),(N_,N_)),directed=False)[1][node]
        skin=(lab[cKDTree(p).query(V)[1]]=='skin')&(abs(V[:,0]-hx)<.045)&(V[:,1]>hy-.05)&(V[:,1]<hy+.05); share=np.bincount(isl,skin)/np.bincount(isl); L[share[isl]>.5]*=2.6; uv.data.foreach_set('uv',L.ravel())
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.0015,rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    orm=np.zeros((len(c),4),'f'); orm[:]=(1,.78,0,1)
    for l,(r_,m_) in METAL.items(): orm[lab==l]=(1,r_,m_,1)
    a=hi.data.color_attributes.new('M','FLOAT_COLOR','POINT'); a.data.foreach_set('color',orm.ravel())
    mh=bpy.data.materials.new('h'); mh.use_nodes=True; t=mh.node_tree; t.nodes.clear(); at=t.nodes.new('ShaderNodeVertexColor'); at.layer_name='C'; e=t.nodes.new('ShaderNodeEmission'); o=t.nodes.new('ShaderNodeOutputMaterial'); ao=t.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value=.09; ao.samples=6; mp=t.nodes.new('ShaderNodeMapRange'); mp.inputs['To Min'].default_value=.88; mp.inputs['From Max'].default_value=.85; sc_=t.nodes.new('ShaderNodeVectorMath'); sc_.operation='SCALE'
    t.links.new(ao.outputs['AO'],mp.inputs['Value']); t.links.new(at.outputs[0],sc_.inputs[0]); t.links.new(mp.outputs[0],sc_.inputs['Scale']); t.links.new(sc_.outputs[0],e.inputs[0]); t.links.new(e.outputs[0],o.inputs[0]); hi.data.materials.append(mh)
    ml=bpy.data.materials.new('lo'); ml.use_nodes=True; t=ml.node_tree; nd=t.nodes.new('ShaderNodeTexImage'); lo.data.materials.append(ml); t.nodes.active=nd
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=12; s.cycles.device='CPU'; s.render.threads_mode='FIXED'; s.render.threads=1; bk=s.render.bake; bk.use_selected_to_active=True; bk.cage_extrusion=.008; bk.max_ray_distance=.02; bk.margin=6; bk.margin_type='EXTEND'
    hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active=lo
    def bake(kind,name,size,cs,spp):
        s.cycles.samples=spp; im=bpy.data.images.new(name,size,size); im.colorspace_settings.name=cs; nd.image=im; bpy.ops.object.bake(type=kind); im.filepath_raw=OUT+name+'.png'; im.file_format='PNG'; im.save()
    bake('EMIT',n+'_c',SIZE,'sRGB',6); bake('NORMAL',n+'_n',min(SIZE,1024) if n in RIGGED else SIZE,'Non-Color',4)
    at.layer_name='M'; th=hi.data.materials[0].node_tree; th.links.new(at.outputs[0],e.inputs[0]); bake('EMIT',n+'_m',512,'Non-Color',2); th.links.new(ao.outputs['AO'],e.inputs[0]); bake('EMIT',n+'_o',512,'Non-Color',16)
    import cv2; M_=cv2.imread(OUT+n+'_m.png'); M_[...,2]=np.clip(cv2.imread(OUT+n+'_o.png')[...,2]*1.15,0,255); cv2.imwrite(OUT+n+'_m.png',M_)   # occlusion belongs in its own channel, not in the albedo
    P=posmap(nd,hi,e,s,SIZE,OUT); np.save(OUT+'raw/'+n+'_P.npy',P.astype('f'))
    import shutil
    for k in 'cnm': shutil.copy(OUT+n+'_'+k+'.png',OUT+'raw/'+n+'_'+k+'.png')
    finish(n,p,f,d,lab,P,SIZE)
    me.calc_loop_triangles(); T=np.empty(len(me.loop_triangles)*3,'i'); me.loop_triangles.foreach_get('loops',T); vi=np.empty(len(me.loops),'i'); me.loops.foreach_get('vertex_index',vi); L=np.empty(len(me.loops)*2,'f'); me.uv_layers[0].data.foreach_get('uv',L); L=L.reshape(-1,2); N=np.empty(len(me.vertices)*3,'f'); me.vertices.foreach_get('normal',N); N=N.reshape(-1,3); N=np.stack([N[:,0],N[:,2],-N[:,1]],1)
    key=np.c_[vi,np.round(L*8192).astype(int)]; _,a,i=np.unique(key,axis=0,return_index=True,return_inverse=True); i=i.ravel()
    np.savez(OUT+n+'.npz',p=q[vi[a]].astype('f'),n=N[vi[a]],uv=np.c_[L[a][:,0],1-L[a][:,1]].astype('f'),f=i[T].reshape(-1,3).astype('i')); print('BAKED',n,len(g),len(a),flush=True)
def finish(n,p,f,d,lab,P,SIZE):
    import os
    if 'glow' not in SPECS[n] and os.path.exists(OUT+n+'_e.png'): os.remove(OUT+n+'_e.png')
    if 'texture' in SPECS[n]: detail(n,p,f,d['n'],d['cav'],lab,P,SIZE,OUT)
    if n in FACES: facepaint(n,P)
    fill(n,P,SPECS[n])
def refinish(n):                          # texel detail again over the stored bake
    import shutil; d=np.load(n+'.npz'); lab=np.load('col_'+n+'.npz')['lab']; P=np.load(OUT+'raw/'+n+'_P.npy')
    for k in 'cnm': shutil.copy(OUT+'raw/'+n+'_'+k+'.png',OUT+n+'_'+k+'.png')
    finish(n,d['p'].astype('d'),d['f'],d,lab,P,P.shape[0]); print('FINISHED',n,flush=True)
def fill(n,P,spec):
    # colours run on past the islands so distant mip levels never pick up the empty background
    import cv2,os; from scipy.ndimage import distance_transform_edt
    for k in 'cnme':
        f=OUT+n+'_'+k+'.png'
        if k=='e' and 'glow' not in spec or not os.path.exists(f): continue
        A=cv2.imread(f); s=A.shape[0]; ok=cv2.resize((np.abs(P).max(2)>1e-6).astype('f'),(s,s),interpolation=cv2.INTER_AREA)>.99; i=distance_transform_edt(~ok,return_distances=False,return_indices=True); cv2.imwrite(f,A[i[0],i[1]])
def posmap(nd,hi,e,s,size,out):
    t=hi.data.materials[0].node_tree; g=t.nodes.new('ShaderNodeNewGeometry'); t.links.new(g.outputs['Position'],e.inputs[0]); s.cycles.samples=1
    im=bpy.data.images.new('pos',size,size,float_buffer=True); im.colorspace_settings.name='Non-Color'; nd.image=im; bpy.ops.object.bake(type='EMIT'); P=np.empty(size*size*4,'f'); im.pixels.foreach_get(P); P=P.reshape(size,size,4)[::-1]
    return np.stack([P[...,0],P[...,2],-P[...,1]],-1)
def facepaint(n,P):
    import cv2
    x,y,z=P[...,0],P[...,1],P[...,2]; F=FACES[n]; f=OUT+n+'_c.png'; A=cv2.imread(f).astype('d')[...,::-1]/255; hx,hy=RIGGED[n]
    skin=(A[...,0]>A[...,2]*1.12)&(A[...,0]>.25)&(abs(x-hx)<.05)&(abs(y-hy)<.06)&(z>.03)
    def mix(k,c): 
        k=(np.clip(k,0,1)*skin)[...,None]; A[:]=A*(1-k)+c*k
    c,yy,w,h=F['lips']; mix(.62*ss(1.15,.75,np.hypot((x-c)/w,(y-yy)/h)),hexc(F['lip'])); mix(.55*ss(1,.3,abs(y-yy)/.0005)*(abs(x-c)<w*.9),hexc('#4a221e'))
    mix(.16*ss(1.2,.2,np.hypot((x-hx-.02)/.016,(y-yy-.018)/.012)),hexc('#c8705c')); mix(.16*ss(1.2,.2,np.hypot((x-hx+.02)/.016,(y-yy-.018)/.012)),hexc('#c8705c'))
    for b in F['brows']:
        d=np.full(x.shape,9.)
        for (x0,y0),(x1,y1) in zip(b,b[1:]): u=np.clip(((x-x0)*(x1-x0)+(y-y0)*(y1-y0))/((x1-x0)**2+(y1-y0)**2),0,1); d=np.minimum(d,np.hypot(x-x0-u*(x1-x0),y-y0-u*(y1-y0)))
        mix(.85*ss(1.35,.6,d/F['bw']),hexc(F['brow']))
    for cx,cy,w,h,_,ix in F['eyes']:
        u=(x-cx)/w; v=(y-cy)/h; lens=abs(v)+u*u; mix(.42*ss(1.9,1.0,np.hypot(u*.85,(v+.1)/1.7)),hexc('#7a5044')); mix(ss(1.12,.92,lens),hexc('#e9e2da'))
        r=np.hypot(x-ix,y-cy-.0002); inside=ss(1.12,.92,lens); mix(inside*ss(1.08,.92,r/F['iris']),hexc(F['tone'])); mix(inside*ss(1.1,.8,r/(F['iris']*.45)),hexc('#0c0808')); mix(inside*ss(1.2,.6,np.hypot(x-ix+.0007,y-cy-.0010)/.00055),hexc('#ffffff'))
        lid=abs(y-(cy+h*(1-u*u))); mix(.92*ss(1.3,.5,lid/.00065)*(abs(u)<1.05),hexc('#1a1214')); lid=abs(y-(cy-h*(1-u*u))); mix(.4*ss(1.3,.5,lid/.0004)*(abs(u)<.95),hexc('#3a2420'))
    cv2.imwrite(f,np.clip(A[...,::-1]*255,0,255).astype('u1'))
RIGGED={'qinglan_concept':(0,.89),'oath_4':(.02,.88),'wb_shadow_sword_lord':(.01,.88),'wb_rogue_swordmaster':(.03,.86)}
if __name__=='__main__':
    for s in sys.argv[1:]:
        if ':' in s: n,t,z=s.split(':'); run(n,int(t),int(z))
        else: refinish(s)

import bpy,os,sys,numpy as np,fast_simplification as fs,glob
from scipy.sparse import coo_matrix
M=os.environ['CLAY_SRC']  # the models/ folder of xiuxian-clay-models
def weld(p,f,e=40000):
    q=np.round(p*e).astype(np.int64); _,a,i=np.unique(q,axis=0,return_index=True,return_inverse=True); i=i.ravel(); f=i[f]; f=f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2])]; return p[a],f
def normals(p,f):
    n=np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]]); N=np.zeros_like(p); [np.add.at(N,f[:,k],n) for k in range(3)]; return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
def cavity(p,f):
    e=np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]); n=len(p); A=coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr(); A.data[:]=1; d=np.maximum(np.asarray(A.sum(1)).ravel(),1)[:,None]
    N=normals(p,f); out=[]
    q=p.copy(); k=0
    for it in (4,18,60):
        while k<it: q=(A@q)/d; k+=1
        c=((p-q)*N).sum(1); s=np.percentile(abs(c),85)+1e-9; out.append(np.clip(c/s,-1.5,1.5))
    return np.stack(out,1)
def main(n):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=glob.glob(M+'/*/'+n+'.glb')[0]); P=[];F=[];o0=0
    for o in bpy.data.objects:
        if o.type!='MESH': continue
        me=o.data; p=np.empty(len(me.vertices)*3,'f'); me.vertices.foreach_get('co',p); m=np.array(o.matrix_world); p=p.reshape(-1,3)@m[:3,:3].T+m[:3,3]; me.calc_loop_triangles(); t=np.empty(len(me.loop_triangles)*3,'i'); me.loop_triangles.foreach_get('vertices',t); P.append(p);F.append(t.reshape(-1,3)+o0);o0+=len(p)
    p=np.concatenate(P);f=np.concatenate(F); p=np.stack([p[:,0],p[:,2],-p[:,1]],1); h=np.ptp(p[:,1]); p=(p-[p[:,0].mean()*0,p[:,1].min(),0])/h
    p,f=weld(p.astype('d'),f)
    if len(f)>260000: q,g=fs.simplify(p.astype('f'),f.astype('i'),target_count=260000,agg=2); p,f=weld(q.astype('d'),g)
    keep={}
    if len(f)<60000:                       # light sources: painted on a planar subdivision, shipped with their own vertices
        keep=dict(p0=p.astype('f'),f0=f.astype('i'))
        for _ in range(2):
            e=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1); u,i=np.unique(e,axis=0,return_inverse=True); i=i.ravel().reshape(3,-1)+len(p); p=np.concatenate([p,p[u].mean(1)]); f=np.concatenate([np.c_[f[:,0],i[0],i[2]],np.c_[f[:,1],i[1],i[0]],np.c_[f[:,2],i[2],i[1]],np.c_[i[0],i[1],i[2]]])
    c=cavity(p,f); np.savez(n+'.npz',**keep,p=p.astype('f'),f=f.astype('i'),cav=c.astype('f'),n=normals(p,f).astype('f')); print(n,len(p),len(f),p.min(0).round(2),p.max(0).round(2),flush=True)
if __name__=="__main__":
    for n in sys.argv[1:]: main(n)

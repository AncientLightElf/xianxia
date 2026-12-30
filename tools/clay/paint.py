import sys,numpy as np,cv2
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from sheet import view,grid
def hexc(s): return np.array([int(s[i:i+2],16)/255 for i in(1,3,5)])
def proj(p,a):
    s,k=np.sin(np.radians(a)),np.cos(np.radians(a)); return p[:,0]*k-p[:,2]*s, p[:,0]*s+p[:,2]*k
def labels(p,f,n,cav,seeds,K=14):
    e=np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]); L=np.linalg.norm(p[e[:,0]]-p[e[:,1]],axis=1)
    con=np.clip(-(cav[:,0]*.6+cav[:,1]*.8),0,2); bend=1-(n[e[:,0]]*n[e[:,1]]).sum(1)
    w=L*(1+K*np.maximum(con[e[:,0]],con[e[:,1]])**2+K*2*np.clip(bend,0,1))+1e-9
    N=len(p); G=coo_matrix((np.r_[w,w],(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(N,N)).tocsr(); 
    src={};
    for a,x,y,l in seeds:
        u,z=proj(p,a); d=np.hypot(u-x,p[:,1]-y); k=np.nonzero(d<max(.012,d.min()+.002))[0]; i=k[np.argmax(z[k])]; src[int(i)]=l
    ids=np.array(list(src)); D,_,s=dijkstra(G,directed=False,indices=ids,min_only=True,return_predecessors=True)
    out=np.full(N,'',object); ok=np.isfinite(D); out[ok]=[src[i] for i in s[ok]]
    if (~ok).any():                       # loose pieces take the label of the nearest reached vertex
        from scipy.spatial import cKDTree; t=cKDTree(p[ok]); out[~ok]=out[ok][t.query(p[~ok])[1]]
    return out
def cv2_inside(pts,x,y):
    c=np.zeros(len(x),bool)
    for (x0,y0),(x1,y1) in zip(pts,pts[1:]+pts[:1]):
        k=(y0>y)!=(y1>y); c^=k&(x<(x1-x0)*(y-y0)/((y1-y0) or 1e-9)+x0)
    return c
def noise(p,s,seed=0):
    r=np.random.default_rng(seed); v=0
    for o in range(3):
        for _ in range(5): k=r.normal(size=3)*s*2**o; v=v+np.sin(p@k+r.uniform(0,6.3))*.5**o
    return v/6
def colour(n,spec,d):
    p,f,N,cav=d['p'].astype('d'),d['f'],d['n'],d['cav']; pal=spec['pal']
    lab=labels(p,f,N,cav,spec['seeds'],spec.get('K',14)) if spec.get('seeds') else np.full(len(p),'base',object)
    for a,l,zlim,pts in spec.get('poly',[]):      # flat seams the crease search cannot see
        u,z=proj(p,a); k=(z>zlim)&(cv2_inside(pts,u,p[:,1])); lab[k]=l
    c=np.zeros((len(p),3))
    for l in set(lab):
        m=lab==l; v=pal[l]; v=[v] if isinstance(v,str) else v; a=hexc(v[0])
        if len(v)>1:                      # second tone rises from recesses and with noise; third on raised edges
            t=np.clip(.5+.9*noise(p[m],9,3)-.45*cav[m,1],0,1)[:,None]; q=a*(1-t)+hexc(v[1])*t
        else: q=np.repeat(a[None],m.sum(),0)
        if len(v)>2: t=np.clip(cav[m,0]*.5+cav[m,1]*.7-.35,0,1)[:,None]; q=q*(1-t)+hexc(v[2])*t
        c[m]=q
    if 'fn' in spec: c=spec['fn'](p,N,cav,lab,c)
    k=1+.26*np.clip(cav[:,1],-1.4,.8)+.16*np.clip(cav[:,2],-1.2,.8)+.12*np.clip(cav[:,0],-1,1)+.06*noise(p,40,1); 
    face=np.isin(lab,['skin']); k[face]=1+.35*(k[face]-1)
    return np.clip(c*k[:,None],0,1),lab
def show(p,f,n,c,a,W,cx,cy,h):
    r=np.random.default_rng(0); q=[];qn=[];qc=[]
    for _ in range(3):
        b=r.dirichlet((1,1,1),len(f)); q.append((p[f]*b[...,None]).sum(1)); qn.append(n[f[:,0]]); qc.append((c[f]*b[...,None]).sum(1))
    return view(np.concatenate(q),np.concatenate(qn),np.concatenate(qc),a,W,cx,cy,h)
if __name__=='__main__':
    from specs import SPECS
    rows=[]
    for s in sys.argv[2:]:
        n,*an=s.split(':'); d=np.load(n+'.npz'); c,lab=colour(n,SPECS[n],d); np.savez('col_'+n+'.npz',c=c.astype('f'),lab=lab.astype('U12')); p=d['p']; h=max(.52,np.abs(p[:,[0,2]]).max()*1.02)
        rows.append(np.hstack([show(p.astype('d'),d['f'],d['n'],c,int(a),600,0,.5,h) for a in (an or [0,60,180])]))
    w=max(r.shape[1] for r in rows); cv2.imwrite(sys.argv[1],np.vstack([np.pad(r,((0,0),(0,w-r.shape[1]),(0,0))) for r in rows]))

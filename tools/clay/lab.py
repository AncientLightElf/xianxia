import numpy as np,json
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
NPCS='qinglan merchant ascetic raider binder trapper bandit twin reaver scribe fiend'.split()
def raw(n):
    p=np.fromfile(f'raw/{n}.p','f4').reshape(-1,3).astype('d'); f=np.fromfile(f'raw/{n}.f','u4').reshape(-1,3).astype('i8'); lo,hi=p.min(0),p.max(0); h=hi[1]-lo[1]
    o=np.array([(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2]) if n in NPCS else np.array([0,lo[1],0]); return (p-o)/h,f,json.load(open(f'raw/{n}.json')),h,o
def comps(p,f):
    _,inv=np.unique(np.round(p,4),axis=0,return_inverse=True); q=inv.ravel()[f]; e=np.r_[q[:,[0,1]],q[:,[1,2]]]; m=q.max()+1; k,l=connected_components(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(m,m)),directed=False); return l[inv.ravel()]

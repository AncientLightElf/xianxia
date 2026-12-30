import numpy as np,base64,os,re
from scipy import ndimage as nd
from scipy.spatial import cKDTree
src=open(__file__.replace('field.py','buildings.py')).read(); i=src.index("    bpy.ops.wm.read_factory_settings(use_empty=True); d=np.load"); j=src.index("    tower=(c[:,2]>33)")
S='./'; ns=dict(np=np,S=S,os=os)
import types; exec(re.sub(r'^    ','',src[i:j].replace("bpy.ops.wm.read_factory_settings(use_empty=True); ",""),flags=re.M),ns); V,F=ns['V'],ns['F']
k=.5; L=np.stack([-(V[:,0]+20)*k,(V[:,1]-59.3)*k,-(V[:,2]-10)*k],1); r=np.random.default_rng(0); P=np.concatenate([(L[F]*r.dirichlet((1,1,1),len(F))[...,None]).sum(1) for _ in range(14)])
C=.5; X0,Z0=-28,-57.5; NX,NZ=132,226
gx=((P[:,0]-X0)/C+.5).astype(int); gz=((P[:,2]-Z0)/C+.5).astype(int); ok=(gx>=0)&(gx<NX)&(gz>=0)&(gz<NZ)
kiosk=(P[:,0]>17)&(P[:,2]>27)&(P[:,2]<48); top=np.where(kiosk,2.4,15.9); m=ok&(P[:,1]<top)
H=np.full((NZ,NX),-1.); np.maximum.at(H,(gz[m],gx[m]),P[m,1]); covered=np.zeros((NZ,NX),bool); covered[gz[ok],gx[ok]]=1; covered=nd.binary_closing(covered,iterations=3)
# storey walls, seen between floor and eaves, enclose the solid core
b=ok&(P[:,1]>14.2)&(P[:,1]<15.9)&(P[:,2]<-16)&(P[:,2]>-46)&(P[:,0]>-19)&(P[:,0]<13.8); wall=np.zeros((NZ,NX),bool); wall[gz[b],gx[b]]=1; body=nd.binary_fill_holes(nd.binary_closing(wall,iterations=4,structure=np.ones((3,3)))); body=nd.binary_opening(body,iterations=4)
hole=covered&(H<0); have=np.argwhere(H>=0); t=cKDTree(have); H[hole]=H[tuple(have[t.query(np.argwhere(hole))[1]].T)]; H[body]=99; H[~covered]=0
q=np.where(H>25,255,np.clip(np.round(np.maximum(H,0)*10),0,250)).astype('u1')
q[(q<=2)]=1; q[~covered]=0
out=bytearray(); f=q.ravel(); i=0
while i<len(f):
    n=1
    while i+n<len(f) and f[i+n]==f[i] and n<255: n+=1
    out+=bytes([n,f[i]]); i+=n
s=base64.b64encode(bytes(out)).decode(); print(len(out),len(s),covered.sum(),body.sum())
open('field.ts','w').write(f"""/** Walkable heights of the scanned Langya Pavilion, baked from its mesh. Run lengths of decimetres; 255 is solid. */
export const LANGYA_FIELD = {{ x0: {X0}, z0: {Z0}, cell: {C}, nx: {NX}, nz: {NZ} }} as const;
export const LANGYA_RUNS =
  '{s}';
""")

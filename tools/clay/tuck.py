"""Removes linings that no light reaches and pulls what is left of them away from the cloth above, so nothing pokes through when it moves.  usage: tuck.py <name> <low> <high>   (height-1 units, run once between bake.py and rig.py)"""
import sys,cv2,numpy as np
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
n,low,high=sys.argv[1],*map(float,sys.argv[2:4]); o=dict(np.load(f'out/{n}.npz')); p=o['p'].astype('d'); uv=o['uv']; ao=cv2.imread(f'out/{n}_o.png',0)/255; h,w=ao.shape
light=ao[np.clip((uv[:,1]*h).astype(int),0,h-1),np.clip((uv[:,0]*w).astype(int),0,w-1)]; _,inv=np.unique(np.round(p,5),axis=0,return_inverse=True); inv=inv.ravel(); light=(np.bincount(inv,light)/np.bincount(inv))[inv]
k=(1-ss(.2,.5,light))*ss(low,low+.04,p[:,1])*(1-ss(high-.03,high,p[:,1]))*(abs(p[:,0])<.16); mid=np.median(p[(p[:,1]>low)&(p[:,1]<high)&(abs(p[:,0])<.16)],0)
for a in(0,2): p[:,a]+=(mid[a]-p[:,a])*.13*k
f=o['f']; q=p[f]; lining=(light[f].mean(1)<.5)&(q[...,1]>low+.06).all(1)&(q[...,1]<high-.005).all(1)&(abs(q[...,0])<.16).all(1); o['f']=f[~lining]; o['p']=p.astype('f'); np.savez(f'out/{n}.npz',**o); print('TUCK',n,int((k>.5).sum()),'vertices,',int(lining.sum()),'faces')

import os,numpy as np
P=os.environ['LANGYA_SRC']+'/20250502_001_RC_LOD0.obj'
V=[];T=[];F=[];FT=[]
for l in open(P):
    if l[:2]=='v ': V.append(l.split()[1:4])
    elif l[:3]=='vt ': T.append(l.split()[1:3])
    elif l[:2]=='f ': a=[q.split('/') for q in l.split()[1:]]; F.append([a[0][0],a[1][0],a[2][0]]); FT.append([a[0][1],a[1][1],a[2][1]])
V=np.array(V,'f');T=np.array(T,'f');F=np.array(F,'i')-1;FT=np.array(FT,'i')-1; print(V.min(0),V.max(0),len(F))
np.savez('pav.npz',v=V,t=T,f=F,ft=FT)

# Skeletons for the ridden beasts. Joints are placed by hand in the height-1 model (x left, z forward); weights follow geodesic distance through the body.
import sys,json,numpy as np
from scipy import ndimage as nd
from scipy.sparse import coo_matrix,diags
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
def quad(body,chest,neck,head,tail,fl,fr,hl,hr,**wings):
    j=dict(body=(None,body),chest=('body',chest),neck=('chest',neck),head=('neck',head)); up='body'
    for i,t in enumerate(tail): j[f'tail{i+1}']=(up,t); up=f'tail{i+1}'
    for k,parent,pts in(('foreLeft','chest',fl),('foreRight','chest',fr),('hindLeft','body',hl),('hindRight','body',hr)):
        for part,p in zip(('Upper','Lower','Foot'),pts): j[k+part]=(parent,p); parent=k+part
    for k,pts in wings.items():
        parent='chest'
        for part,p in zip(('','Tip'),pts): j[k+part]=(parent,p); parent=k+part
    return j
RIGS=dict(
 cloud_boss=quad((0,.55,-.05),(0,.58,.22),(-.02,.62,.36),(-.08,.6,.48),[(-.01,.55,-.44),(-.05,.30,-.55),(-.09,.19,-.68)],
  [(.15,.48,.27),(.19,.30,.23),(.23,.09,.30)],[(-.15,.48,.25),(-.19,.30,.21),(-.24,.09,.34)],[(.13,.47,-.26),(.15,.29,-.23),(.17,.13,-.39)],[(-.13,.47,-.26),(-.15,.29,-.22),(-.17,.13,-.39)],
  wingLeft=[(.11,.70,.20),(.25,.95,.28)],wingRight=[(-.10,.70,.20),(-.18,.93,.28)]),
 valley_spirit=quad((0,.5,-.05),(0,.52,.22),(-.01,.6,.36),(-.05,.63,.47),[(0,.64,-.43)],
  [(.15,.45,.27),(.20,.27,.28),(.26,.09,.35)],[(-.14,.45,.24),(-.19,.27,.25),(-.25,.09,.30)],[(.10,.47,-.28),(.10,.29,-.31),(.14,.10,-.42)],[(-.12,.47,-.28),(-.15,.29,-.31),(-.20,.10,-.42)]),
 wb_frost_wolf_king=quad((0,.55,-.05),(0,.58,.30),(.06,.63,.46),(.15,.6,.66),[(.02,.70,-.62),(.16,.50,-.85),(.33,.28,-.95)],
  [(.20,.46,.30),(.29,.25,.34),(.35,.08,.58)],[(-.22,.46,.30),(-.38,.27,.38),(-.42,.08,.56)],[(.17,.48,-.38),(.25,.31,-.40),(.38,.12,-.54)],[(-.18,.48,-.34),(-.26,.31,-.37),(-.38,.12,-.44)]),
 sky_beast=quad((0,.48,-.10),(0,.5,.25),(.03,.58,.42),(.06,.6,.60),[(0,.53,-.75),(.05,.44,-1.0),(.18,.70,-1.12)],
  [(.16,.42,.25),(.20,.22,.24),(.25,.08,.39)],[(-.15,.42,.32),(-.20,.23,.40),(-.17,.08,.61)],[(.13,.45,-.48),(.15,.30,-.50),(.23,.11,-.66)],[(-.13,.45,-.42),(-.16,.30,-.44),(-.24,.11,-.58)]),
 wb_void_roc_lord=dict(body=(None,(0,.62,.0)),chest=('body',(0,.72,.12)),neck=('chest',(-.01,.77,.22)),head=('neck',(-.04,.76,.33)),tail1=('body',(0,.45,-.25)),tail2=('tail1',(0,.25,-.45)),
  wingLeft=('chest',(.12,.72,.06)),wingLeftTip=('wingLeft',(.48,.78,.03)),wingRight=('chest',(-.12,.72,.06)),wingRightTip=('wingRight',(-.48,.76,.03)),legLeft=('body',(.13,.48,.12)),legRight=('body',(-.13,.48,.12))))
END=dict(cloud_boss=dict(wingLeftTip=(.42,.62,-.25),wingRightTip=(-.36,.55,-.25)),wb_void_roc_lord=dict(wingLeftTip=(.9,.8,.0),wingRightTip=(-.9,.75,.0),legLeft=(.2,.25,.3),legRight=(-.17,.22,.3),tail2=(0,.05,-.68)))
def run(n):
    J=RIGS[n]; order=list(J); o=np.load('out/'+n+'.npz'); p,f=o['p'].astype('d'),o['f']; hi=np.load(n+'.npz')['p'].astype('d'); A={b:np.array(J[b][1],float) for b in order}; kids={b:[k for k in order if J[k][0]==b] for b in order}
    H=.011; lo=hi.min(0)-3*H; dim=np.ceil((hi.max(0)-lo)/H).astype(int)+4; V=np.zeros(dim,bool); V[tuple(((hi-lo)/H).astype(int).T)]=1; V=nd.binary_dilation(V); V=nd.binary_fill_holes(V)|V; seg={}
    for b in order:
        a=A[b]; main=[k for k in kids[b] if not (b in('body','chest') and k.endswith(('Upper','Left','Right')))] or kids[b][:0]
        ends=[A[k] for k in main] or [np.array(END.get(n,{}).get(b,a+((a-A[J[b][0]])*.6 if not b.endswith('Foot') else np.array([0,-.06,.05]))))]
        s=np.concatenate([((a+(e-a)*np.linspace(0,.95,40)[:,None]-lo)/H).astype(int) for e in ends]); s=np.clip(s,0,dim-1); V[tuple(s.T)]=1; seg[b]=np.unique(s,axis=0)
    idx=-np.ones(dim,int); idx[V]=np.arange(V.sum()); I=[];K=[];W=[]
    for d in np.ndindex(3,3,3):
        d=np.array(d)-1
        if tuple(d)<=(0,0,0): continue
        a=idx[tuple(slice(max(0,-k),dim[i]-max(0,k)) for i,k in enumerate(d))]; b=idx[tuple(slice(max(0,k),dim[i]-max(0,-k)) for i,k in enumerate(d))]; m=(a>=0)&(b>=0); I.append(a[m]);K.append(b[m]);W.append(np.full(m.sum(),np.linalg.norm(d)*H))
    N=V.sum(); G=coo_matrix((np.concatenate(W),(np.concatenate(I),np.concatenate(K))),(N,N)).tocsr(); at=idx[tuple(((p-lo)/H).astype(int).T)]; out=at<0
    if out.any(): c=np.argwhere(V); at[out]=idx[tuple(c[cKDTree(c).query((p[out]-lo)/H)[1]].T)]
    D=np.stack([dijkstra(G,directed=False,indices=idx[tuple(seg[b].T)],min_only=True)[at] for b in order],1); D[~np.isfinite(D)]=9; w=1/(D+.02)**4
    # legs never pull on the opposite side, nor wings on the flank below them
    for i,b in enumerate(order):
        if 'Left' in b: w[p[:,0]<-.015,i]=0
        if 'Right' in b: w[p[:,0]>.015,i]=0
        if b.startswith(('fore','hind')): w[p[:,1]>A[b][1]+.12,i]=0
    for leg in {b[:-5] for b in order if b.endswith('Upper')}:      # a leg only moves what lies around its own axis
        pts=[A[leg+k] for k in('Upper','Lower','Foot')]+[A[leg+'Foot']+np.array([0,-.06,.05])]; axis=np.concatenate([a+(b-a)*np.linspace(0,1,12)[:,None] for a,b in zip(pts,pts[1:])]); far=cKDTree(axis).query(p)[0]
        w[:,[i for i,b in enumerate(order) if b.startswith(leg)]]*=np.where(p[:,1]>A[leg+'Foot'][1]+.06,np.clip((.21-far)/.09,0,1)**2,1)[:,None]
    lab=np.load('col_'+n+'.npz')['lab'][cKDTree(hi).query(p)[1]]; loose=np.isin(lab,['mane','gold','strap'])&(p[:,2]>0)
    w[np.ix_(loose,[i for i,b in enumerate(order) if b.startswith('fore')])]*=.02          # manes and collars hang from the neck and chest, not from the legs
    w/=w.sum(1,keepdims=True)
    _,first,inv=np.unique(np.round(p,6),axis=0,return_index=True,return_inverse=True); inv=inv.ravel(); u=w[first]; q=inv[f]; e=np.concatenate([q[:,[0,1]],q[:,[1,2]],q[:,[2,0]]]); M=len(first)
    L=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(M,M)).tocsr(); L.data[:]=1; L=diags(1/np.maximum(1,np.asarray(L.sum(1)).ravel()))@L
    for _ in range(24): u=.4*u+.6*(L@u)
    w=u[inv]; k=np.argsort(-w,1)[:,:4]; ww=np.take_along_axis(w,k,1); ww/=ww.sum(1,keepdims=True)
    ibm=[]
    for b in order: m=np.eye(4); m[:3,3]=-A[b]; ibm.append(m.T.ravel().tolist())
    json.dump(dict(height=1,joints=[dict(name=b,parent=J[b][0],t=(A[b]-(A[J[b][0]] if J[b][0] else 0)).tolist()) for b in order],ibm=ibm),open('out/'+n+'.json','w')); np.savez('out/'+n+'.rig.npz',j=k.astype('u1'),w=ww.astype('f')); print('RIG',n,len(order),flush=True)
if __name__=='__main__':
    from rig import dump
    for n in sys.argv[1:]: run(n); dump(n)

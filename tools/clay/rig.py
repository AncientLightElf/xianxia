import os,sys,json,numpy as np
from scipy import ndimage as nd
from scipy.sparse import coo_matrix,diags
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
# front view joint positions in a height-1 model; z is measured from the surface unless given
def body(cx,hip,sp,ch,uc,nk,hd,hz,ra,la,rl,ll):
    j=dict(hips=(cx,hip,0),spine=(cx,sp,0),chest=(cx,ch,0),upperChest=(cx,uc,0),neck=(cx,nk,.005),head=(cx,hd,hz))
    for s,a,l,k in(('right',ra,rl,-1),('left',la,ll,1)):
        j[s+'Shoulder']=(cx+k*.03,a[0][1]+.003,0)
        for n,v in zip(('UpperArm','LowerArm','Hand'),a): j[s+n]=v
        for n,v in zip(('UpperLeg','LowerLeg','Foot'),l): j[s+n]=v
    return j
RIGS=dict(
 qinglan_concept=dict(h=2.0,j=body(0,.57,.625,.69,.755,.81,.845,.02,[(-.085,.785),(-.165,.68),(-.235,.575)],[(.085,.785),(.165,.68),(.235,.575)],[(-.05,.55),(-.07,.31),(-.09,.06)],[(.05,.55),(.07,.31),(.09,.06)]),hang=('pouch','jade'),rigid={},hem=.225),
 oath_4=dict(h=2.0,j=body(0,.57,.625,.69,.76,.83,.86,.03,[(-.1,.795),(-.155,.645),(-.19,.525)],[(.1,.795),(.14,.64),(.172,.51)],[(-.055,.54),(-.1,.31),(-.15,.07)],[(.06,.54),(.1,.31),(.14,.07)]),hang=(),rigid=dict(steel='rightHand',grip='rightHand')),
 wb_shadow_sword_lord=dict(h=2.12,j=body(.015,.55,.61,.68,.75,.81,.84,.04,[(-.085,.775),(-.135,.63),(-.15,.5)],[(.125,.775),(.17,.64),(.177,.5)],[(-.045,.53),(-.09,.3),(-.15,.07)],[(.07,.53),(.11,.3),(.12,.07)]),hang=(),rigid=dict(gold='upperChest')),
 wb_rogue_swordmaster=dict(h=2.1,j=body(.015,.53,.585,.65,.72,.78,.82,.05,[(-.11,.745),(-.145,.585),(-.145,.47)],[(.115,.745),(.155,.57),(.175,.46)],[(-.05,.5),(-.105,.25),(-.13,.06)],[(.065,.5),(.11,.25),(.12,.06)]),hang=('gourd',),rigid=dict(steel='chest',grip='chest')))
 
RIGS['myth_mirror']=dict(h=2.16,j=body(0,.56,.62,.69,.76,.815,.86,.02,[(-.085,.775),(-.16,.62),(-.225,.50,.105)],[(.085,.775),(.165,.62),(.228,.505,.135)],[(-.055,.54,.02),(-.12,.27,.035),(-.18,.05,.03)],[(.055,.54,.02),(.1,.28,.035),(.17,.05,.03)]),hang=('tag',),rigid=dict(mirror='head',antler='head'))
ORDER=['hips','spine','chest','upperChest','neck','head']+[s+n for s in('right','left') for n in('UpperLeg','LowerLeg','Foot','Shoulder','UpperArm','LowerArm','Hand')]
PAR=dict(spine='hips',chest='spine',upperChest='chest',neck='upperChest',head='neck'); KID=dict(hips='spine',spine='chest',chest='upperChest',upperChest='neck',neck='head')
for s in('right','left'):
    PAR.update({s+'UpperLeg':'hips',s+'LowerLeg':s+'UpperLeg',s+'Foot':s+'LowerLeg',s+'Shoulder':'upperChest',s+'UpperArm':s+'Shoulder',s+'LowerArm':s+'UpperArm',s+'Hand':s+'LowerArm'})
    KID.update({s+'UpperLeg':s+'LowerLeg',s+'LowerLeg':s+'Foot',s+'Shoulder':s+'UpperArm',s+'UpperArm':s+'LowerArm',s+'LowerArm':s+'Hand'})
STD={'UpperArm':(.053,-.275,.027),'LowerArm':(.051,-.263,.025),'UpperLeg':(.007,-.531,.010),'LowerLeg':(.008,-.523,-.010)}
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def align(a,b):
    a,b=a/np.linalg.norm(a),b/np.linalg.norm(b); v=np.cross(a,b); K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+a@b)
def run(n):
    R=RIGS[n]; hi=np.load(n+'.npz')['p'].astype('d'); lab_hi=np.load('col_'+n+'.npz')['lab']; o=np.load('out/'+n+'.npz'); p,f=o['p'].astype('d'),o['f']
    lab=lab_hi[cKDTree(hi).query(p)[1]]; bi={b:i for i,b in enumerate(ORDER)}
    J={}
    flesh=~np.isin(lab_hi,['steel','cape','hair','skirt','grip','gourd','pouch','antler','mirror','tag'])
    for b in ORDER:
        x,y,*z=R['j'][b]
        if not z: q=hi[flesh&(np.hypot(hi[:,0]-x,hi[:,1]-y)<.018)]; print(b,'empty') if not len(q) else None; z=[(np.percentile(q[:,2],8)+np.percentile(q[:,2],92))/2]
        J[b]=np.array([x,y,z[0]])
    # geodesic distance through the solid volume
    H=.0085; lo=hi.min(0)-3*H; dim=np.ceil((hi.max(0)-lo)/H).astype(int)+4; V=np.zeros(dim,bool); V[tuple(((hi-lo)/H).astype(int).T)]=1; V=nd.binary_dilation(V); V=nd.binary_fill_holes(V)|V
    seg={}
    for b in ORDER:
        a=J[b]; c=J[KID[b]] if b in KID else a+(np.array([0,.1,0]) if b=='head' else np.array([0,-.03,.05]) if 'Foot' in b else (J[b]-J[PAR[b]])*.45)
        s=((a+(c-a)*np.linspace(0,1,40)[:,None]-lo)/H).astype(int); V[tuple(s.T)]=1; seg[b]=np.unique(s,axis=0)
    idx=-np.ones(dim,int); idx[V]=np.arange(V.sum()); I=[];K=[];W=[]
    for d in np.ndindex(3,3,3):
        d=np.array(d)-1
        if tuple(d)<=(0,0,0): continue
        A=idx[tuple(slice(max(0,-k),dim[i]-max(0,k)) for i,k in enumerate(d))]; B=idx[tuple(slice(max(0,k),dim[i]-max(0,-k)) for i,k in enumerate(d))]; m=(A>=0)&(B>=0); I.append(A[m]);K.append(B[m]);W.append(np.full(m.sum(),np.linalg.norm(d)*H))
    N=V.sum(); G=coo_matrix((np.concatenate(W),(np.concatenate(I),np.concatenate(K))),(N,N)).tocsr()
    at=idx[tuple(((p-lo)/H).astype(int).T)]; out=at<0
    if out.any(): c=np.argwhere(V); at[out]=idx[tuple(c[cKDTree(c).query((p[out]-lo)/H)[1]].T)]
    D=np.stack([dijkstra(G,directed=False,indices=idx[tuple(seg[b].T)],min_only=True)[at] for b in ORDER],1); D[~np.isfinite(D)]=9
    w=1/(D+.012)**5
    y,x=p[:,1],p[:,0]; hipy=J['hips'][1]; kneey=(J['rightLowerLeg'][1]+J['leftLowerLeg'][1])/2
    side=ss(-.06,.06,x-J['hips'][0]); t=(hipy-y)/(hipy-kneey)
    def cloth(m,k):
        L=k*ss(0,.75,t[m]); g=.6*ss(.8,1.7,t[m]); w[m]=0; w[m,bi['hips']]=1-L
        for s,q in(('left',side[m]),('right',1-side[m])): w[m,bi[s+'UpperLeg']]=L*q*(1-g); w[m,bi[s+'LowerLeg']]=L*q*g
    w/=w.sum(1,keepdims=True)
    arm=[bi[s+q] for s in('left','right') for q in('LowerArm','Hand')]; onarm=w[:,arm].sum(1)+w[:,[bi['leftUpperArm'],bi['rightUpperArm']]].sum(1)
    far=np.minimum(*[np.min([np.linalg.norm(p-(J[s+'LowerArm']+(J[s+'Hand']-J[s+'LowerArm'])*u),axis=1) for u in np.linspace(0,1.3,8)],0) for s in('left','right')])
    drape=np.isin(lab,['skirt','trim','belt','sash','robe','panel','gold','straw'] if n!='myth_mirror' else ['skirt','tag'])&(y<hipy)&(far>.045)
    if n=='myth_mirror': drape|=(lab=='robe')&(y<hipy)&(abs(x)<.11)      # the wide sleeves stay with the arms
    cloth(drape,.8)
    if 'hem' in R:                       # thighs hidden by the skirt move exactly like it, so they never poke through
        under=(y<hipy)&(far>.045)&(abs(x)<.16)&~np.isin(lab,['hair',*R['hang']]); own=w.copy(); cloth(under,1); low=under&~drape; k=(ss(R['hem']-.03,R['hem']+.02,y))[:,None]; w[low]=(w*k+own*(1-k))[low]
    cloth(np.isin(lab,R['hang']),.35)
    hard=np.zeros(len(p),bool)
    m=lab=='hair'; h=ss(J['neck'][1]-.13,J['neck'][1]+.0,y[m]); w[m]=0; w[m,bi['head']]=h; w[m,bi['upperChest']]=1-h
    m=lab=='cape'; h=ss(hipy-.1,hipy+.12,y[m]); w[m]=0; w[m,bi['chest']]=h; w[m,bi['hips']]=1-h
    for l,b in R['rigid'].items():
        m=lab==l
        if l=='gold': m&=(x<-.07)&(y>.7)
        w[m]=0; w[m,bi[b]]=1; hard|=m
    # smooth over the welded surface
    _,first,inv=np.unique(np.round(p,6),axis=0,return_index=True,return_inverse=True); inv=inv.ravel(); u=w[first]; hu=hard[first]; q=inv[f]; e=np.concatenate([q[:,[0,1]],q[:,[1,2]],q[:,[2,0]]]); M=len(first)
    A=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(M,M)).tocsr(); A.data[:]=1; A=diags(1/np.maximum(1,np.asarray(A.sum(1)).ravel()))@A
    for _ in range(10): v=.4*u+.6*(A@u); v[hu]=u[hu]; u=v
    w=u[inv]; k=np.argsort(-w,1)[:,:4]; ww=np.take_along_axis(w,k,1); ww/=ww.sum(1,keepdims=True)
    # bind frames: identity bone rotation equals the hero's relaxed stance
    B={b:np.eye(3) for b in ORDER}; rest={}
    for b in ORDER:
        for key,v in STD.items():
            if b.endswith(key): v=np.array(v)*[1 if b[0]=='l' else -1,1,1]; B[b]=align(v,J[KID[b]]-J[b]); rest[KID[b]]=v/np.linalg.norm(v)*np.linalg.norm(J[KID[b]]-J[b])
        if b.endswith('Hand'): B[b]=B[PAR[b]]
    loc={b:(rest[b] if b in rest else J[b]-J[PAR[b]]) if b in PAR else J[b].copy() for b in ORDER}
    foot=lambda s:sum((loc[b] for b in('hips',s+'UpperLeg',s+'LowerLeg',s+'Foot')),np.zeros(3))[1]
    loc['hips'][1]+=np.mean([J[s+'Foot'][1]-foot(s) for s in('left','right')])
    h=R['h']; ibm=[]
    for b in ORDER: m=np.eye(4); m[:3,:3]=B[b].T; m[:3,3]=-B[b].T@(J[b]*h); ibm.append(m.T.ravel().tolist())
    json.dump(dict(height=h,joints=[dict(name=b,parent=PAR.get(b),t=(loc[b]*h).tolist()) for b in ORDER],ibm=ibm),open('out/'+n+'.json','w'))
    np.savez('out/'+n+'.rig.npz',j=k.astype('u1'),w=ww.astype('f'))
    print('RIG',n,{b:J[b].round(3).tolist() for b in('leftHand','rightHand','leftLowerLeg','rightFoot')},'drape',drape.sum(),flush=True)
def dump(n):                              # flat file for the glTF packer
    o=np.load('out/'+n+'.npz'); h=RIGS.get(n,{}).get('h',1); parts=[('p',o['p']*h),('n',o['n']),('uv',o['uv']),('f',o['f'])]
    if os.path.exists('out/'+n+'.rig.npz'): r=np.load('out/'+n+'.rig.npz'); parts+=[('j',r['j']),('w',r['w'])]
    head=[];blob=b''
    for k,a in parts: b=a.astype({'f':'<u4','j':'u1'}.get(k,'<f4')).tobytes(); head.append((k,len(blob),len(b))); blob+=b+b'\0'*(-len(b)%4)
    open('out/'+n+'.bin','wb').write(blob); json.dump(head,open('out/'+n+'.head.json','w'))
if __name__=='__main__':
    for n in sys.argv[1:]:
        if n in RIGS: run(n)
        dump(n)

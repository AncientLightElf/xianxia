"""Skeletons for sculpts that never had one: people, guardians, beasts, dragons, birds.
Joints are placed by hand in the height-1 model (x left, z forward; z may be left out and is then read off the surface); weights follow geodesic distance through the body.
usage: autorig.py <name…>   reads raw/<name>.{p,f,json} from extract.mjs, writes rig/<name>.json + .w"""
import sys,json,os,numpy as np
from scipy import ndimage as nd
from scipy.sparse import coo_matrix,diags
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from lab import raw,comps
from rig import body,ORDER,PAR,KID,STD,align,ss
mir=lambda arm:[(-x,y,*z) for x,y,*z in arm]
def person(hip,sp,ch,uc,nk,hd,hz,arm,leg,**o):
    r=dict(kind='person',j=body(0,hip,sp,ch,uc,nk,hd,hz,o.pop('ra',mir(arm)),arm,o.pop('rl',mir(leg)),leg),arm_r=.045,leg_r=.045,skirt=0,std=False,rigid=[]); r.update(o); return r
npc=lambda dy=0,std=True,**o:person(.53+dy,.585+dy,.645+dy,.715+dy,.80+dy,.85+dy,.01,[(.085,.768+dy),(.137,.615+dy),(.167,.485+dy)],[(.05,.51+dy),(.056,.285+dy),(.066,.07)],std=std,npc=True,**o)
R=dict(
 qinglan=npc(.005),merchant=npc(-.02),ascetic=npc(-.005),raider=npc(-.005),binder=npc(0),trapper=npc(0),bandit=npc(-.02),twin=npc(-.015),reaver=npc(-.015),
 scribe=person(.50,.56,.63,.70,.79,.84,.05,[(.13,.73),(.205,.59),(.255,.53,.10)],[(.08,.47),(.12,.25),(.165,.06)],skirt=.075,sleeve=(.19,.24),arm_r=.07,rigid=[(.07,.3,.58,1,-.3,-.085,'upperChest')]),
 fiend=person(.44,.50,.58,.68,.77,.79,.10,[(.19,.74),(.34,.54),(.42,.34)],[(.10,.41),(.17,.25),(.21,.07)],arm_r=.1),
 **{'celestial-arbiter':person(.50,.56,.62,.70,.81,.87,.0,[(.16,.73),(.205,.57),(.205,.45)],[(.08,.48),(.115,.27),(.135,.06)],skirt=.07,arm_r=.06,rigid=[(.15,.4,.78,1,-.3,.0,'upperChest'),(-.4,-.12,.77,1,-.3,.0,'upperChest'),(.195,.4,.66,.9,-.3,-.055,'upperChest')]),
 'tomb-king':person(.48,.55,.62,.70,.82,.87,.0,[(.14,.73),(.205,.59),(.25,.48)],[(.07,.45),(.11,.25),(.17,.04)],skirt=.07,sleeve=(.19,.16),arm_r=.07,rigid=[(-.4,-.07,.76,1,-.3,-.06,'upperChest'),(.07,.4,.76,1,-.3,-.06,'upperChest')]),
 'furnace-warden':person(.37,.45,.54,.64,.74,.77,.12,[(.27,.74),(.355,.57),(.415,.43)],[(.13,.34),(.19,.18),(.22,.06)],skirt=.10,arm_r=.10),
 'oath-guardian':person(.47,.54,.61,.70,.82,.87,.02,[(.17,.77),(.215,.60),(.225,.48)],[(.09,.44),(.14,.25),(.165,.06)],skirt=.075,arm_r=.06),
 'crimson-construct':person(.45,.51,.57,.64,.71,.76,.09,[(.17,.67),(.265,.55),(.31,.45)],[(.10,.42),(.185,.25),(.225,.07)],skirt=.075,arm_r=.06,rigid=[(.08,.5,.76,1,-.3,.3,'upperChest'),(.2,.5,.6,.9,.03,.3,'upperChest'),(.33,.6,-.1,.4,-.3,.3,'leftHand'),(-.6,-.33,-.1,.4,-.3,.3,'rightHand')]),
 'briar-matriarch':person(.47,.54,.60,.67,.77,.83,.03,[(.15,.69),(.26,.52),(.33,.37)],[(.08,.45),(.125,.25),(.19,.06)],ra=[(-.15,.69),(-.255,.51),(-.32,.36)],rl=[(-.08,.45),(-.165,.25),(-.20,.06)],arm_r=.06,rigid=[(.11,.6,.755,1,-.4,.3,'upperChest'),(-.6,-.11,.755,1,-.4,.3,'upperChest')]),
 'kiln-titan':person(.36,.44,.53,.63,.74,.77,.25,[(.36,.74),(.45,.56),(.49,.43)],[(.20,.32),(.28,.17),(.31,.06)],nz=.14,arm_r=.13),
 'mountain-ape':person(.38,.46,.55,.65,.74,.77,.25,[(.26,.72),(.36,.50),(.40,.29)],[(.13,.36),(.20,.20),(.23,.05)],nz=.13,arm_r=.12),
 'lava-golem':person(.43,.51,.59,.69,.82,.86,.10,[(.33,.80),(.43,.58),(.435,.40)],[(.16,.38),(.25,.22),(.30,.06)],nz=.04,arm_r=.12),
 'talisman-golem':person(.47,.54,.60,.68,.81,.86,.02,[(.22,.765),(.31,.60),(.37,.485)],[(.11,.44),(.165,.31),(.22,.07)],arm_r=.08)})
R['root-fiend']=R['fiend']; R['golem']=R['talisman-golem']
def beast(joints,end={},flip=False,**o): return dict(kind='beast',j=joints,end=end,**o)
def chain(name,parent,pts):
    out={}
    for i,p in enumerate(pts): out[f'{name}{i+1}']=(parent,p); parent=f'{name}{i+1}'
    return out
def limb(n,parent,pts,parts=('Upper','Lower','Foot')):
    out={}
    for k,p in zip(parts,pts): out[n+k]=(parent,p); parent=n+k
    return out
def quad(b,c,n,h,tail,fl,fr,hl,hr,end,**o): return beast(dict(body=(None,b),chest=('body',c),neck=('chest',n),head=('neck',h),**chain('tail','body',tail),**limb('foreLeft','chest',fl),**limb('foreRight','chest',fr),**limb('hindLeft','body',hl),**limb('hindRight','body',hr)),{f'tail{len(tail)}':end},quad=True,**o)
R.update({
 'stele-tortoise':quad((0,.38,-.05),(0,.38,.20),(.05,.42,.34),(.15,.56,.43),[(0,.30,-.42),(0,.26,-.55),(0,.30,-.70)],[(.22,.30,.24),(.21,.17,.22),(.25,.06,.32)],[(-.25,.30,.24),(-.22,.17,.22),(-.26,.06,.32)],[(.20,.30,-.28),(.19,.17,-.27),(.25,.06,-.31)],[(-.24,.30,-.28),(-.21,.17,-.27),(-.22,.06,-.34)],(0,.35,-.82),rigid=[(-.3,.3,.42,1,-.5,.24,'body')]),
 'jade-monitor':quad((0,.38,-.10),(0,.40,.25),(0,.42,.48),(0,.43,.62),[(0,.38,-.50),(.02,.36,-.76),(.08,.42,-1.04),(.17,.55,-1.27),(.16,.75,-1.33),(.03,.93,-1.20)],[(.20,.34,.22),(.27,.20,.20),(.33,.06,.32)],[(-.20,.34,.40),(-.27,.20,.46),(-.24,.06,.56)],[(.18,.36,-.35),(.25,.20,-.43),(.31,.06,-.50)],[(-.20,.36,-.37),(-.30,.20,-.45),(-.35,.06,-.54)],(-.22,.90,-.95)),
 'frost-pup':quad((-.05,.58,-.15),(-.03,.60,.30),(.02,.65,.52),(.06,.62,.66),[(0,.62,-.62),(.10,.55,-.82),(.30,.40,-.95)],[(.20,.42,.35),(.28,.24,.40),(.36,.10,.58)],[(-.20,.42,.30),(-.30,.24,.35),(-.42,.10,.55)],[(.16,.50,-.42),(.30,.30,-.54),(.42,.10,-.54)],[(-.16,.50,-.38),(-.28,.30,-.45),(-.38,.10,-.46)],(.50,.15,-1.0)),
 'flame-lizard':quad((-.05,.50,-.15),(-.08,.50,.35),(.05,.50,.65),(.20,.50,.82),[(0,.55,-.55),(.03,.52,-.85),(.07,.50,-1.15),(.20,.50,-1.42),(.40,.52,-1.58)],[(.26,.42,.48),(.38,.24,.56),(.48,.08,.66)],[(-.28,.42,.55),(-.38,.24,.62),(-.42,.08,.70)],[(.20,.44,-.32),(.28,.24,-.52),(.36,.08,-.54)],[(-.25,.44,-.32),(-.34,.24,-.52),(-.38,.08,-.57)],(.60,.75,-1.60)),
 'spirit-crane':beast(dict(body=(None,(0,.35,-.1)),chest=('body',(0,.38,.2)),neck1=('chest',(0,.48,.5)),neck2=('neck1',(0,.65,.78)),neck3=('neck2',(0,.77,.97)),head=('neck3',(0,.80,1.15)),tail1=('body',(0,.38,-.5)),tail2=('tail1',(0,.36,-.95)),
   **limb('wingLeft','chest',[(.20,.50,-.15),(.65,.57,-.2),(1.15,.52,-.15),(1.5,.5,-.3)],('','Mid','Tip','Feather')),**limb('wingRight','chest',[(-.20,.50,-.15),(-.65,.57,-.2),(-1.15,.52,-.15),(-1.5,.5,-.3)],('','Mid','Tip','Feather')),
   **limb('legLeft','body',[(.12,.2,-.3),(.12,.1,-.9),(.12,.04,-1.5)],('','Lower','Foot')),**limb('legRight','body',[(-.12,.2,-.3),(-.12,.1,-.9),(-.12,.04,-1.5)],('','Lower','Foot'))),
   dict(head=(0,.77,1.7),tail2=(0,.48,-1.5),wingLeftFeather=(2.0,.48,-.55),wingRightFeather=(-2.0,.48,-.55),legLeftFoot=(.12,.01,-1.7),legRightFoot=(-.12,.01,-1.7)),side=.03),
 'dragon':beast({k:(a,tuple(5*v for v in p)) for k,(a,p) in dict(body=(None,(0,.13,-.09)),chest=('body',(0,.13,-.01)),neck=('chest',(0,.115,.06)),head=('neck',(0,.098,.115)),**chain('tail','body',[(0,.125,-.18),(0,.118,-.28),(0,.108,-.38),(0,.102,-.48),(0,.10,-.58)]),
   **limb('foreLeft','chest',[(.045,.11,0),(.05,.055,-.012),(.05,.015,-.002)]),**limb('foreRight','chest',[(-.045,.11,0),(-.05,.055,-.012),(-.05,.015,-.002)]),**limb('hindLeft','body',[(.045,.11,-.105),(.045,.05,-.118),(.045,.015,-.118)]),**limb('hindRight','body',[(-.045,.11,-.105),(-.045,.05,-.118),(-.045,.015,-.118)]),
   **limb('wingLeft','chest',[(.045,.15,.0),(.28,.165,.012),(.5,.166,.02),(.7,.166,.018)],('','Mid','Tip','Feather')),**limb('wingRight','chest',[(-.045,.15,.0),(-.28,.165,.012),(-.5,.166,.02),(-.7,.166,.018)],('','Mid','Tip','Feather'))).items()},
   dict(head=(0,.45,.95),tail5=(0,.5,-3.5),wingLeftFeather=(4.8,.83,0),wingRightFeather=(-4.8,.83,0)),quad=True,side=.12,rigid=[],H=.035),
 'thunder-saint':beast(dict(body=(None,(-.08,.42,.06)),chest=('body',(-.08,.57,.0)),neck=('chest',(-.06,.70,-.02)),head=('neck',(-.01,.79,.14)),**chain('tail','body',[(-.11,.28,.06),(-.12,.13,.0),(.0,.065,-.07),(.15,.07,-.11),(.32,.11,-.12),(.48,.17,-.12),(.60,.26,-.125)]),
   **limb('left','chest',[(.05,.57,.0),(.20,.46,.0),(.265,.40,.09)],('UpperArm','LowerArm','Hand')),**limb('right','chest',[(-.21,.57,.04),(-.34,.48,.07),(-.355,.40,.20)],('UpperArm','LowerArm','Hand'))),dict(head=(0,.76,.3),tail7=(.66,.42,-.12),leftHand=(.27,.34,.14),rightHand=(-.36,.33,.30)),arms=True),
 'storm-dragon':beast(dict(body=(None,(-.24,.565)),neck1=('body',(-.335,.64)),neck2=('neck1',(-.35,.75)),head=('neck2',(-.27,.83)),**chain('spine','body',[(-.10,.60),(.03,.655),(.17,.655),(.255,.54),(.215,.41),(.07,.345),(-.10,.305),(-.19,.20)]),**chain('tail','spine8',[(-.10,.10),(.05,.088),(.18,.14),(.28,.20)]),
   **limb('foreLeft','body',[(-.17,.555),(-.115,.50),(-.13,.45)]),**limb('foreRight','body',[(-.32,.55),(-.38,.485),(-.43,.485)]),**limb('hindLeft','spine5',[(.20,.375),(.185,.33),(.165,.30)]),**limb('hindRight','spine8',[(-.205,.20),(-.24,.18),(-.275,.16)])),dict(head=(-.13,.81),tail4=(.44,.10)),flat=True),
 'flame-dragon':beast(dict(body=(None,(.05,.66)),neck1=('body',(.095,.73)),neck2=('neck1',(.08,.79)),head=('neck2',(.055,.845)),**chain('spine','body',[(-.10,.69),(-.24,.735),(-.36,.67),(-.38,.55),(-.30,.435),(-.15,.395),(-.01,.355),(.045,.25)]),**chain('tail','spine8',[(-.01,.12),(-.12,.045),(-.26,.035),(-.40,.07),(-.49,.13)]),
   **limb('foreLeft','body',[(.12,.625),(.165,.575),(.205,.54)]),**limb('foreRight','body',[(-.03,.63),(-.085,.60),(-.03,.55)]),**limb('hindLeft','spine8',[(.055,.27),(.10,.235),(.145,.19)]),**limb('hindRight','spine7',[(-.02,.33),(-.05,.30),(-.03,.285)])),dict(head=(.06,.80),tail5=(-.46,.22)),flat=True)})
R['crane']=R['spirit-crane']

def geodesic(p,f,seg,H):
    lo=p.min(0)-3*H; dim=np.ceil((p.max(0)-lo)/H).astype(int)+4; V=np.zeros(dim,bool)
    for u,v in((0,0),(1,0),(0,1),(.5,0),(0,.5),(.5,.5),(.33,.33),(.2,.6),(.6,.2),(.2,.2)): q=p[f[:,0]]*(1-u-v)+p[f[:,1]]*u+p[f[:,2]]*v; V[tuple(((q-lo)/H).astype(int).T)]=1
    V=nd.binary_dilation(V); V=nd.binary_fill_holes(V)|V; ids=[]
    vote=np.zeros(dim,'i1')                              # sculpts are not watertight: whatever two of three slice directions enclose is flesh
    for ax in range(3):
        for i in range(dim[ax]): k=[slice(None)]*3; k[ax]=i; vote[tuple(k)]+=nd.binary_fill_holes(V[tuple(k)])
    V|=vote>1; shell=cKDTree(p)
    for a in seg:                                        # a bone still floating in a hollow is tied to the skin around it
        q=a[::8]; t=p[shell.query(q,6)[1]].reshape(-1,3); q=np.repeat(q,6,0); V[tuple(((np.concatenate([q+(t-q)*u for u in np.linspace(0,1,40)])-lo)/H).astype(int).T)]=1
    for a in seg: s=np.unique(np.clip(((a-lo)/H).astype(int),0,dim-1),axis=0); V[tuple(s.T)]=1; ids.append(s)
    idx=-np.ones(dim,int); idx[V]=np.arange(V.sum()); I=[];K=[];W=[]
    for d in np.ndindex(3,3,3):
        d=np.array(d)-1
        if tuple(d)<=(0,0,0): continue
        a=idx[tuple(slice(max(0,-k),dim[i]-max(0,k)) for i,k in enumerate(d))]; b=idx[tuple(slice(max(0,k),dim[i]-max(0,-k)) for i,k in enumerate(d))]; m=(a>=0)&(b>=0); I.append(a[m]);K.append(b[m]);W.append(np.full(m.sum(),np.linalg.norm(d)*H))
    N=V.sum(); G=coo_matrix((np.concatenate(W),(np.concatenate(I),np.concatenate(K))),(N,N)).tocsr(); at=idx[tuple(((p-lo)/H).astype(int).T)]
    D=np.stack([dijkstra(G,directed=False,indices=idx[tuple(s.T)],min_only=True)[at] for s in ids],1); bad=~np.isfinite(D)
    if bad.any():                                       # loose pieces listen to the nearest bone in open space
        E=np.stack([cKDTree(a).query(p)[0] for a in seg],1); lost=bad.all(1); D[bad]=9; D[lost]=E[lost]
    return D
def smooth(w,p,f,hard,n):
    _,first,inv=np.unique(np.round(p,5),axis=0,return_index=True,return_inverse=True); inv=inv.ravel(); u=w[first]; hu=hard[first]; q=inv[f]; e=np.concatenate([q[:,[0,1]],q[:,[1,2]],q[:,[2,0]]]); M=len(first)
    A=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(M,M)).tocsr(); A.data[:]=1; A=diags(1/np.maximum(1,np.asarray(A.sum(1)).ravel()))@A
    for _ in range(n): v=.4*u+.6*(A@u); v[hu]=u[hu]; u=v
    return u[inv]
line=lambda pts,k=14:np.concatenate([a+(b-a)*np.linspace(0,1,k)[:,None] for a,b in zip(pts,pts[1:])])
def box(p,b): x0,x1,y0,y1,z0,z1=b; return (p[:,0]>x0)&(p[:,0]<x1)&(p[:,1]>y0)&(p[:,1]<y1)&(p[:,2]>z0)&(p[:,2]<z1)
def depth(p,x,y,r=.018):
    for k in range(1,8):
        q=p[np.hypot(p[:,0]-x,p[:,1]-y)<r*k]
        if len(q)>12: return (np.percentile(q[:,2],8)+np.percentile(q[:,2],92))/2
def person_rig(n,S):
    p,f,parts,h,o=raw(n); bi={b:i for i,b in enumerate(ORDER)}; names=np.concatenate([[a]*c for a,_,c in parts]); lab=comps(p,f); C=None
    solid=np.ones(len(p),bool)
    if S.get('npc'):
        solid&=~np.isin(names,['Jian']); C=[(np.flatnonzero(lab==c)) for c in np.unique(lab)]; back=np.median(p[(p[:,1]>.6)&(p[:,1]<.75)&(abs(p[:,0])<.12)][:,2]); core=p[(abs(p[:,1]-.05)<.03)]; zc=np.median(p[(p[:,1]>.1)&(p[:,1]<.16)][:,2]); solid&=(p[:,2]>zc-.085)&(p[:,2]<zc+.12)
    J={}
    for b in ORDER:
        x,y,*z=S['j'][b]; z=z[0] if z and not (S.get('npc') and b in('neck','head')) else None
        if b in('neck','head') and not S.get('npc'): z={'neck':S.get('nz',(depth(p[solid],0,S['j']['upperChest'][1])+S['j']['head'][2])/2),'head':S['j']['head'][2]}[b]
        if S.get('npc') and b in('hips','spine','chest','upperChest','neck','head'): z=zc+(.01 if b=='head' else 0)
        elif z in(None,0): z=depth(p[solid],x,y)
        J[b]=np.array([x,y,z],float)
    ends={b:J[KID[b]] if b in KID else J[b]+(np.array([0,.1,0]) if b=='head' else np.array([0,-.03,.05]) if 'Foot' in b else (J[b]-J[PAR[b]])*.45) for b in ORDER}
    D=geodesic(p[solid],f[solid[f].all(1)] if solid.all() else np.searchsorted(np.flatnonzero(solid),f[solid[f].all(1)]),[J[b]+(ends[b]-J[b])*np.linspace(0,1,40)[:,None] for b in ORDER],.0085 if np.ptp(p[:,0])<.7 else .0105); full=np.zeros((len(p),20)); full[solid]=D
    if not solid.all(): full[~solid]=D[cKDTree(p[solid]).query(p[~solid])[1]]
    w=1/(full+.012)**5; x,y,z=p.T; left=np.array(['left' in b for b in ORDER]); right=np.array(['right' in b for b in ORDER]); w[np.ix_(x<-.02,left)]=0; w[np.ix_(x>.02,right)]=0; w/=w.sum(1,keepdims=True)
    hipy=J['hips'][1]; kneey=(J['rightLowerLeg'][1]+J['leftLowerLeg'][1])/2; side=ss(-.06,.06,x); t=(hipy-y)/(hipy-kneey)
    def cloth(m,k):
        L=k*ss(0,.75,t[m]); g=.6*ss(.8,1.7,t[m]); w[m]=0; w[m,bi['hips']]=1-L
        for s,q in(('left',side[m]),('right',1-side[m])): w[m,bi[s+'UpperLeg']]=L*q*(1-g); w[m,bi[s+'LowerLeg']]=L*q*g
    legs=np.min([cKDTree(line([J[s+'UpperLeg'],J[s+'LowerLeg'],J[s+'Foot']])).query(p)[0] for s in('left','right')],0); arms=np.min([cKDTree(line([J[s+'UpperArm'],J[s+'LowerArm'],J[s+'Hand'],ends[s+'Hand']])).query(p)[0] for s in('left','right')],0)
    hard=np.zeros(len(p),bool)
    def rigid(m,b): w[m]=0; w[m,bi[b]]=1; hard[m]=True
    if S.get('npc'):
        nk=J['neck'][1]; k=ss(nk-.005,nk+.03,y)*(abs(x)<.1); w[:]=w*(1-k[:,None]); w[:,bi['head']]+=k
        for c in C:
            q=p[c]; lo,hi=q.min(0),q.max(0); mid=(lo+hi)/2; wide=max(abs(lo[0]),abs(hi[0]))
            if names[c[0]]=='Jian': rigid(c,'rightHand')
            elif lo[1]>nk+.05 and mid[2]>zc-.09 and wide<.21 and abs(mid[0])<.07: rigid(c,'head')
            elif mid[2]<zc-.115 or(mid[2]<zc-.05 and lo[1]>.42 and((abs(q[q[:,1]>.8][:,0]).max(initial=0)>.085) or mid[1]<.72) and hi[1]>.6) or(lo[1]>.74 and wide>.12): rigid(c,'upperChest')
            elif mid[2]<zc-.04 and lo[1]>.42 and hi[1]>.78: k=ss(nk-.09,nk+.03,y[c]); w[c]=0; w[c,bi['head']]=k; w[c,bi['upperChest']]=1-k
            elif hi[1]<.65 and lo[1]>.39 and wide<.135 and hi[1]-lo[1]<.2 and arms[c].mean()>.04: cloth(c,.3)
            elif lo[1]<.36 and hi[1]>.40 and np.percentile(legs[c],70)>.05: m=c[y[c]<hipy]; cloth(m,.95)
    elif S['skirt']:
        m=(y<hipy)&(legs>S['skirt'])&(arms>S['arm_r'])
        if 'sleeve' in S: sx,sy=S['sleeve']; sl=(abs(x)>sx)&(y>sy)&(y<J['leftLowerArm'][1]); m&=~sl; w[np.ix_(sl,[bi[s+q] for s in('left','right') for q in('UpperLeg','LowerLeg','Foot')]+[bi['hips'],bi['spine']])]*=.01
        cloth(m,.8)
    for b in S['rigid']: rigid(box(p,b[:6]),b[6])
    if S.get('npc'):                                     # tassels and torn hems hang from the nearest cloth, buckles sit still on it
        big=np.zeros(len(p),bool); small=[]
        for c in C:
            size=np.ptp(p[c],axis=0).max()
            if hard[c].all(): continue
            if size>.16 and len(c)>40: big[c]=True
            else: small.append((c,size))
        ref=np.flatnonzero(big); tree=cKDTree(p[ref])
        for c,size in small:
            limb=min(legs[c].mean(),arms[c].mean())<.05 or p[c][:,1].max()<.17
            if limb: w[c]=w[c].mean(0) if size<.05 else w[c]; hard[c]=size<.05
            elif size<.05: w[c]=w[ref[tree.query(p[c].mean(0),6)[1]]].mean(0); hard[c]=True
            elif p[c][:,1].max()<.42 and legs[c].mean()>.05: w[c]=w[ref[tree.query(p[c],3)[1]]].mean(1)
    w=np.maximum(w,0); w/=w.sum(1,keepdims=True); w=smooth(w,p,f,hard,10)
    B={b:np.eye(3) for b in ORDER}; rest={}
    if S['std']:
        for b in ORDER:
            for key,v in STD.items():
                if b.endswith(key): v=np.array(v)*[1 if b[0]=='l' else -1,1,1]; B[b]=align(v,J[KID[b]]-J[b]); rest[KID[b]]=v/np.linalg.norm(v)*np.linalg.norm(J[KID[b]]-J[b])
            if b.endswith('Hand'): B[b]=B[PAR[b]]
    loc={b:(rest[b] if b in rest else J[b]-J[PAR[b]]) if b in PAR else J[b].copy() for b in ORDER}
    foot=lambda s:sum((loc[b] for b in('hips',s+'UpperLeg',s+'LowerLeg',s+'Foot')),np.zeros(3))[1]
    loc['hips'][1]+=np.mean([J[s+'Foot'][1]-foot(s) for s in('left','right')])
    save(n,ORDER,PAR,J,loc,B,w,h,o)
def beast_rig(n,S):
    p,f,parts,h,o=raw(n); order=list(S['j']); J={}; pts={}
    for b in order: q=S['j'][b][1]; J[b]=np.array(q if len(q)==3 else(*q,depth(p,*q,.025)),float)
    PA={b:S['j'][b][0] for b in order}; bi={b:i for i,b in enumerate(order)}
    base=lambda b:b.rstrip('0123456789')
    for b in order:
        kid=[k for k in order if PA[k]==b and(base(k)==base(b) or(b in('body','chest') and k in('chest','neck','neck1')) or(base(b)=='neck' and k=='head') or(k=='tail1' and base(b)=='spine') or any(b.startswith(q) and k.startswith(q) for q in('foreL','foreR','hindL','hindR','wingL','wingR','legL','legR','leftU','leftL','rightU','rightL') if q[:4]==k[:4] and not k.startswith('tail')) or(b[:4]==k[:4] and b[:4] in('left','righ')))]
        e=S['end'].get(b)
        if e is not None and len(e)==2: e=(*e,depth(p,*e,.03))
        e=[np.array(e,float)] if e is not None else [J[k] for k in kid] or [J[b]+(np.array([0,-.06,.05])*(1 if n!='dragon' else 1.5) if b.endswith('Foot') and 'quad' in S else (J[b]-J[PA[b]])*.6)]
        pts[b]=np.concatenate([J[b]+(q-J[b])*np.linspace(0,.95,40)[:,None] for q in e])
        if b=='body' and 'tail1' in S['j'] and PA['tail1']=='body': pts[b]=np.concatenate([pts[b],J[b]+(J['tail1']-J[b])*np.linspace(0,.8,30)[:,None]])
    D=geodesic(p,f,[pts[b] for b in order],S.get('H',max(np.ptp(p,axis=0))/150)); w=1/(D+.02)**4; x,y,z=p.T
    if 'flat' not in S and 'arms' not in S:
        m=S.get('side',.015)
        for i,b in enumerate(order):
            if 'Left' in b: w[x<-m,i]=0
            if 'Right' in b: w[x>m,i]=0
    if 'quad' in S:
        k=.12 if n!='dragon' else .1
        for i,b in enumerate(order):
            if b.startswith(('fore','hind')): w[y>J[b][1]+k,i]=0
        for leg in {b[:-5] for b in order if b.endswith('Upper')}:
            a=[J[leg+q] for q in('Upper','Lower','Foot')]; a.append(a[-1]+np.array([0,-.06,.05])); far=cKDTree(line(a)).query(p)[0]; w[:,[bi[b] for b in order if b.startswith(leg)]]*=np.where(y>J[leg+'Foot'][1]+.06,np.clip((.21-far)/.09,0,1)**2,1)[:,None]
    if 'flat' in S or 'arms' in S:                        # legs of a serpent only move what lies around them
        for i,b in enumerate(order):
            if b.startswith(('fore','hind','left','right')): far=cKDTree(pts[b]).query(p)[0]; r=.05 if 'flat' in S else .11; w[:,i]*=np.clip((r*1.6-far)/r,0,1)**2
    w=np.maximum(w,1e-12); hard=np.zeros(len(p),bool)
    for b in S.get('rigid',[]): m=box(p,b[:6]); w[m]=0; w[m,bi[b[6]]]=1
    w/=w.sum(1,keepdims=True); w=smooth(w,p,f,hard,24 if len(p)>9000 else 5)
    save(n,order,{k:v for k,v in PA.items() if v},J,{b:J[b]-(J[PA[b]] if PA[b] else 0) for b in order},{b:np.eye(3) for b in order},w,h,o)
def save(n,order,par,J,loc,B,w,h,o):
    k=np.argsort(-w,1)[:,:4]; q=np.take_along_axis(w,k,1); q[q<.004]=0; q/=q.sum(1,keepdims=True); k[q==0]=0
    json.dump(dict(height=h,origin=o.tolist(),joints=[dict(name=b,parent=par.get(b),t=(np.asarray(loc[b])*h).tolist()) for b in order],bind=[B[b].T.ravel().tolist() for b in order],at=[(J[b]*h).tolist() for b in order]),open(f'rig/{n}.json','w'))
    np.concatenate([k.astype('f4'),q.astype('f4')],1).tofile(f'rig/{n}.w'); print('RIG',n,len(order),'bones',flush=True)
if __name__=='__main__':
    os.makedirs('rig',exist_ok=True)
    for n in sys.argv[1:]: (person_rig if R[n]['kind']=='person' else beast_rig)(n,R[n])

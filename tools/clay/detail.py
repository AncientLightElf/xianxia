# Texel-level finish: fur strands, feather barbs, scales and stone grain grown along the sculpted relief, written to colour, normal, roughness and glow maps.
import numpy as np,cv2
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree
from scipy.ndimage import distance_transform_edt
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def flow(p,f,n):
    # tangent along which the normals vary least: the direction of the sculpted locks
    e=np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]); dn=n[e[:,0]]-n[e[:,1]]; L=(p[e[:,0]]-p[e[:,1]]); w=1/(np.linalg.norm(L,axis=1)+1e-6); N=len(p)
    M=np.zeros((N,3,3)); o=dn[:,:,None]*dn[:,None,:]*w[:,None,None]
    for i in(0,1): np.add.at(M,e[:,i],o)
    A=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(N,N)).tocsr(); deg=np.asarray(A.sum(1)).ravel()+1; M=M.reshape(N,9)
    for _ in range(8): M=(M+A@M)/deg[:,None]
    M=M.reshape(N,3,3); tr=np.trace(M,axis1=1,axis2=2)[:,None,None]+1e-9; M=M/tr
    d=np.array([0,-.45,-1.]); q=np.cross(n,d); q/=np.linalg.norm(q,axis=1,keepdims=True)+1e-6
    M=M+.12*q[:,:,None]*q[:,None,:]+3*n[:,:,None]*n[:,None,:]; v=np.linalg.eigh(M)[1][:,:,0]
    for _ in range(4):                     # sign-free smoothing
        O=(v[:,:,None]*v[:,None,:]).reshape(N,9); O=(O+A@O)/deg[:,None]; v=np.linalg.eigh(O.reshape(N,3,3))[1][:,:,2]
    v-=(v*n).sum(1,keepdims=True)*n; return v/(np.linalg.norm(v,axis=1,keepdims=True)+1e-6)
def smooth(p,f,n):
    e=np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]); A=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(len(p),len(p))).tocsr(); M=n.copy()
    for _ in range(25): M=A@M; M/=np.linalg.norm(M,axis=1,keepdims=True)+1e-9
    return M
def noise3(p,s,seed):
    r=np.random.default_rng(seed); v=0
    for _ in range(6): k=r.normal(size=3)*s; v=v+np.sin(p@k+r.uniform(0,6.3))
    return v/6
def cells(p,s,seed=0):
    # distance between the nearest two jittered lattice points: thin borders around irregular scales
    q=p*s; b=np.floor(q); f1=np.full(len(q),9.);f2=f1.copy();id_=f1*0
    for d in np.ndindex(3,3,3):
        c=b+np.array(d)-1; h=np.sin(c@np.array([[127.1,311.7,74.7],[269.5,183.3,246.1],[113.5,271.9,124.6]]).T)*43758.5453; r=np.linalg.norm(c+.5+.38*(h-np.floor(h)-.5)*2-q,axis=1); id_=np.where(r<f1,(h-np.floor(h))[:,0],id_); f2=np.where(r<f1,f1,np.minimum(f2,r)); f1=np.minimum(f1,r)
    return f1,f2-f1,id_
def detail(n,p,f,N,cav,lab,P,size,out):
    from specs import SPECS; from paint import spots
    spec=SPECS[n]; p=p.astype('d'); N=N.astype('d'); ok=np.linalg.norm(P,axis=2)>1e-6; Q=P[ok].astype('d'); ix=cKDTree(p).query(Q,workers=2)[1]; L=lab[ix]; stray={}
    for l,(centre,r,to) in spec.get('keep',{}).items():      # a label that leaked along a seam returns to its neighbour
        m=(L==l)&(np.linalg.norm(Q-centre,axis=1)>r); L[m]=to; stray[to]=m
    V=np.zeros(P.shape); V[ok]=flow(p,f,N)[ix]
    du=np.zeros(P.shape);dv=np.zeros(P.shape); du[:,1:-1]=(P[:,2:]-P[:,:-2])/2; dv[1:-1]=(P[2:]-P[:-2])/2
    step=np.median(np.linalg.norm(du,axis=2)[ok]); lim=4*step; bad=(np.linalg.norm(du,axis=2)>lim)|(np.linalg.norm(dv,axis=2)>lim)|~ok
    # surface direction -> texel direction through the inverse metric
    E,F,G=(du*du).sum(2),(du*dv).sum(2),(dv*dv).sum(2); a,b=(V*du).sum(2),(V*dv).sum(2); D=E*G-F*F+1e-20; tu,tv=(a*G-b*F)/D,(b*E-a*F)/D; ln=np.hypot(tu,tv)+1e-9; tu,tv=np.where(bad,0,tu/ln),np.where(bad,0,tv/ln)
    print('bad share',n,bad[ok].mean().round(3),'step',step.round(5)); texel=np.sqrt(np.median(np.sqrt(np.maximum(E*G-F*F,0))[~bad])); r=np.random.default_rng(5); yy,xx=np.mgrid[0:size,0:size].astype('f')
    near=distance_transform_edt(bad,return_distances=False,return_indices=True)     # chart borders continue the strands beside them
    def lic(w,steps,seed):
        g=cv2.GaussianBlur(np.random.default_rng(seed).normal(size=(size,size)).astype('f'),(0,0),w) if w else np.random.default_rng(seed).normal(size=(size,size)).astype('f'); acc=g.copy(); cnt=np.ones_like(g)
        for sg in(1,-1):
            x,y=xx.copy(),yy.copy(); px,py=tu.astype('f'),tv.astype('f')
            for _ in range(steps):
                x+=sg*px; y+=sg*py; on=(px!=0)|(py!=0); acc+=on*cv2.remap(g,x,y,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT); cnt+=on
                qx=cv2.remap(tu.astype('f'),x,y,cv2.INTER_NEAREST); qy=cv2.remap(tv.astype('f'),x,y,cv2.INTER_NEAREST); s=np.sign(qx*px+qy*py); s[s==0]=1; px,py=qx*s,qy*s
        acc=(acc/np.sqrt(cnt))[near[0],near[1]]; return acc/(acc[ok].std()+1e-9)
    fine,coarse=lic(0,14,1),lic(1.1,22,2); h=np.zeros(len(Q)); tone=np.zeros(len(Q)); rough=np.zeros(len(Q))
    ft,ct=fine[ok],coarse[ok]
    from materials import KIND,kind as kind_of
    tex=spec.get('texture',{}); cv=cav[ix]; rt=np.tanh(.8*cv[:,1]+.45*cv[:,0]); v1,v2,v3=noise3(Q,3.2,21),noise3(Q,13,22),noise3(Q,48,23); Ny=smooth(p,f,N)[ix,1]
    tone+=.20*v1+.15*v2+.06*v3; warm=.07*noise3(Q,5,24)+.05*noise3(Q,19,25); red=np.zeros(len(Q)); base=np.full(len(Q),.7); lo=np.full(len(Q),.04); hi=np.ones(len(Q)); metal=np.zeros(len(Q))
    for l in np.unique(L):
        m=L==l; kind=kind_of(n,l,tex); k=tex.get(l,(0,1))[1]; metal[m],base[m],lo[m],hi[m]=KIND[kind]; q=Q[m]; F_,C_,R_=ft[m],ct[m],rt[m]
        if kind=='fur': h[m]=k*(.55*F_+.8*C_); tone[m]+=k*(.06*F_+.075*C_)+.17*R_; rough[m]=.03*C_-.04*R_; warm[m]-=.05*R_
        elif kind=='hair': h[m]=k*(.5*F_+.8*C_); tone[m]+=k*(.05*F_+.07*C_)+.10*R_; rough[m]=.03*C_
        elif kind=='feather': h[m]=k*(.35*F_+.45*C_); tone[m]+=k*(.045*F_+.055*C_)+.13*R_; rough[m]=.03*C_-.03*R_
        elif kind=='horn' or kind=='straw' or kind=='leaf': h[m]=k*.5*C_; tone[m]+=k*.05*C_+.12*R_; rough[m]=.04*C_-.05*R_
        elif kind=='silk':
            w=np.sin(q@np.array([1900,300,200.]))*np.sin(q@np.array([-200,1900,400.])); g=ss(.25,.5,np.sin(62*q[:,0]+2*np.sin(31*q[:,1]))*np.sin(62*q[:,1]+2*np.sin(31*(q[:,0]+q[:,2]))))
            h[m]=k*(.2*w+.2*C_)+.12*g; tone[m]+=k*(.015*w+.025*C_)+.022*g+.07*R_; rough[m]=-.05*g+.05*v2[m]
        elif kind=='linen': w=np.sin(q@np.array([1300,200,150.]))+np.sin(q@np.array([-150,1300,250.])); h[m]=k*(.22*w+.25*C_); tone[m]+=k*(.02*w+.03*C_)+.10*R_; rough[m]=-.04*R_+.04*v2[m]
        elif kind in('metal','mirror'): e=noise3(q,160,9); h[m]=k*(.22*C_+.15*e); tone[m]+=.03*C_+.03*e+.20*R_-.1*v1[m]; rough[m]=.05*v2[m]+.02*C_-.09*R_; warm[m]*=.5
        elif kind=='lacquer': h[m]=.12*C_; tone[m]+=.02*C_+.16*R_; rough[m]=.05*v2[m]-.05*R_
        elif kind=='leather': c1,e,i=cells(q,240/k); g=ss(.02,.3,e); h[m]=.9*g; tone[m]+=.07*(g-.8)+.12*R_; rough[m]=.06*(1-g)-.05*R_+.05*v2[m]
        elif kind=='bark': h[m]=k*(1.2*C_+.35*v3[m]); tone[m]+=k*(.10*C_+.04*F_)+.14*R_; rough[m]=-.05*R_
        elif kind=='scale':
            c1,e,i=cells(q,85/k); g=ss(.02,.22,e); h[m]=1.5*g-.7*c1; tone[m]+=.14*(g-.8)+.11*(i-.5)+.09*R_+.16*ss(-.05,-.7,Ny[m])-.16*ss(.25,.9,Ny[m]); rough[m]=.10*(1-g)+.12*(i-.5)-.03*R_; warm[m]+=.05*(i-.5)
        elif kind=='rock': sp=ss(.75,1.0,1-cells(q,150,2)[0]); h[m]=k*1.2*(.5*noise3(q,120,1)+.35*noise3(q,260,2)+.1*r.normal(size=m.sum())); tone[m]+=k*(.07*v3[m]+.06*(sp-.2))+.13*R_; rough[m]=.04*v2[m]-.04*R_
        elif kind=='skin': c1,e,i=cells(q,420); h[m]=.35*ss(.02,.35,e); tone[m]=.35*tone[m]+.03*R_; red[m]=.05*v2[m]-.045*np.minimum(R_,0)+.02; rough[m]=.05*v2[m]-.02*R_; warm[m]*=.3
        if l=='bronze': patina=np.zeros(len(Q)); patina[m]=.32*ss(.0,-.9,R_)*ss(-.3,.4,v2[m]); red-=patina*.35
    H=np.zeros((size,size)); H[ok]=h; T=np.zeros((size,size)); T[ok]=tone
    f_c=out+n+'_c.png'; A=cv2.imread(f_c).astype('d')[...,::-1]/255
    for to,m in stray.items():
        from specs import hexc
        c=A[ok]; m=m|((L==to)&(c[:,1]>c[:,0]*1.08)&(c[:,1]>c[:,2]*1.02)); c[m]=hexc(spec['pal'][to][0]); A[ok]=c
    c=A[ok]*np.clip(1+1.35*tone,.45,1.6)[:,None]*np.stack([1+warm*.5+red,1-red*.35,1-warm*.6-red*.35],1)
    for l,(light,sat) in spec.get('tone',{}).items(): m=L==l; grey=c[m]@np.array([.3,.59,.11]); c[m]=(grey[:,None]+(c[m]-grey[:,None])*sat)*light
    top,low=c.max(1,keepdims=True),c.min(1,keepdims=True); sat=(top-low)/np.maximum(top,1e-6); c=top-(top-c)*np.where(sat>.55,.55+.6*(sat-.55),sat)/np.maximum(sat,1e-6)      # pigments, not primaries
    top=c.max(1,keepdims=True); c*=np.where(top>.7,.7+.17*np.tanh((top-.7)/.25),top)/np.maximum(top,1e-6); c+=.045*np.maximum(0,1-top*3)**2                                  # no blown whites, no crushed blacks
    c=spots(Q,None,c,spec,p); A[ok]=c; cv2.imwrite(f_c,np.clip(A[...,::-1]*255,0,255).astype('u1'))
    f_n=out+n+'_n.png'; B=cv2.imread(f_n).astype('d')[...,::-1]; s=B.shape[0]; B=B/127.5-1; H2=cv2.resize(cv2.GaussianBlur(H,(0,0),.6),(s,s),interpolation=cv2.INTER_AREA); gx=cv2.Sobel(H2,cv2.CV_64F,1,0,ksize=1)/2; gy=cv2.Sobel(H2,cv2.CV_64F,0,1,ksize=1)/2; edge=cv2.resize(bad.astype('f'),(s,s))>.01; gx[edge]=0;gy[edge]=0
    B[...,0]-=.17*np.clip(gx,-2.5,2.5); B[...,1]+=.17*np.clip(gy,-2.5,2.5); B/=np.linalg.norm(B,axis=2,keepdims=True)+1e-9; cv2.imwrite(f_n,((B[...,::-1]+1)*127.5).round().clip(0,255).astype('u1'))
    f_m=out+n+'_m.png'; M=cv2.imread(f_m); rg=np.clip(base+rough,lo,hi)
    if spec.get('spots'):                  # wet eyes and noses
        w=ss(.2,.6,spots(Q,None,np.zeros((len(Q),3)),dict(spots=[(k_,a_,x_,y_,r_,'#ffffff') for k_,a_,x_,y_,r_,_ in spec['spots']]),p).max(1)); rg=rg*(1-w)+.14*w
    for ch,v in((1,rg),(0,metal)): Z=np.zeros((size,size)); Z[ok]=v; M[...,ch]=np.clip(255*cv2.resize(Z[near[0],near[1]] if ch else Z,(M.shape[1],M.shape[0]),interpolation=cv2.INTER_AREA),0,255)
    cv2.imwrite(f_m,M)
    if 'glow' in spec:
        g=spec['glow'](p,N,cav,lab)[ix]; Z=np.zeros(P.shape); Z[ok]=g*np.clip(1+.5*noise3(Q,90,8),.3,1.5)[:,None]; Z=cv2.resize(cv2.dilate(Z.astype('f'),np.ones((5,5))) if 0 else Z.astype('f'),(512,512),interpolation=cv2.INTER_AREA); cv2.imwrite(out+n+'_e.png',np.clip(Z[...,::-1]*255,0,255).astype('u1'))
    print('DETAIL',n,'texel',round(texel*1000,2),'mm/unit',flush=True)

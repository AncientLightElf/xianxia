import sys,numpy as np,cv2
def view(p,n,c,a,W,cx,cy,half,rad=1):
    s,k=np.sin(np.radians(a)),np.cos(np.radians(a)); u=p[:,0]*k-p[:,2]*s; z=p[:,0]*s+p[:,2]*k; nx=n[:,0]*k-n[:,2]*s; nz=n[:,0]*s+n[:,2]*k
    l=np.clip(.25+.55*np.clip(.5*nx+.6*n[:,1]+.62*nz,0,1)+.25*np.clip(nz,0,1),0,1)
    X=((u-cx)/half*.5+.5)*W;Y=(.5-(p[:,1]-cy)/half*.5)*W; k=nz>-.2; o=np.argsort(z[k]); X,Y,q=X[k][o].astype(int),Y[k][o].astype(int),(np.clip(c[k][o]*l[k][o][:,None],0,1)*255).astype(np.uint8)[:,::-1]
    im=np.full((W,W,3),70,np.uint8)
    for dx in range(-rad,rad+1):
        for dy in range(-rad,rad+1):
            x,y=X+dx,Y+dy; m=(x>=0)&(x<W)&(y>=0)&(y<W); im[y[m],x[m]]=q[m]
    return im
def grid(im,cx,cy,half,st=.05):
    W=len(im)
    for i in range(-40,41):
        x=int(((i*st-cx)/half*.5+.5)*W); y=int((.5-(i*st-cy)/half*.5)*W); c=(255,200,0) if i%2==0 else (110,110,110)
        if 0<=x<W: cv2.line(im,(x,0),(x,W),c,1); cv2.putText(im,'%.1f'%(i*st) if i%2==0 else '',(x+1,W-4),0,.38,(0,255,255),1)
        if 0<=y<W: cv2.line(im,(0,y),(W,y),c,1); cv2.putText(im,'%.1f'%(i*st) if i%2==0 else '',(1,y-1),0,.38,(0,255,255),1)
    return im
if __name__=='__main__':
    rows=[]
    for spec in sys.argv[2:]:
        n,*an=spec.split(':'); d=np.load(n+'.npz'); p,N=d['p'],d['n']; c=np.clip(.75+.22*d['cav'][:,1:2]+.1*d['cav'][:,:1],0,1)*np.ones((1,3)); h=max(.52,np.abs(p[:,[0,2]]).max()*1.02 if len(an)and 'w' in an else .52); an=[int(a) for a in an if a!='w'] or [0,180]
        rows.append(np.hstack([grid(view(p,N,c,a,800,0,.5,h,1 if len(p)>40000 else 3),0,.5,h) for a in an]))
    cv2.imwrite(sys.argv[1],np.vstack(rows))

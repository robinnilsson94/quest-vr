import numpy as np, sys
def readhdr(fn):
    f=open(fn,'rb'); 
    while f.readline().strip(): pass
    _,h,_,w=f.readline().split(); h,w=int(h),int(w); d=np.frombuffer(f.read(),np.uint8); o=np.zeros((h,w,4),np.uint8); i=0
    for y in range(h):
        i+=4
        for c in range(4):
            x=0
            while x<w:
                n=int(d[i]); i+=1
                if n>128: n-=128; o[y,x:x+n,c]=d[i]; i+=1
                else: o[y,x:x+n,c]=d[i:i+n]; i+=n
                x+=n
    e=np.ldexp(1.0,o[...,3].astype(int)-136); return (o[...,:3]*e[...,None]).astype(np.float32)
if __name__=='__main__':
    h=readhdr('dl/ph/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky_8k.hdr'); np.save('sky.npy',h)
    l=h.mean(2); y,x=np.unravel_index(l.argmax(),l.shape); print(h.shape,'max',l.max(),'at elev',90-y/h.shape[0]*180,'u',x/h.shape[1])
    for e in (0.5,2,5,10,20,40,70): r=h[int((90-e)/180*h.shape[0])]; print(e,np.median(r,0).round(3),r.max(0).round(2))
    from PIL import Image
    t=h*0.8; t=t/(1+t*0.3); Image.fromarray((np.clip(t,0,1)**(1/2.2)*255).astype('uint8')).save('sheet.png')

import sys,cv2,numpy as np
src,dst=sys.argv[1],sys.argv[2]
g=cv2.imread(src,0)
g=cv2.resize(g,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
b=(g<150).astype(np.uint8)*255  # text white on black
for k in [(80,1),(1,80)]:
    ker=cv2.getStructuringElement(cv2.MORPH_RECT,k)
    lines=cv2.morphologyEx(b,cv2.MORPH_OPEN,ker)
    b=cv2.subtract(b,lines)
cv2.imwrite(dst,255-b)

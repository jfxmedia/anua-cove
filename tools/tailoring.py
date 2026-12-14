"""Camp collar, ease in the cotton and open, uneven cut edges."""
from collections import Counter
from math import sin, cos, exp
from random import Random
import numpy as np


def tailor(data, shirt):
    points, uv, faces, weights = data
    uniform = Random(131 if shirt else 993).uniform
    if shirt:
        # Ease out the waist and let slack fold vertically over the belt.
        for i,(x,y,z) in enumerate(points):
            amount = min(1,max(0,(1.37-y)/.35)) if abs(x)<.211 else 0
            slack = .085+.041*sin(57*x+4*y)+.029*cos(68*z-7*y)
            points[i] += [x*amount*slack, .008*sin(39*x-3*z)*amount, z*amount*(slack+.02)]
            if y < .924: points[i,1]+=.009
    p, tex, w = list(points), list(uv), list(weights)
    edges = Counter(tuple(sorted((i,j))) for q in faces for (i,_),(j,_) in zip(q,q[1:]+q[:1]))
    patches = []

    def add(point, st, weight):
        p.append(point)
        tex.append(st)
        w.append(weight)
        return len(p)-1, len(tex)-1

    # Reuse the original surface at the seam, carry its weights through
    # each subdivision and split the lower edge into small thread bundles.
    for q in faces:
        for (i,ti),(j,tj) in zip(q,q[1:]+q[:1]):
            if edges[tuple(sorted((i,j)))] != 1: continue
            x,y,z = (p[i]+p[j])*.5
            sleeve = shirt and abs(x)>.25 and 1.23 < y < 1.33
            if not sleeve and y > (.927 if shirt else .65): continue
            length=np.linalg.norm(p[i]-p[j])
            count=max(2, round(length/.006))
            for k in range(count+1):
                t=k/count
                a=p[i]*(1-t)+p[j]*t
                st=tex[ti]*(1-t)+tex[tj]*t
                weight=w[i]*(1-t)+w[j]*t
                u,_,v=a
                # The lost cloth is concentrated in small snags, not a sawtooth.
                torn=exp(-((u-.072)**2+(v-.144)**2)*880)+exp(-((u+.119)**2+(v+.15)**2)*1120)
                drop=.013+.003*sin(50*u+19*v)+.004*cos(41*v-9*u)+.003*sin(126*u-44*v)
                drop+=uniform(-.004,.004) if 0<k<count else 0
                drop=max(.001,drop-.024*torn)
                if sleeve:drop*=.74
                d=np.array([np.sign(x)*.74 if sleeve else u*.26, -.78 if sleeve else -1., v*.47])
                # Use short UV extensions at some seams that end at the atlas border.
                tip=a+drop*d
                b=add(a,st,weight)
                e=add(tip,st+[.006*drop/.014,.002],weight)
                if k:
                    patches.append([prev,b,e,end])
                if 0<k<count and uniform(0,1)<(.17 if sleeve else .23):
                    loose=uniform(.004,.018)
                    fray=tip+d*loose
                    fray[0]+=uniform(-.005,.005)
                    f=add(tip+[.0009,0,.0011],st,weight)
                    h=add(fray,st+[.003,.001],weight)
                    patches.append([e,f,h])
                prev,end=b,e

    if shirt:
        # Each folded lapel uses skin weights sampled at the corresponding
        # point of the fitted shirt, so it follows the moving shoulders.
        for side in (-1,1):
            flap=[]
            for x,y,z in [(.013,1.448,-.108),(.073,1.492,-.073),(.122,1.464,-.057),
                          (.088,1.405,-.13),(.063,1.361,-.144),(.036,1.412,-.122)]:
                a = np.array([x*side,y,z])
                near = np.argsort(np.sum((points-a)**2,axis=1))[:4]
                weight = weights[near].mean(axis=0)
                flap.append(add(a, np.array([.26+x*side, .22+y-1.42]), weight))
            for tri in [(0,1,5),(1,2,3),(1,3,5),(3,4,5)]:
                patches.append([flap[k] for k in tri])
    return np.array(p),np.array(tex),faces+patches,np.array(w)

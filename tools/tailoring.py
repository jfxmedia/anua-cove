"""Camp collar, ease in the cotton and open, uneven cut edges."""

from collections import Counter
from math import sin, cos, exp
from random import Random
import numpy as np


def smooth(a, b, x):
    f = min(1.0, max(0.0, (x - a) / (b - a)))
    return f * f * (3.0 - 2.0 * f)


def camp_shirt(data, bones):
    """A loose cotton back panel suspended from the shoulder blades."""
    p, _, _, w = data
    for i, (x, y, z) in enumerate(p):
        side = abs(x)
        sign = 'L' if x < 0 else 'R'
        if y > 1.215 and side > 0.15:
            # At the armpit the source jumps between torso and arm weights
            # across a single edge. Spread the load along the sleeve seam.
            seam = smooth(0.15, 0.18, side) * (1 - smooth(0.215, 0.259, side))
            seam *= smooth(1.225, 1.29, y) * (1 - smooth(1.352, 1.41, y))
            if seam:
                arm = smooth(0.156, 0.222, side)
                mix = np.zeros_like(w[i])
                mix[bones.index('Chest')] = (1 - arm) * 0.92
                mix[bones.index('Clavicle' + sign)] = (1 - arm) * 0.08
                mix[bones.index('Arm' + sign)] = arm
                w[i] = w[i] / w[i].sum() * (1 - seam) + mix * seam
        if y > 1.352 or side > 0.223:
            continue
        # Preserve the upper chest, then let the side seams hang nearly
        # straight. Ease the lumbar hollow without flaring out the tail.
        drape = (1 - smooth(1.232, 1.352, y)) * (1 - smooth(0.163, 0.223, side))
        waist = exp(-(((y - 1.106) / 0.129) ** 2))
        hem = 1 - smooth(0.928, 1.07, y)
        back = smooth(-0.04, 0.059, z)
        fullness = 0.0028 * sin(70 * x + 6 * y) + 0.0018 * sin(122 * x - 5 * y + sin(15 * y))
        p[i, 0] *= 1 + drape * (0.078 + 0.089 * waist - 0.050 * hem + 0.012 * cos(63 * z - 5 * y))
        if z > 0:
            # A shallow centre pleat flattens toward the lower hem.
            pleat = 0.005 * exp(-((x / 0.019) ** 2)) * smooth(0.9, 1.24, y)
            lumbar = exp(-(((y - 1.111) / 0.099) ** 2))
            p[i, 2] += drape * (
                z * (0.148 + 0.115 * waist + 0.251 * lumbar - 0.208 * hem)
                + back * (1.22 * fullness + pleat + 0.006 * exp(-(((y - 1.1) / 0.033) ** 2)))
            )
        else:
            p[i, 2] += drape * (0.067 * z - fullness * (1 - back))
        # Rounded, worn shirttail. Lightly follow the lifting thigh toward
        # the front, while the rear panel falls across the seat.
        roll = 1 - smooth(0.904, 1.055, y)
        p[i, 1] += roll * (
            -0.044 - 0.015 * back + 0.026 * (side / 0.195) ** 3 + 0.004 * sin(34 * x - 11 * z)
        )
        if y < 1.165:
            upper = smooth(1.03, 1.165, y)
            w[i] *= upper / w[i].sum()
            follow = roll * (0.52 - 0.326 * back) * smooth(0.007, 0.097, side)
            w[i, 0] += (1 - upper) * (1 - follow)
            w[i, bones.index('Thigh' + sign)] += follow


def split_panels(points, uv, faces):
    """Divide the sparse cargo panels while retaining shared edges and UV seams."""

    def split(source, channel):
        out = list(source)
        edges, panels = {}, []
        for q in faces:
            ids = [item[channel] for item in q]
            centre = len(out)
            out.append(source[ids].mean(axis=0))
            mid = []
            for a, b in zip(ids, ids[1:] + ids[:1]):
                key = tuple(sorted((a, b)))
                if key not in edges:
                    edges[key] = len(out)
                    out.append((source[a] + source[b]) * 0.5)
                mid.append(edges[key])
            panels.extend((k, mid[j], centre, mid[j - 1]) for j, k in enumerate(ids))
        return np.array(out), panels

    p, panels = split(points, 0)
    tex, coords = split(uv, 1)
    return p, tex, [list(zip(a, b)) for a, b in zip(panels, coords)]


def walking_shorts(data, bones):
    """Cut above the knee, with a continuous seat tapering into two legs."""
    p, uv, polys, w = data
    polys = [face for face in polys if min(p[i, 1] for i, t in face) > 0.56]
    p, uv, polys = split_panels(p, uv, polys)
    w = np.zeros((len(p), len(bones)))
    for i, (x, y, z) in enumerate(p):
        # Keep the rear panel under the untucked tail. The inset at the
        # waistband blends smoothly into the legs below the seat.
        high = smooth(0.722, 0.925, y)
        leg = 1 - smooth(0.652, 0.783, y)
        inner = 1 - smooth(0.018, 0.094, abs(x))
        p[i, 0] = x * (1 - 0.164 * high) + leg * (x - np.sign(x) * 0.136) * 0.079
        p[i, 2] = z * (1 - 0.24 * high) + leg * (z + 0.018) * 0.14
        # Room over the hamstrings and the inside of the thigh when
        # the knee bends. Modest cuff influence follows the upper shin.
        cuff = 1 - smooth(0.575, 0.68, y)
        p[i, 2] += (0.009 * leg + 0.007 * cuff) * smooth(-0.015, 0.052, z)
        p[i, 0] -= np.sign(x) * 0.008 * leg * (1 - smooth(0.043, 0.104, abs(x)))
        p[i, 1] -= 0.018 * inner * exp(-(((y - 0.813) / 0.072) ** 2))
        # Ease at the inseam and break up the straight tubes with
        # long folds that fade toward the waistband.
        edge = min(1.0, abs(x) / 0.11)
        seam = 0.0045 * cos(79 * x + 7 * y) + 0.0035 * sin(51 * x + 24 * y)
        p[i, 2] += seam * edge * (1 - high) * min(1, abs(z) / 0.065)
        p[i, 0] += 0.0038 * sin(57 * z + 12 * y) * (1 - high) * edge
        # Bridge the inside seam. Mirrored seam vertices cross x=0, so
        # use a continuous blend near the centre instead of a hard split.
        thigh = 1 - smooth(0.742 - 0.042 * inner, 0.920 - 0.045 * inner, y)
        right = smooth(-0.036, 0.036, x)
        knee = cuff * 0.12
        w[i, 0] = 1 - thigh
        for key, portion in (('L', 1 - right), ('R', right)):
            w[i, bones.index('Thigh' + key)] = (thigh - knee) * portion
            w[i, bones.index('Knee' + key)] = knee * portion
    return p, uv, polys, w


def tailor(data, shirt, hem_y=None):
    points, uv, faces, weights = data
    uniform = Random(131 if shirt else 993).uniform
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
            cut = (hem_y[i]+hem_y[j])*.5 if shirt else y
            if not sleeve and cut > (.914 if shirt else .65): continue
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

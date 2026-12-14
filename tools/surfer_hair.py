"""Seeded swept locks in the traveler's metre-scale head frame."""
from math import sin, cos, pi, tau
from random import Random
import numpy as np


def groom(bones):
    uniform = Random(9172).uniform
    pos, tex, polys, sway = [], [], [], []
    head, tips = bones.index('Head'), bones.index('Locks')

    def add(point, u, v, weight, cols, row, col):
        k = len(pos)
        pos.append(point)
        tex.append((u, 1-v))
        sway.append(weight)
        if row and col:
            polys.append([(a,a) for a in (k-cols-1,k-1,k,k-cols)])

    def skull(a, t, depth):
        # Arc from a slightly offset part down to the temples, then
        # follow the skull inward under the occiput, out at the nape.
        arc = min(t, pi/2)
        fall = max(0., t - pi/2)
        back = max(0., cos(a))
        d = sin(arc) * (1 - min(.19,fall*fall*.25)) + depth
        return np.array([
            (.083*d)*sin(a) - .019*cos(arc)**2,
            1.678 + (.114+.082*depth)*cos(arc) - .103*fall,
            -.038 + (.111*d)*cos(a) + .019*cos(arc)**2 - .014*back*fall,
        ])

    def edge(a):
        # Nape, ears and receding temples. Keep the eyes unobscured.
        return 1.18 + 1.44 * (.5 + .5*cos(a))**.7 + .10*sin(a*3+.5) + .07*sin(5*a)

    # Opaque roots prevent glimpses of bare scalp between clumps.
    for j in range(11):
        for i in range(49):
            a = tau*i/48
            t = .002+(edge(a)-.12)*j/10
            add(skull(a, t, -.035), .6+i/240, .04+.51*j/10, 0., 49,j,i)

    # Each arched ribbon winds along its own guide. The three cuts overlap
    # from the nape toward the part and break into narrower sunlit ends.
    for layer, count in enumerate([39, 37, 30, 32]):
        for i in range(count):
            a = tau*(i + uniform(-.45,.45))/count
            front = max(0.,-cos(a))
            side = 1 if sin(a) > 0 else -1
            start = [.87,.31,.04,.61][layer] * uniform(.48,1.21)
            finish = edge(a) + [.56,.25,-.09,.32][layer] + uniform(-.23,.22)
            finish = min(finish,1.57+.11*sin(9*a)+.14*sin(4*a)+1.74*(1-front))
            bend = uniform(.11,.29) * side
            drift = -.67*front**3 - .42*sin(a)
            depth = [.069,.12,.19,.245][layer] + uniform(-.043,.043)
            phase = uniform(0,tau)
            finish += uniform(-.26,.20) * (1-front)
            width = [.024,.019,.017,.006][layer] * uniform(.68,1.29)
            band = i%3
            rows = 10
            for j in range(rows+1):
                t = j/rows
                arc = start + t*(finish-start)
                az = a - .21*t**4*sin(a*11)*(1-front) + drift*(t-1) + bend*sin(6.3*t+phase) * (.37+.42*t)
                fullness = sin(pi*t)**.58
                puff = depth*(.57+.58*fullness) + .046*sin(10*t+phase) - .105*(1-t)**6
                puff += .168*t**5*(1-front) - .095*front**2*t**4
                spread = width*(.34+.75*fullness)*(1-.83*t**4)
                # Taper to asymmetric tips. Its convex cross-section catches
                # a streak of sunlight even seen end-on against bright sand.
                for k in range(5):
                    u = k/4
                    x = 2*u-1
                    delta = x * spread / max(.035, .091*sin(min(arc,pi/2)))
                    point = skull(az+delta, arc + .045*x*sin(phase+4*t),
                                  puff - .031*x*x + .028*x*sin(phase+7*t))
                    add(point, (band+.02+.96*u)/5, .006+.988*t,
                        t**2 * (.98-.68*front),5,j,k)

    # Facial hair uses the same atlas, draw and shadow pass. The skin-
    # hugging guides are measured in mm along this character's jaw. Each
    # row gives root, ridge below the cheek and curled end under the chin.
    guides = np.array([
        [0,1571,-144,    0,1549,-153,    0,1512,-126],
        [12,1566,-140,  13,1544,-149,   13,1514,-122],
        [21,1571,-136,  23,1545,-143,   23,1519,-114],
        [28,1583,-136,  31,1555,-136,   33,1525,-105],
        [36,1587,-131,  41,1559,-127,   41,1531,-99],
        [46,1596,-123,  53,1564,-111,   49,1537,-83],
        [55,1609,-111,  61,1576,-101,   57,1541,-71],
        [62,1621,-94,   66,1583,-87,    60,1546,-61],
        [68,1635,-75,   69,1584,-70,    62,1547,-44],
        [70,1640,-57,   68,1584,-58,    61,1550,-40],
    ],float).reshape(-1,3,3)
    def jaw(u,t):
        a=min(8.9999,abs(u))
        k=int(a)
        root,bow,end=guides[k]*(1-(a-k))+guides[k+1]*(a-k)
        point=(1-t)**2*root+2*t*(1-t)*bow+t*t*end
        point[0]*=1 if u>=0 else -1
        return point

    for i in range(114):
        u=(i+.5)*18/114-9
        offset=uniform(-.14,.105)
        phase=uniform(0,tau)
        length=uniform(.71,1.07)
        for j in range(6):
            t=j/5
            for k in range(3):
                v=k-1
                delta=.247*v*(1-.8*t**4)+.12*sin(phase+6*t)
                p=jaw(u+delta,offset*(1-t)+length*t)
                p[2]+=.9*v*v-1.9*sin(pi*t)+1.4*cos(phase+3*t)
                p[0]+=1.4*sin(phase+5*t)
                add(p*.001,(4.03+.47*k)/5,.01+.98*t,0.,3,j,k)

    # A two-part moustache with an uncovered lip and longer outer whiskers.
    for sign in (-1,1):
        for i in range(23):
            a=(i+.5)/23
            height=uniform(11,16)+14*a**4
            for j in range(5):
                t=j/4
                for k in range(3):
                    v=k-1
                    x=.2+23*a+(.95+t)*3.55*t+v*(3.23-2.36*t)
                    y=1604.5-9*a*a-height*t+1.25*sin(3*i)
                    z=-150+.017*x*x-4*sin(2.4*t)+.5*v*v
                    add(np.array([sign*x,y,z])*.001,(4.03+.47*k)/5,.012+.973*t,0.,3,j,k)


    w = np.zeros((len(pos),len(bones)))
    w[:,tips] = sway
    w[:,head] = 1.-w[:,tips]
    return np.array(pos),np.array(tex),polys,w

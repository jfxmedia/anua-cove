"""Anua shore geometry in metres. X follows the shore, +Y is seaward, Z is up."""

from math import sin, cos, pi
from random import Random


def strand(x):
    return 1.35 * sin(0.117 * x) + 0.34 * sin(0.39 * x + 0.6)


def ground(x, y):
    d = y - strand(x)
    dune = min(1, max(0, (-d - 2.7) / 6))
    return (
        -0.086 * d
        + dune * dune * (0.57 + 0.28 * sin(0.65 * x + 0.6 * y) + 0.15 * cos(1.3 * y))
        + 0.012 * sin(x * 2.3 + y) * cos(y * 2)
        - 0.14 * max(d - 13, 0)
    )


def add(a, b, k=1.0):
    return tuple(u + k * v for u, v in zip(a, b))


class Mesh:
    def __init__(self):
        self.points, self.uv, self.faces = [], [], []

    def point(self, v, uv):
        self.points.append(v)
        self.uv.append(uv)

    def quad(self, a, b, c, d):
        # UE front faces use clockwise order. b and d follow the grid axes.
        self.faces.extend(((a, d, b), (b, d, c)))

    def grid(self, nx, ny):
        start = len(self.points) - (nx + 1) * (ny + 1)
        for row in range(ny):
            for col in range(nx):
                i = start + row * (nx + 1) + col
                self.quad(i, i + 1, i + nx + 2, i + nx + 1)


def surface(water):
    # Concentrate vertices in the moving run-up band. Grow to a distant horizon.
    def axis(near, step, far):
        a = [i * step for i in range(near + 1)]
        while a[-1] < far:
            step *= 1.105
            a.append(a[-1] + step)
        return a

    xs = axis(154, 0.16, 2600)
    xs = [-x for x in xs[:0:-1]] + xs
    if water:
        ys = [i * 0.075 for i in range(-60, 0)] + axis(220, 0.075, 2600)
    else:
        ys = [-y for y in axis(82, 0.12, 90)[:0:-1]] + axis(134, 0.12, 180)
    m = Mesh()
    for y in ys:
        for x in xs:
            z = 0 if water else ground(x, y)
            m.point((x, y, z), (x / 2.7, y / 2.7))
    m.grid(len(xs) - 1, len(ys) - 1)
    return m


# Palm position, trunk height, bend toward the light and variation seed.
PALMS = ((1.0, -8.4, 5.65, 1.34, 19), (9.1, -3.45, 7.45, 1.96, 71))


def palm(x, y, height, lean, seed):
    rng = Random(seed)
    bark, leaves = Mesh(), Mesh()
    z = ground(x, y) - 0.19

    def stem(t):
        return (x + 0.36 * sin(t * 3 + seed) * t, y + lean * (t**1.7), z + height * t)

    # Flared foot, repeating growth scars, tapered crown.
    for j in range(161):
        t = j / 160
        r = 0.178 - 0.066 * t + 0.127 * (1 - t) ** 18 + 0.016 * (j % 4 == 0)
        for i in range(21):
            angle = i * pi / 10
            bark.point(
                add(stem(t), (cos(angle), sin(angle), 0.07 * sin(angle + 4 * t)), r),
                (i / 20, t * height / 1.4),
            )
    bark.grid(20, 160)

    # A spiral of arching fronds. Each leaflet is a separate folded, tapered blade.
    for j in range(22):
        age = j / 21
        az = j * 2.39996 + rng.uniform(-0.19, 0.19) + seed
        forward, side = (cos(az), sin(az), 0), (-sin(az), cos(az), 0)
        length = (2.45 + 1.38 * sin(age * pi)) * rng.uniform(0.87, 1.07)
        rise = 1.26 - 1.58 * age
        root = add(stem(1 - age * 0.074), forward, 0.08)

        def rib(t, rise=rise, root=root, az=az, length=length):
            a = rise - 0.64 * t
            return add(root, (cos(az) * cos(a), sin(az) * cos(a), sin(a)), length * t)

        for k in range(25):
            t = k / 24
            for q in range(5):
                a = pi * q / 2
                off = add((0, 0, cos(a)), side, sin(a))
                leaves.point(add(rib(t), off, 0.041 * (1 - 0.94 * t)), (q / 4, t))
        leaves.grid(4, 24)
        for direction in (-1, 1):
            for k in range(48):
                t = (k + rng.random() * 0.75) / 50 + 0.038
                if rng.random() < age * 0.055:
                    continue
                blade = (0.08 + 0.85 * sin(pi * t) ** 0.75) * rng.uniform(0.83, 1.16)
                sweep = rng.uniform(0.26, 0.48) + 0.28 * t
                width = rng.uniform(0.023, 0.038) * (1.13 - t * 0.50)
                sag = rng.uniform(0.37, 0.72) + age * 0.26
                for h in range(5):
                    u = h / 4
                    center = add(
                        add(rib(t), side, direction * blade * u * 0.75), forward, sweep * blade * u
                    )
                    center = add(center, (0, 0, 1), blade * (0.14 * u - sag * u * u))
                    for v in (-1, 0, 1):
                        span = width * (1 - 0.99 * u**2)
                        p = add(center, forward, v * span)
                        p = add(p, (0, 0, 1), -abs(v) * span * 0.46)
                        leaves.point(p, ((v + 1) * 0.5, t + (1 - t) * u))
                leaves.grid(2, 4)
    return bark, leaves

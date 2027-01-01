"""Build the eight UV lanes used by the articulated Caribbean palms."""
from pathlib import Path
import sys

import numpy as np

from bake import scan, write
from foliage import extract


def plate(blade, lane):
    # Integrate four source taps per texel. Remove the scanned leaf's overall
    # tilt before fitting the slopes to a new pleat on the moving mesh.
    pixels = blade.reshape(1024, 64, 4, 7).mean(axis=2)
    pigment = pixels[:, :, :3].clip(-48, 57)
    across, along, rough, through = pixels[:, :, 3:].transpose(2, 0, 1)
    y, x = np.mgrid[0:1024, 0:64].astype(np.float32)
    u = ((x - 31.5) / 27).clip(-1, 1)
    v = ((y - 12) / 999).clip(0, 1)
    rib = np.exp(-150 * u**2) * (1 - .54 * v)
    edge = np.abs(u)**9
    stalk, straw = lane == 7, lane == 6
    base = [124, 138, 69] if stalk else [152, 111, 64] if straw else [82, 117, 54]
    # Scald follows the thin margins first. Keep the rachis opaque all
    # the way round, including the underside of the clasping sheath.
    burn = np.clip(6 * (v - .93) + .17 * edge + .003 * pigment[:, :, 0], 0, 1)
    if stalk or straw:
        burn.fill(0)
    rgb = base + .83 * pigment + rib[:, :, None] * [28, 20, 9]
    rgb += burn[:, :, None] * [82, 11, -17]
    nx = .58 * (across - across.mean()) + .14 * np.tanh(7 * u) + 3 * u * rib
    ny = -.58 * (along - along.mean())
    scale = 127 / np.sqrt(1 + nx**2 + ny**2)
    gloss = 179 if stalk else 212 if straw else 136
    finish = (rough - rough.mean() + gloss + 17 * edge + 24 * burn).clip(84, 238)
    tissue = (94 if stalk else 129 if straw else 178) + 21 * through - 49 * rib - 22 * burn
    material = np.dstack((128 + nx * scale, 128 + ny * scale, finish,
                          64 + 6 * np.rint((tissue.clip(64, 244) - 64) / 6)))
    # Fork the fan tips and taper the pinnae. Small asymmetric edge tears
    # belong to the cutout, so they also survive the moving shadow pass.
    coverage = np.ones_like(u)
    if not stalk:
        if lane < 3:
            end = 1 - (.12 + .035 * lane) * np.abs(np.abs(u) - .52) - .014 * u
        elif straw:
            end = .95 + .03 * np.sin(9 * u) + .018 * np.sin(25 * u)
        else:
            end = 1 - .19 * np.abs(u)**1.5
        slit = np.abs(v - (.52 + lane * .047 + .06 * u))
        bite = np.maximum(0, 1 - 165 * slit) * (.18 if lane % 2 else .35)
        coverage = np.minimum((end - v) * 320, (1.03 - u - bite) * 24).clip(0, 1)
    return np.dstack((rgb, coverage * 255)), material


def build(folder):
    fan = extract(scan(folder, 'palm'), 1024)
    feather = extract(scan(folder, 'tropical'), 1024)
    lanes = [*fan[:3], *feather[:3], fan[3], feather[3]]
    charts = [plate(blade, i) for i, blade in enumerate(lanes)]
    for name, layers in zip(('coastal-leaf', 'coastal-leaf-n'), zip(*charts)):
        pixels = np.rint(np.hstack(layers)).clip(0, 255).astype(np.uint8)
        write(name, pixels, quality=86, coverage=True)


if __name__ == '__main__':
    build(Path(sys.argv[1]))

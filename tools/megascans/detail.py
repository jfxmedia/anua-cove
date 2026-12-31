"""Reproject native 4K plant scans. Keep the lower mip palette and cutouts."""
import argparse
from io import BytesIO
import subprocess
from functools import lru_cache
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

import bake
import foliage
import ground

SCANS = json.loads(Path(__file__).with_name('scans-4k.json').read_text())
WOOD = {'selva': 'kapok', 'ficus': 'banyan', 'bark': 'bark'}
PLANTS = [key for key in foliage.PLANTS if key != 'frond']
TARGETS = [*WOOD, *PLANTS]


# Use the same compact palette for every regeneration, even after
# optimizing the delivered startup files.
def base_file(name):
    base = 'be3ea01780388174a5d43cfea514bffec1d40090'
    return subprocess.check_output(['git', 'show', f'{base}:public/assets/{name}.webp'])


def resized(a, shape):
    # Colour and tissue are independent. Premultiplying by transmission
    # would shift veins and the dry finish along thin borders.
    dimensions = shape[1::-1]
    out = np.empty((*shape[:2], 4), dtype=np.uint8)
    for c in range(4):
        out[:, :, c] = Image.fromarray(a[:, :, c]).resize(dimensions, Image.Resampling.BICUBIC)
    return out


def register(key, pixels, opacity):
    # Keep the existing low frequencies across the stream transition.
    # Only the native scan supplies pores, veins and cuticle highlights.
    base = np.array(Image.open(BytesIO(base_file(key))))
    shape = pixels.shape
    coarse = tuple(n // 8 for n in shape[:2])
    low = resized(resized(pixels, coarse), shape)
    ref = resized(resized(base, coarse), shape)
    for c in range(3 if opacity else 4):
        channel = pixels[:, :, c].astype(np.int16)
        channel += ref[:, :, c].astype(np.int16) - low[:, :, c]
        if c == 3 and key.endswith('-n') and key[:-2] in PLANTS and key != 'sward-n':
            channel = channel.clip(64, 244)
        pixels[:, :, c] = channel.clip(0, 255)
    if opacity:
        pixels[:, :, 3] = Image.fromarray(base[:, :, 3]).resize(shape[1::-1], Image.Resampling.BILINEAR)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('raw', type=Path, help='temporary uncompressed output outside public')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    targets = args.targets or TARGETS
    if set(targets) - set(TARGETS):
        parser.error('Unknown atlas')
    args.raw.mkdir(parents=True, exist_ok=True)

    @lru_cache(maxsize=1)
    def leaves(key):
        return foliage.extract(bake.scan(args.folder, key, SCANS), 3072)

    with TemporaryDirectory() as temp:
        bake.frames(temp, targets)
        for name in targets:
            print(name, flush=True)
            if name == 'parlor':
                pair = tuple(np.fromfile(Path(temp) / (name + suffix + '.rgba'), dtype=np.uint8)
                             .reshape(2048, 2048, 4) for suffix in ('', '-n'))
            else:
                pair = bake.original(name), bake.original(name + '-n')
            if name in WOOD:
                # Palm and kapok bark are native 2:1 portrait scans.
                size = (4096, 4096 if name == 'ficus' else 2048)
                pair = ground.render(name, bake.scan(args.folder, WOOD[name], SCANS), pair, size)
            else:
                h, w = pair[0].shape[:2]
                size = (4096 * h // w, 4096)
                pair = tuple(resized(a, size) for a in pair)
                foliage.paint(name, pair, leaves, Path(temp) / (name + '.f32'))
            for suffix, pixels in zip(('', '-n'), pair):
                key = name + suffix
                register(key, pixels, not suffix and name in PLANTS)
                np.save(args.raw / key, pixels)
            del pair, pixels


if __name__ == '__main__':
    main()

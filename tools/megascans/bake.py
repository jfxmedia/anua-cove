"""Bake local Fab downloads into Anua's existing world and UV layouts."""
import argparse
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
from PIL import Image

import ground

# Source masks and art direction from the last version before scan registration.
# Always read them from Git, never feed the compressed results back into the bake.
BASE = '30c94d3898d4843e0ff49b0abeed03b00a310881'
ASSETS = Path('public/assets')
SCANS = json.loads(Path(__file__).with_name('scans.json').read_text())
GROUND = {
    # The paired beach layers now come from tools/beach-sand.mjs.
    'earth': 'path', 'clay': 'clay',
    'humus': 'moss', 'duff': 'duff', 'bark': 'bark', 'selva': 'kapok',
    'ficus': 'banyan', 'strata': ['wetleaf', 'forest', 'mud', 'shell'],
}


def original(name):
    raw = subprocess.check_output(['git', 'show', f'{BASE}:public/assets/{name}.webp'])
    return np.array(Image.open(BytesIO(raw)))


def write(name, data, *, quality=91, coverage=False):
    # Never quantize opacity, bead masks or the paired leaf transmission bytes.
    path = ASSETS / (name + '.webp')
    Image.fromarray(data).save(path, quality=quality, method=5, exact=True,
                               alpha_quality=100 if coverage else 67)
    if coverage and not np.array_equal(np.asarray(Image.open(path))[:, :, 3], data[:, :, 3]):
        raise ValueError(f'Changed alpha in {name}')
    print(name, path.stat().st_size, flush=True)


def scan(folder, key, catalog=SCANS):
    item = catalog[key]
    path = folder / item['zip']
    if sha256(path.read_bytes()).hexdigest() != item['sha256']:
        raise ValueError(f'Unexpected archive for {key}')
    # Read just the registered, full-size plates. Never extract paths or load meshes.
    with ZipFile(path) as z:
        files = {n.rsplit('_', 1)[-1][:-4]: n for n in z.namelist()
                 if n.endswith('.jpg') and 'billboard' not in n.lower()}

    def read(channel):
        if channel not in files:
            return None
        with ZipFile(path) as z:
            im = Image.open(BytesIO(z.read(files[channel]))).convert('RGB')
        if channel in ('BaseColor', 'Normal', 'Translucency'):
            return np.asarray(im)
        # Several FBX bundles store scalar channels in red with zero G and B.
        return np.asarray(im.getchannel('R'))
    return read


def frames(directory, wanted):
    for name, plates in [('palm', {'frond', 'parlor'}), ('pachira', {'pachira'})]:
        if not plates.intersection(wanted):
            continue
        subprocess.run(['node', f'tools/{name}-maps.mjs'], check=True,
                       env={**os.environ, 'COVE_LEAF_FRAME_DIR': directory,
                            'COVE_PALM_TARGETS': ','.join(wanted)})


def main():

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, help='directory containing the original ZIP files')
    parser.add_argument('targets', nargs='*', help='optional material names')
    args = parser.parse_args()
    import foliage
    targets = [*GROUND, 'rock', *foliage.PLANTS]
    if set(args.targets) - set(targets):
        parser.error('Unknown material, expected one of ' + ', '.join(targets))
    wanted = args.targets or targets

    @lru_cache(maxsize=3)
    def leaves(key):
        return foliage.extract(scan(args.folder, key), 1536 if key in ('palm', 'tropical') else 768)

    with TemporaryDirectory() as folder:
        frames(folder, wanted)
        for name in wanted:
            if name == 'rock':
                ground.stone(scan(args.folder, 'rock'), original, write)
                continue
            if name in ('frond', 'parlor'):
                side = 4096 if name == 'frond' else 2048
                pair = tuple(np.fromfile(Path(folder) / (name + suffix + '.rgba'), dtype=np.uint8)
                             .reshape(side, side, 4) for suffix in ('', '-n'))
            else:
                pair = original(name), original(name + '-n')
            if name in GROUND:
                sources = GROUND[name]
                if name == 'strata':
                    for i, key in enumerate(sources):
                        pair = ground.render(f'strata{i}', scan(args.folder, key), pair)
                else:
                    pair = ground.render(name, scan(args.folder, sources), pair)
                write(name, pair[0], quality=89)
                write(name + '-n', pair[1], quality=89)
            else:
                frame = Path(folder) / (name + '.f32')
                foliage.paint(name, pair, leaves, frame)
                write(name, pair[0], coverage=True)
                write(name + '-n', pair[1], quality=94, coverage=True)


if __name__ == '__main__':
    main()

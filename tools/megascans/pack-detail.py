"""Fit WebP quality by channel using distributed full-density crops."""
import argparse
from io import BytesIO
from pathlib import Path
import numpy as np
from PIL import Image
from detail import TARGETS, WOOD, base_file
from bake import ASSETS

def encode(a, quality, alpha=100):
    stream = BytesIO()
    Image.fromarray(a).save(stream, format='WEBP', quality=quality,
                            alpha_quality=alpha, method=5, exact=True)
    return stream.getvalue()


def decode(blob):
    return np.asarray(Image.open(BytesIO(blob)).convert('RGBA'))


def tiles(a):
    # 36 native crops across different UV panels, no filtering.
    y, x = [np.linspace(0, n-80, 6, dtype=int) for n in a.shape[:2]]
    return np.vstack([np.hstack([a[i:i+80, j:j+80] for j in x]) for i in y])


def errors(pixels, mask, encoded, normal):
    delta = decode(encoded)[mask].astype(np.float32) - pixels[mask]
    def rms(values):
        return np.sqrt(np.mean(values ** 2))
    if normal:
        # XY slopes and dry roughness must each pass. Tissue stays separate.
        return np.array([rms(delta[:, :2]), rms(delta[:, 2]), rms(delta[:, 3])])
    return np.array([rms(delta[:, :3]), rms(delta[:, 3])])


def quality(data, mask, normal, exact):
    crops = tiles(data)
    valid = tiles(mask)
    if not valid.any():
        valid = np.ones_like(valid)
    reference = encode(crops, 94 if normal else 91)
    floor = errors(crops, valid, reference, normal)
    # Limit the added RMS error beyond the high-quality WebP reference.
    tolerance = np.array([2.4, 2.7, 0 if exact else 2]) if normal else np.array([2.7, 0 if exact else 2])
    best = (len(reference), 94 if normal else 91, 100, floor)
    for q in ([73, 80, 86, 90] if normal else [68, 75, 81, 86]):
        alpha = 100 if exact else 76
        b = encode(crops, q, alpha)
        err = errors(crops, valid, b, normal)
        if len(b) < best[0] and np.all(err <= floor + tolerance):
            best = (len(b), q, alpha, err)
    return best[1:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('raw', type=Path)
    parser.add_argument('--startup', action='store_true')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    names = TARGETS + (['frond'] if args.startup else [])
    if set(args.targets) - set(names):
        parser.error('Unknown atlas')
    for name in args.targets or names:
        for suffix in ('', '-n'):
            key = name + suffix
            old = base_file(key) if args.startup else None
            data = decode(old) if old else np.load(args.raw / (key + '.npy'))
            if not suffix:
                mask = data[:, :, 3] >= 100 if name not in WOOD else np.ones(data.shape[:2], bool)
            exact = args.startup or (not suffix and name not in WOOD)
            q, alpha, error = quality(data, mask, bool(suffix), exact)
            if name in WOOD and not old:
                # Bark has no cutouts. Round height or roughness within 2/255
                # and preserve those values exactly through the alpha encoder.
                data[:, :, 3] = (data[:, :, 3].astype(np.uint16) + 2) // 5 * 5
                alpha = 100
            saved = encode(data, q, alpha)
            if old:
                # Reject a new generation if it buys little or visibly alters the base.
                if len(saved) > .92 * len(old) or max(error) > 6:
                    saved = old
            out = key if old else key + '-4k'
            check = decode(saved)
            if exact and not np.array_equal(check[:, :, 3], data[:, :, 3]):
                raise ValueError('Opacity mismatch ' + key)
            print(out, q, alpha, len(old or b''), len(saved), error.round(2), flush=True)
            (ASSETS / (out + '.webp')).write_bytes(saved)


if __name__ == '__main__':
    main()

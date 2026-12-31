"""Fit real leaf scans to the existing contact, wind and opacity charts."""
import numpy as np
from scipy import ndimage as nd

# Each entry is one island atlas. A tuple describes a regular grid in row order.
# For the remaining plant scans, fit each connected UV island individually.
PLANTS = {
    'frond': 'palm', 'parlor': 'tropical', 'pachira': 'narrow',
    'ramon': 'weeping', 'ridge': (2, ['swiss', 'rubber', 'weeping', 'narrow']),
    'musa': (4, ['banana', 'banana', 'fallen', None]),
    'blade': (2, ['ginger', 'taro', 'vines', 'fallen']),
    'monstera': 'swiss', 'quequeste': 'arrow', 'arum': 'taro',
    'fern': 'fern', 'calathea': 'canna', 'bloom': 'arrow',
    'sward': (8, ['fallen'] * 16 + ['grass'] * 8),
    'epiphyte': None,  # irregular rectangles from src/herbarium.js
}
EPIPHYTE = [
    ('fern', 0, 0, 2, 4), ('fern', 2, 0, 2, 4),
    ('fern', 4, 0, 2, 4), ('fern', 6, 0, 2, 4),
    ('bird', 0, 4, 1, 4), ('grass', 1, 4, 1, 4),
    ('bird', 2, 4, 2, 4), ('vines', 4, 4, 2, 2), ('fallen', 6, 4, 2, 4),
]


def islands(mask, minimum=256):
    labels, _ = nd.label(mask)
    sizes = np.bincount(labels.ravel())
    boxes = nd.find_objects(labels)
    for i in sizes[1:].argsort()[::-1] + 1:
        if sizes[i] < minimum:
            break
        box = boxes[i - 1]
        yield box, labels[box] == i


def axis(mask):
    """Find the long axis, choosing the more tapered end for the tip."""
    y, x = np.nonzero(mask)
    xx, yy = x - x.mean(), y - y.mean()
    angle = 0.5 * np.arctan2(2 * (xx * yy).mean(), (xx**2 - yy**2).mean())
    dx, dy = np.cos(angle), np.sin(angle)
    v = x * dx + y * dy
    a, b = np.percentile(v, [2, 98])
    if np.count_nonzero(v < a + 0.24 * (b-a)) < np.count_nonzero(v > b - 0.24 * (b-a)):
        dx, dy = -dx, -dy
    return np.float32(dx), np.float32(dy)


def profile(mask, dx, dy):
    """Recover the midrib and lateral extent at each station along a blade."""
    y, x = np.nonzero(mask)
    u = x * dy - y * dx
    v = x * dx + y * dy
    start = v.min()
    row = np.rint(v - start).astype(int)
    lo = np.full(row.max() + 1, np.inf, np.float32)
    hi = -lo
    np.minimum.at(lo, row, u)
    np.maximum.at(hi, row, u)
    good = np.flatnonzero(np.isfinite(lo))
    for side in [lo, hi]:
        side[:] = np.interp(np.arange(len(side)), good, side[good])
        nd.gaussian_filter1d(side, max(1, len(side) * .008), output=side)
    return start, (hi + lo) * .5, np.maximum(1, (hi - lo) * .5)


def sample(a, y, x):
    return nd.map_coordinates(a, [y, x], order=1, mode='nearest', output=np.float32)


def extract(source, samples=768):
    """Rectify several blades from one archive with one UV transform for all channels."""
    color = source('BaseColor')
    mask = source('Opacity') > 178
    normal = source('Normal')
    bump = source('Bump')
    rough = source('Roughness')
    trans = source('Translucency')
    if any(a is None or a.shape[:2] != mask.shape for a in [color, normal, bump, rough, trans]):
        raise ValueError('Unregistered or missing leaf channel')
    blades = []
    for box, region in islands(mask):
        dx, dy = axis(region)
        start, center, half = profile(region, dx, dy)
        # Use the interior, excluding cutout fringe, stems and broken tips.
        v = np.linspace(.09, .93, samples, dtype=np.float32) * (len(center) - 1)
        row = np.arange(len(center))
        u = np.interp(v, row, center)[:, None] + np.interp(v, row, half)[:, None] * \
            np.linspace(-.93, .93, samples // 4, dtype=np.float32)
        x = (dy * u + dx * (start + v[:, None])).astype(np.float32)
        y = (-dx * u + dy * (start + v[:, None])).astype(np.float32)
        # Slits and spaces between leaflets must never sample the dark backdrop.
        valid = nd.binary_erosion(region)
        if not valid.any():
            continue
        nearest = nd.distance_transform_edt(~valid, return_distances=False, return_indices=True)
        missing = sample(valid.astype(np.float32), y, x) < .999
        iy = np.rint(y[missing]).astype(int).clip(0, region.shape[0]-1)
        ix = np.rint(x[missing]).astype(int).clip(0, region.shape[1]-1)
        y[missing], x[missing] = nearest[:, iy, ix]

        def tap(plane):
            return sample(plane[box], y, x)

        rgb = np.stack([tap(c) for c in color.transpose(2, 0, 1)], axis=-1)
        # Keep some pigment character after matching the local palette.
        pigment = rgb - rgb.mean(axis=(0, 1))
        pigment *= np.clip(21 / max(rgb[:, :, 1].std(), 1), .65, 1.6)
        # Use the native bump gradient before rotating and resampling the normal.
        # A DirectX green channel follows image Y, while GL follows minus Y.
        by, bx = np.gradient(bump[box].astype(np.float32))
        nz = np.maximum(50, tap(normal[:, :, 2]) - 127.5)
        nx = (tap(normal[:, :, 0]) - 127.5) / nz
        ny = (tap(normal[:, :, 1]) - 127.5) / nz
        gx, gy = sample(bx, y, x), sample(by, y, x)
        if (gy * ny).mean() > 0:
            ny = -ny
        nx -= .019 * gx
        ny -= .019 * gy
        # Convert the colour of transmitted light to a scalar for the two-sided
        # shader. Exports differ in exposure, so retain local contrast.
        through = sum(w * tap(trans[:, :, c]) for c, w in enumerate([.21, .72, .07]))
        through = (through - through.mean()) / max(through.std(), 12)
        matte = tap(rough)
        blades.append(np.dstack((pigment, nx * dy - ny * dx, nx * dx + ny * dy,
                                 matte, through)).astype(np.float32))
        if len(blades) == 4:
            break
    if not blades:
        raise ValueError('Empty plant scan')
    return blades


def transfer(name, pair, mask, frame, blade):
    """Apply measured pigment, slopes, finish and transmission to one plant part."""
    color, material = pair
    u, v, dx, dy = frame
    x = (u.clip(-1, 1) + 1) * .5 * (blade.shape[1] - 1)
    y = v.clip(0, 1) * (blade.shape[0] - 1)
    r, g, b, across, along, rough, through = [sample(c, y, x) for c in blade.transpose(2, 0, 1)]
    old = color[mask, :3].astype(np.float32)
    data = material[mask].astype(np.float32)
    # Retain the host's broad fold, age, variegation and species pigment.
    pigment = np.column_stack((r, g, b))
    rgb = .62 * old + .38 * old.mean(axis=0) + .69 * pigment.clip(-59, 68)
    color[mask, :3] = np.rint(rgb).clip(1, 255)
    orientation = 1 if name == 'blade' else -1
    base = (data[:, :2] - 128) / 127
    base /= np.sqrt(np.maximum(.12, 1 - (base * base).sum(axis=1)))[:, None]
    base[:, 0] += .68 * (across * dy + along * dx)
    base[:, 1] += .68 * orientation * (along * dy - across * dx)
    normal = base / np.sqrt(1 + (base * base).sum(axis=1))[:, None]
    material[mask, :2] = np.rint(128 + 127 * normal).clip(1, 255)
    # Sward used XYZ/roughness. Its blue channel is now available for tissue.
    sward = name == 'sward'
    finish = 3 if sward else 2
    dry = data[:, finish]
    # Correct the scan's dry exposure once per blade. Preserve rough, curled rims.
    rough += np.clip(dry.mean() - rough.mean(), -58, 58)
    material[mask, finish] = np.rint(.36 * dry + .64 * rough).clip(82, 241)
    if sward:
        tissue = np.clip(178 + 24 * through, 64, 244)
    else:
        # Modulation fades at the opaque midrib and at thin tips. Their
        # endpoints are also needed at the contact between leaf and stem.
        tissue = data[:, 3]
        weight = np.minimum(1, np.minimum(tissue - 64, 244 - tissue) / 38)
        tissue += through.clip(-2, 2) * 19 * weight
    low = 74 if name == 'pachira' else 64
    material[mask, 2 if sward else 3] = 64 + 5 * np.rint((tissue.clip(low, 244) - 64) / 5)


def refine_frame(uv):
    """Double the leaflet grid while retaining the winning blade at overlaps."""
    # Bilinear coordinates only between samples on the same leaflet.
    # Never average a tangent ID or project across an edge into a neighbour.
    out = np.repeat(np.repeat(uv, 2, axis=0), 2, axis=1)
    for axis in (0, 1):
        for offset, step in [(0, 1), (1, -1)]:
            dst = np.moveaxis(out, axis, 0)[offset::2]
            left = np.moveaxis(uv, axis, 0)
            right = np.roll(left, step, axis=0)
            blend = ((left[:, :, 2] == right[:, :, 2]) &
                     (np.abs(left[:, :, 3] - right[:, :, 3]) < .02) &
                     (np.abs(left[:, :, 0] - right[:, :, 0]) < .35) &
                     (np.abs(left[:, :, 1] - right[:, :, 1]) < .12))
            blend[0 if step == 1 else -1] = False
            delta = np.where(blend[:, :, None], .25 * (right[:, :, :2] - left[:, :, :2]), 0)
            dst[:, ::2, :2] += delta
            dst[:, 1::2, :2] += delta
    return out


def paint(name, original, leaves, frame_file):
    color, material = original
    h, w = color.shape[:2]
    if name == 'sward':
        material[:, :, 2] = 124
    if frame_file.exists():
        # Exact axes of individual leaflets, including overlaps and broken tips.
        uv = np.fromfile(frame_file, dtype=np.float32)
        side = int(np.sqrt(uv.size // 4))
        uv = uv.reshape(side, side, 4)
        if side != w:
            if w != h or w != 2 * side:
                raise ValueError('Incorrect leaflet frame dimensions')
            uv = refine_frame(uv)
        mask = (color[:, :, 3] >= 100) & (np.abs(uv[:, :, 2:]).sum(axis=2) > .01)
        bank = leaves(PLANTS[name])
        # A constant scan per leaflet. Palm tangent changes continuously
        # along its arch. Absolute horizontal scale identifies the blade.
        if name == 'pachira':
            index = np.floor((uv[:, :, 2] + 1) * 7 + uv[:, :, 3] * 13).astype(int)
        else:
            panel = np.arange(w) // (3 * w // 8 if name == 'frond' else w // 2)
            index = np.abs(uv[:, :, 2]).astype(np.int8)
            index += panel * 2 + (uv[:, :, 2] > 0)
        index %= len(bank)
        for i, blade in enumerate(bank):
            keep = mask & (index == i)
            if not keep.any():
                continue
            u, v, dx, dy = uv[keep].T
            length = np.hypot(dx, dy)
            transfer(name, original, keep, (u, v, dx / length, dy / length), blade)
        return

    def paint_part(key, box, region, i, upright=False):
        if not key or region.sum() < 256:
            return
        dx, dy = (0, 1) if upright else axis(region)
        start, center, half = profile(region, dx, dy)
        y, x = np.nonzero(region)
        v = x * dx + y * dy - start
        row = np.rint(v).astype(int)
        u = (x * dy - y * dx - center[row]) / half[row]
        bank = leaves(key)
        frame = (u, v / max(1, len(center) - 1), dx, dy)
        transfer(name, (color[box], material[box]), region, frame, bank[i % len(bank)])

    mask = color[:, :, 3] >= 100
    recipe = PLANTS[name]
    if name == 'epiphyte':
        for i, (key, x, y, width, height) in enumerate(EPIPHYTE):
            cell = w // 8
            box = np.s_[y * cell:(y + height) * cell, x * cell:(x + width) * cell]
            paint_part(key, box, mask[box], i, True)
    elif isinstance(recipe, tuple):
        columns, panels = recipe
        a, b = w // columns, h // (len(panels) // columns)
        for i, key in enumerate(panels):
            y, x = divmod(i, columns)
            box = np.s_[y*b:(y+1)*b, x*a:(x+1)*a]
            paint_part(key, box, mask[box], i, True)
    else:
        if name == 'bloom':
            # Keep the plant's red spathes.
            mask &= color[:, :, 1] >= color[:, :, 0]
        for i, (box, region) in enumerate(islands(mask)):
            paint_part(recipe, box, region, i)

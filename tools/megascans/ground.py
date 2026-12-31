"""Pack tileable Megascans for the existing ground and bark shader layouts."""

import numpy as np
from PIL import Image


def _resize(data, size):
    shape = (size, size) if isinstance(size, int) else size
    if data.shape[:2] != shape:
        image = Image.fromarray(data)
        data = np.asarray(image.resize(shape[::-1], Image.Resampling.LANCZOS))
    return data.astype(np.float32)


def _unit(a):
    return (a - a.mean()) / max(float(a.std()), 1e-5)


def _bytes(a):
    return np.rint(a).clip(0, 255).astype(np.uint8)


def _surface(source, reference, size):
    # The island grades sand, clay and litter differently in the shader.
    # Transfer the old palette while retaining the new scan's local colours.
    rgb = _resize(source("BaseColor"), size)
    old = reference[:, :, :3].astype(np.float32)
    mean = rgb.mean(axis=(0, 1))
    palette = old.mean(axis=(0, 1))
    contrast = old[:, :, 1].std() / max(float(rgb[:, :, 1].std()), 1)
    rgb = (rgb - mean) * np.clip(contrast, 0.68, 1.35) + 0.9 * palette + 0.1 * mean
    rough = _resize(source("Roughness"), size)
    # Allow the scan to change the dry finish without overpowering the
    # droplets and thin film applied later by the local moisture model.
    if reference.shape[2] == 4:
        rough += np.clip(reference[:, :, 3].mean() - rough.mean(), -24, 24)
    return _bytes(np.dstack((rgb, rough.clip(40, 255))))


def _heights(source, size, center):
    # Use displacement for the large forms and the high frequencies of the
    # bump plate for pores. A periodic filter keeps the relief continuous.
    displacement = source("Displacement")
    bump = source("Bump")
    if displacement is None and bump is None:
        raise ValueError("Missing displacement and bump maps")
    if displacement is None:
        height = _resize(bump, size)
    else:
        height = _resize(displacement, size)
        if bump is not None:
            fine = _resize(bump, size)
            low = fine
            for axis in (0, 1):
                low = 0.5 * low + 0.25 * (np.roll(low, 2, axis) + np.roll(low, -2, axis))
            height = _unit(height) + 0.32 * _unit(fine - low)
    # Alpha drives parallax, water in pores and height-based layer blends.
    # Retain their reference planes and reserve some range at both ends.
    return np.clip(center + 0.115 * _unit(height), 0.14, 0.96)


def _relief(source, size, center):
    height = _heights(source, size, center)
    normal = _resize(source("Normal"), size) / 127.5 - 1.0
    slopes = normal[:, :, :2] / normal[:, :, 2:].clip(min=0.35)
    # GL +Y points toward the preceding source row. Choose the handedness
    # from the height field, since different exports use different normals.
    gradient = np.stack((
        np.roll(height, 1, 1) - np.roll(height, -1, 1),
        np.roll(height, -1, 0) - np.roll(height, 1, 0),
    ), axis=-1)
    alignment = (_unit(gradient[:, :, 1]) * _unit(slopes[:, :, 1])).mean()
    if alignment < 0:
        slopes[:, :, 1] *= -1
    # The packed height is also differentiated by the renderer. Bring the
    # slopes towards that field where downsampling lost their agreement.
    amplitude = np.clip(slopes.std(), 0.09, 0.5)
    gradient *= amplitude / max(float(gradient.std()), 1e-5)
    agreement = (_unit(slopes) * _unit(gradient)).mean()
    weight = np.clip(0.57 - 0.54 * agreement, 0.15, 0.65)
    normal[:, :, :2] = (1 - weight) * slopes + weight * gradient
    normal[:, :, 2] = 1
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    return _bytes(np.dstack((127.5 * (normal + 1), 255 * height)))


def render(target, source, original, size=None):
    """Return (sRGB + roughness, GL normal + height) RGBA byte arrays."""
    if target in ("strata0", "strata1", "strata2", "strata3"):
        # biomeTap addresses the inner 992 texels of each 1024-wide patch.
        # Keep the other three patches and extrude the rim for their mips.
        index = int(target[-1])
        row, col = divmod(index, 2)
        y, x = row * 1024, col * 1024
        sample = original[0][y + 16:y + 1008, x + 16:x + 1008]
        out = tuple(a.copy() for a in original)
        maps = _surface(source, sample, 992), _relief(source, 992, 0.52)
        for atlas, tile in zip(out, maps):
            atlas[y:y + 1024, x:x + 1024] = np.pad(
                tile, ((16, 16), (16, 16), (0, 0)), mode="edge"
            )
        return out
    if target not in ("sand", "dune", "earth", "clay", "humus", "duff", "bark", "selva", "ficus"):
        raise ValueError(f"Not a tileable island material: {target}")
    size = size or original[0].shape[0]
    center = 0.685 if target in ("selva", "ficus") else 0.52
    return _surface(source, original[0], size), _relief(source, size, center)


def stone(source, original, write):
    """Add fine mineral grain without moving a runoff channel or a UV seam."""
    # Large features belong to the individual GLB. Use only the upper
    # spatial frequencies of the scan over the baked stone and its ARM map.
    for name in ("granite", "tor", "reef", "shard", "pebble"):
        old = original(name + "-n")
        tile = _relief(source, old.shape[0], 0.52).astype(np.float32)
        slope = old[:, :, :3].astype(np.float32) - 127.5
        slope[:, :, :2] += 0.42 * _fine(tile[:, :, :2])
        slope /= np.maximum(np.linalg.norm(slope, axis=2, keepdims=True), 1)
        old[:, :, :3] = _bytes(127.5 * (slope + 1))
        write(name + "-n", old, quality=92, coverage=True)
        if name != "pebble":
            arm = original(name + "-arm")
            rough = _resize(source("Roughness"), arm.shape[0])
            arm[:, :, 1] = _bytes(arm[:, :, 1] + 0.65 * _fine(rough))
            write(name + "-arm", arm)
    # Horizontal ledges and cliff faces share this triplanar grain field.
    # The other channels describe local barnacle colonies.
    stone = original("intertidal")
    detail = _fine(_resize(source("Bump"), stone.shape[0]))
    stone[:, :, 0] = _bytes(stone[:, :, 0] + 13 * _unit(detail))
    write("intertidal", stone, quality=96)


def _fine(plane):
    low = plane
    for axis in (0, 1):
        low = 0.5 * low + 0.25 * (np.roll(low, 3, axis) + np.roll(low, -3, axis))
    return plane - low

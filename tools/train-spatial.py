"""Fit an equivariant four-tap interpolation kernel. Private, offline rows only."""
import argparse
import json
import math
import os

import numpy as np


def read_rows(files):
    batches = []
    for file in files:
        with open(file, encoding='utf8') as source:
            for line in source:
                data = json.loads(line)
                if (data['signature'] != 'cove-spatial-v1' or data['split'] != 'train'
                        or data['sequence'] not in ('shore', 'understory', 'shallows',
                                                    'swell', 'west-current', 'wash-fit')):
                    raise ValueError('Require spatial rows from training paths only')
                a = np.asarray(data['samples'], dtype='f')
                if a.ndim != 2 or a.shape[1] != 24 or not np.isfinite(a).all():
                    raise ValueError('Invalid spatial training samples')
                scale = data['sizes']['input'][0] / data['sizes']['output'][0]
                if scale not in (.5, 2/3, .75):
                    raise ValueError('Unknown training scale')
                batches.append(np.column_stack((a, np.full(len(a), scale, dtype='f'))))
    return np.concatenate(batches)


def features(xp, rows):
    taps = rows[:, :16].reshape(-1, 4, 4)
    rgb, ids = taps[:, :, :3], taps[:, :, 3]
    dx = xp.abs(rows[:, 19:20] - xp.array([0, 1, 0, 1], dtype='f'))
    dy = xp.abs(rows[:, 23:24] - xp.array([0, 0, 1, 1], dtype='f'))
    base = (1 - dx) * (1 - dy)
    y = (rgb[:, :, 0] + 2 * rgb[:, :, 1] + rgb[:, :, 2]) * .25
    mean = y.mean(axis=1, keepdims=True)
    delta = y - mean
    edge = dx * xp.abs(y - y[:, [1, 0, 3, 2]]) + dy * xp.abs(y - y[:, [2, 3, 0, 1]])
    # Same feature order as gpu/spatial.js. Targets and Advanced colors
    # stay out of both the network and the interpolation prior.
    one = xp.ones_like(y)
    x = xp.stack((one, one * (rows[:, 24:] - .5) * 4, base, one * mean,
                  delta, xp.abs(delta), xp.abs(y - y[:, ::-1]), edge,
                  ids == 5, ids == 6, ids == 8, ids == 4), axis=2)
    return x, rgb, base + .012, rows[:, 16:19], ids


def fit(xp, rows, epochs):
    x, rgb, prior, target, ids = features(xp, xp.asarray(rows))
    # All exposed foam footprints were kept at collection. Give scarce
    # exposed foam and moving surfaces additional weight, including edges.
    importance = (1 + .5 * ((ids == 5) | (ids == 6)).any(axis=1)
                  + 3 * (ids == 8).any(axis=1)).astype('f')
    print('Rows', len(rows), 'footprints', {i: int((ids == i).any(axis=1).sum()) for i in range(9)})
    if not all(bool((ids == i).any()) for i in (5, 6, 8)):
        raise ValueError('Missing foliage, moving water or resolved foam')
    rng = np.random.default_rng(731)
    weights = xp.asarray(rng.normal(0, .36, (13, 4)).astype('f'))
    weights[0] = .2
    m, v, step = 0, 0, 0
    for epoch in range(epochs):
        rate = .003 + .015 * (.5 + .5 * math.cos(math.pi * epoch / epochs))
        order = xp.asarray(rng.permutation(len(rows)))
        for start in range(0, len(rows), 8192):
            index = order[start:start+8192]
            batch = x[index].reshape(-1, 12)
            colors = rgb[index]
            h = xp.maximum(0, batch @ weights[:-1])
            logits = (h @ weights[-1]).reshape(-1, 4)
            kernel = prior[index] * xp.exp2(xp.clip(logits, -3, 3))
            kernel /= kernel.sum(axis=1, keepdims=True)
            out = (colors * kernel[:, :, None]).sum(axis=1)
            # Smoothed absolute error with a quadratic term for strong
            # highlights. Differentiate through the normalized RGB mixture.
            err = out - target[index]
            grad = (err / xp.sqrt(err * err + .000016) + 4 * err) * importance[index, None]
            dl = (grad[:, None, :] * (colors - out[:, None, :])).sum(axis=2)
            dl *= kernel * math.log(2) * (xp.abs(logits) < 3) / len(index)
            dl = dl.reshape(-1, 1)
            dh = dl * weights[-1] * (h > 0)
            dw = xp.concatenate((batch.T @ dh, dl.T @ h)) + .000001 * weights
            step += 1
            m = .9 * m + .1 * dw
            v = .999 * v + .001 * dw * dw
            weights -= rate * (m / (1 - .9**step)) / (xp.sqrt(v / (1 - .999**step)) + 1e-8)
    return weights.tolist()


def references(rows, weights):
    # CPU oracle for the browser parity test. Cover each material without
    # exporting the underlying training set or the reference render.
    ids = rows[:, 3:16:4]
    sample = np.concatenate([rows[(ids == tag).any(axis=1)][:24] for tag in range(9)])
    x, rgb, prior, _, ids = features(np, sample)
    weights = np.round(np.asarray(weights), 7)
    logits = np.maximum(0, x @ weights[:-1]) @ weights[-1]
    kernel = prior * np.exp2(np.clip(logits, -3, 3))
    kernel /= kernel.sum(axis=1, keepdims=True)
    out = (rgb * kernel[:, :, None]).sum(axis=1)
    return [dict(colors=rgb[i].tolist(), frac=row[[19, 23]].tolist(), scale=float(row[24]),
                 ids=ids[i].tolist(), expected=out[i].tolist()) for i, row in enumerate(sample)]


def save(path, data):
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'w') as dest:
        json.dump(data, dest, allow_nan=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+')
    parser.add_argument('--candidate', required=True)
    parser.add_argument('--references')
    parser.add_argument('--epochs', type=int, default=70)
    parser.add_argument('--cuda', action='store_true')
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error('Expected a positive epoch count')
    if args.cuda:
        import cupy as backend
        print('CUDA', backend.cuda.runtime.getDeviceProperties(0)['name'])
    else:
        backend = np
    rows = read_rows(args.files)
    result = fit(backend, rows, args.epochs)
    # Never update game files from a training run.
    if args.references:
        save(args.references, references(rows, result))
    save(args.candidate, {'version': 'spatial-v1', 'weights': result})

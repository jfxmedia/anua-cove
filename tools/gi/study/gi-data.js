import * as T from 'three'
import { layout } from '../../../src/probe-layout.js'
const { nx, ny, nz, keys } = layout
export const giNames = ['base', 'compact', 'full', 'off']
export const giLabel = { off: 'Off', base: 'Base', compact: 'Compact', full: 'Full' }
export const defaultGI = 'off'
export const probeCount = nx * ny * nz

// A PNG stores triples of planes. Repack into key-major arrays once,
// retaining the inactive hours in system memory instead of GPU memory.
export function unpackGI({ width, height, data }, channels) {
  if (width !== (nx * keys * channels) / 3 || height !== ny * nz || data.length !== 4 * width * height)
    throw Error('Wrong cove irradiance atlas dimensions')
  const result = new Uint8Array(probeCount * keys * channels)
  for (let k = 0; k < keys; k++)
    for (let c = 0; c < channels; c++) {
      const col = k * channels + c
      let dst = k * probeCount * channels + c
      for (let row = 0; row < height; row++) {
        let src = 4 * (row * width + nx * Math.floor(col / 3)) + (col % 3)
        for (let x = 0; x < nx; x++, src += 4, dst += channels) result[dst] = data[src]
      }
    }
  return result
}
export function giAssets() {
  const data = {}
  const pending = new Map()
  async function fetchAtlas(id, channels) {
    const file = 'gi-' + id + '.png'
    const image = await new T.ImageLoader().loadAsync(globalThis.anuaFiles?.[file] || './assets/' + file)
    const c = document.createElement('canvas')
    c.width = image.width
    c.height = image.height
    try {
      const ctx = c.getContext('2d')
      ctx.drawImage(image, 0, 0)
      data[id] = unpackGI(ctx.getImageData(0, 0, c.width, c.height), channels)
    } finally {
      c.width = c.height = 1
    }
  }
  function need(id, channels) {
    if (data[id]) return
    if (!pending.has(id))
      pending.set(
        id,
        fetchAtlas(id, channels).finally(() => pending.delete(id)),
      )
    return pending.get(id)
  }
  return {
    data,
    async ensure(mode) {
      await Promise.all([
        (mode === 'compact' || mode === 'full') && need('bounce', 6),
        mode === 'full' && need('shape', 5),
      ])
    },
  }
}

// Two adjacent sun keys. Compact covers RGB, X, Y, Z. Full carries the
// independent second-order terms XX, YY, XY, YZ, ZX.
export function copyPair(data, k, color, direction, shape) {
  const size = probeCount * 2
  for (let i = 0; i < size; i++) {
    const src = (i + probeCount * k) * 6
    const b = data.bounce
    const j = 4 * i
    color[j] = b[src]
    color[j + 1] = b[src + 1]
    color[j + 2] = b[src + 2]
    color[j + 3] = b[src + 3]
    const offset = shape ? j : i * 2
    direction[offset] = b[src + 4]
    direction[offset + 1] = b[src + 5]
    if (shape) {
      const p = (i + probeCount * k) * 5
      direction[j + 2] = data.shape[p]
      direction[j + 3] = data.shape[p + 1]
      shape[j] = data.shape[p + 2]
      shape[j + 1] = data.shape[p + 3]
      shape[j + 2] = data.shape[p + 4]
      shape[j + 3] = 255
    }
  }
}

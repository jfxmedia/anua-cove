// The beach bake shares one UV layout across all the island's strand assets.
// Coordinates, normals and atlas addresses are quantized together before bundling.
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three'
import { shoreParts } from './beach-data.js'

export function beachMesh(id) {
  const bytes = Uint8Array.from(atob(shoreParts[id]), c => c.charCodeAt(0))
  const data = new Uint16Array(bytes.buffer)
  const count = data[0]
  const p = [], n = [], uv = []
  for (let i = 1; i <= count * 8; i += 8) {
    for (let j = 0; j < 3; j++) {
      p.push(data[i + j] / 65535 - .5)
      n.push(data[i + 3 + j] / 32767.5 - 1)
    }
    uv.push(data[i + 6] / 65535, data[i + 7] / 65535)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new Float32BufferAttribute(n, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(new Uint16BufferAttribute(data.subarray(1 + count * 8), 1))
  return g
}

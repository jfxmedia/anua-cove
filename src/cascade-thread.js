import { cascadeSkin } from './cascade-skin.js'
import { unpackCascade } from './cascade-packet.js'

// Only reconstruct this frame's surface. No simulation clocks or collision
// state live on this thread. Return the input storage for the next frame.
const { geometry, update } = cascadeSkin()
let flow
self.onmessage = ({ data: { packet, output } }) => {
  flow = unpackCascade(packet, flow)
  update(packet.t, flow, packet.spray)
  const count = geometry.drawRange.count
  const vertices = geometry.attributes.position.updateRanges[0].count / 3
  output ??= new ArrayBuffer(geometry.index.array.byteLength +
    Object.values(geometry.attributes).reduce((n, a) => n + a.array.byteLength, 0))
  const data = new Float32Array(output)
  let offset = 0
  for (const a of Object.values(geometry.attributes)) {
    const end = vertices * a.itemSize
    data.set(a.array.subarray(0, end), offset)
    offset += end
    a.clearUpdateRanges()
  }
  new Uint16Array(output, offset * 4, count).set(geometry.index.array.subarray(0, count))
  geometry.index.clearUpdateRanges()
  const { buffer } = packet
  self.postMessage({ vertices, count, output, buffer }, [output, buffer])
}
self.postMessage(null)

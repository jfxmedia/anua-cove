// Three owns the geometry. Compact tile spans and static instances in
// the same compute pass before each independently culled view.
import { instanceBatches, instanceStride } from './instances.js'
import { springClusters } from './rock-clusters.js'
import { tileBatches } from './tiles.js'

export function geometryBuffers(device, gpuFoliage = false) {
  const tiles = tileBatches(device)
  const batches = instanceBatches(device, gpuFoliage)
  const reserve = new WeakMap()
  let selected, feedback
  function compact(commands, draws, timer, rocks, camera, frustum, height) {
    let pass
    const begin = () =>
      (pass ??= commands.beginComputePass({ timestampWrites: timer?.('compaction') }))
    selected = rocks && draws.includes(rocks.mesh) && rocks.prepare(camera, frustum, height, begin) ? rocks : null
    tiles.compact(draws, begin, selected?.mesh)
    batches.compact(draws, begin)
    pass?.end()
    if (selected) {
      selected.feedback(commands)
      feedback = selected
    }
  }
  function submitted() {
    feedback?.submitted()
    feedback = null
  }
  const cache = new WeakMap()
  const zero = device.createBuffer({ size: 16, usage: GPUBufferUsage.VERTEX })
  // Compute writes these packed attributes directly. Keep them out of
  // the CPU upload path, including the one-primitive startup draws.
  function storageGeometry(attr, index = false) {
    const output = device.createBuffer({
      size: attr.array.byteLength,
      usage: (index ? GPUBufferUsage.INDEX : GPUBufferUsage.VERTEX) | GPUBufferUsage.STORAGE,
    })
    cache.set(attr, { generated: true, buffer: output })
    return output
  }
  function buffer(attr, index = false) {
    const version = attr.isInterleavedBufferAttribute ? attr.data.version : attr.version
    let rec = cache.get(attr)
    if (rec?.generated || rec?.version === version) return rec.buffer
    let data = attr.array
    if (!index && (attr.isInterleavedBufferAttribute || !(data instanceof Float32Array))) {
      data = new Float32Array(attr.count * attr.itemSize)
      for (let i = 0; i < attr.count; i++)
        for (let j = 0; j < attr.itemSize; j++) data[i * attr.itemSize + j] = attr.getComponent(i, j)
    }
    if (index && data instanceof Uint8Array) data = new Uint16Array(data)
    const size = Math.ceil(data.byteLength / 4) * 4
    if (!rec) {
      const usage = index ? GPUBufferUsage.INDEX : GPUBufferUsage.VERTEX
      const extra = reserve.has(attr) ? reserve.get(attr) * attr.itemSize * 4 : 0
      rec = {
        buffer: device.createBuffer({ size: Math.max(size, 4) + extra, usage: usage | GPUBufferUsage.COPY_DST }),
      }
      cache.set(attr, rec)
    }
    if (size !== data.byteLength) {
      const padded = new Uint8Array(size)
      padded.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
      data = padded
    }
    // Upload an entire fresh allocation, even when the startup pass draws
    // just one primitive. writeBuffer takes the destination in bytes and
    // the source in elements. Both byte ranges must be word aligned.
    // Fall back to the full upload for converted or padded streams.
    const span = attr.updateRanges?.[0]
    if (
      rec.version !== undefined &&
      span &&
      attr.updateRanges.length === 1 &&
      data === attr.array &&
      !attr.isInterleavedBufferAttribute &&
      (span.start * data.BYTES_PER_ELEMENT) % 4 === 0 &&
      (span.count * data.BYTES_PER_ELEMENT) % 4 === 0
    ) {
      device.queue.writeBuffer(rec.buffer, span.start * data.BYTES_PER_ELEMENT, data, span.start, span.count)
    } else device.queue.writeBuffer(rec.buffer, 0, data)
    attr.clearUpdateRanges?.()
    rec.version = version
    return rec.buffer
  }

  function layout(mesh, program) {
    const attrs = [],
      layouts = []
    const batch = batches.get(mesh)
    let packed
    for (const [shaderLocation, name] of program.attributes.entries()) {
      const matrix = name.startsWith('column')
      if (matrix && name !== 'column0') continue
      if (batch && (matrix || name === 'instanceColor' || name === 'firstBlade')) {
        if (!packed) {
          packed = { arrayStride: instanceStride, stepMode: 'instance', attributes: [] }
          layouts.push(packed)
          attrs.push(batch)
        }
        if (matrix) {
          for (let i = 0; i < 4; i++) {
            packed.attributes.push({
              shaderLocation: shaderLocation + i,
              format: 'float32x4',
              offset: 16 * i,
            })
          }
        } else if (name === 'instanceColor') {
          packed.attributes.push({ shaderLocation, format: 'float32x3', offset: 64 })
        } else packed.attributes.push({ shaderLocation, format: 'float32', offset: 76 })
        continue
      }
      const a = matrix
        ? mesh.instanceMatrix
        : name === 'instanceColor'
          ? mesh.instanceColor
          : mesh.geometry.attributes[name]
      if (!a && !['uv', 'normal'].includes(name)) throw Error('Missing vertex attribute ' + name)
      const components = a?.itemSize ?? (name === 'uv' ? 2 : 3)
      const instance = mesh.isPoints || a?.isInstancedBufferAttribute
      layouts.push({
        arrayStride: a ? 4 * components : 0,
        stepMode: instance ? 'instance' : 'vertex',
        attributes: matrix
          ? [0, 1, 2, 3].map((i) => ({
              shaderLocation: shaderLocation + i,
              format: 'float32x4',
              offset: 16 * i,
            }))
          : [
              {
                shaderLocation,
                format: components === 1 ? 'float32' : 'float32x' + components,
                offset: 0,
              },
            ],
      })
      attrs.push(a)
    }
    return { layouts, attrs, key: layouts.map((l) => l.stepMode[0] + l.arrayStride).join('') }
  }
  function draw(pass, mesh, attrs, stats) {
    const g = mesh.geometry,
      index = g.index
    const instances = mesh.isInstancedMesh
      ? mesh.count
      : g.isInstancedBufferGeometry
        ? g.instanceCount
        : 1
    const first = g.drawRange.start
    const count = Math.min(g.drawRange.count, (index || g.attributes.position).count - first)
    if (!instances || count <= 0) return
    const batch = batches.get(mesh)
    for (let i = 0; i < attrs.length; i++) {
      if (batch && attrs[i] === batch) batches.bind(pass, i, batch)
      else pass.setVertexBuffer(i, attrs[i] ? buffer(attrs[i]) : zero)
    }
    if (mesh === selected?.mesh) {
      selected.draw(pass)
      stats.calls++
      stats.gpuRockDraws++
      return
    }
    let calls = 1
    if (mesh.isBatchedMesh) calls = tiles.draw(pass, mesh, count)
    else if (index) {
      const wide = index.array instanceof Uint32Array
      pass.setIndexBuffer(buffer(index, true), wide ? 'uint32' : 'uint16')
      if (batch?.forest?.planes) {
        pass.drawIndexedIndirect(batch.forest.draws, batch.forest.offset)
        stats.calls++
        stats.gpuFoliageDraws++
        // The instance count stays on the GPU. Report direct triangles
        // separately rather than pretending all resident trees were drawn.
        return
      }
      pass.drawIndexed(count, instances, first)
    } else if (mesh.isPoints) pass.draw(4, count, 0, first)
    else pass.draw(count, instances, first)
    stats.calls += calls
    stats.triangles += mesh.isPoints ? count * 2 : (count * instances) / 3
  }
  return {
    layout, draw, compact, upload: tiles.upload, batches, storageGeometry, submitted,
    springClusters: rock => springClusters(device, rock, reserve, buffer),
  }
}

// Match the compiler's vec4 slots. One upload per submission, with a dynamic
// offset per distinct block so successive draws see their own transforms.
export function parameters(device) {
  const data = new Float32Array(512 * 1024)
  const buffer = device.createBuffer({
    size: data.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const alignment = device.limits.minUniformBufferOffsetAlignment / 4
  const layouts = new Map()
  const programs = new WeakMap()
  let next = 0, pass = 0
  function layout(program) {
    let plan = programs.get(program)
    if (plan) return plan
    // Match the complete slot layout, even across shader variants.
    const key = JSON.stringify([program.slots, program.uniforms])
    plan = layouts.get(key)
    if (!plan) {
      const names = program.uniforms.map((field) => field.name)
      const local = ['viewMatrix', 'projectionMatrix', 'cameraPosition', 'modelMatrix', 'fadeSphere']
      const shared = names.filter((name) => !local.includes(name))
      plan = { shared, fades: names.includes('fadeSphere'), pass: -1 }
      layouts.set(key, plan)
    }
    programs.set(program, plan)
    return plan
  }
  function matches(plan, u, matrix, fade) {
    if (plan.pass !== pass || !plan.model.equals(matrix) || (fade && !plan.fade.equals(fade))) return false
    if (plan.source !== u) {
      for (const name of plan.shared) if (plan.source[name] !== u[name]) return false
    }
    return true
  }
  function write(program, mesh, builtins) {
    const base = next
    // Within one synchronous pass camera and lighting are fixed. Different
    // surfaces can bind the same bytes when all remaining inputs match.
    if ((mesh.material.sunPass || mesh.material.defines?.SUN_PASS) && !mesh.isSkinnedMesh) {
      const plan = layout(program)
      const u = mesh.material.uniforms
      const fade = plan.fades && (mesh.userData.fadeSphere ?? u.fadeSphere.value)
      if (matches(plan, u, mesh.matrixWorld, fade)) return plan.offset
      plan.pass = pass
      plan.source = u
      plan.offset = base * 4
      plan.model = mesh.matrixWorld
      plan.fade = fade
    }
    next += Math.ceil((program.slots * 4) / alignment) * alignment
    if (next > data.length) throw Error('Island uniform buffer exhausted')
    data[base] = builtins.width
    data[base + 1] = builtins.height
    data[base + 2] = builtins.direction
    builtins.fadeSphere = mesh.userData.fadeSphere
    builtins.modelMatrix = mesh.matrixWorld
    builtins.bindMatrix = mesh.bindMatrix
    builtins.bindMatrixInverse = mesh.bindMatrixInverse
    for (const { name, slot, count } of program.uniforms) {
      const offset = base + slot * 4
      const value = builtins[name] ?? mesh.material.uniforms[name]?.value
      if (value == null) throw Error('Missing island uniform ' + name)
      if (count > 1) {
        // The compiler reserves four vec4 slots for each mat4, also in arrays.
        const stride = value[0].isMatrix4 ? 16 : 4
        for (let j = 0; j < count; j++) value[j].toArray(data, offset + j * stride)
      } else if (value.toArray) value.toArray(data, offset)
      else if (typeof value === 'object') data.set(value, offset)
      else data[offset] = value
    }
    return base * 4
  }
  return {
    write,
    beginPass() { pass++ },
    buffer,
    upload() {
      if (next) device.queue.writeBuffer(buffer, 0, data, 0, next)
      pass++
      next = 0
    },
  }
}

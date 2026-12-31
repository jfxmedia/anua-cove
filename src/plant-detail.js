import { Box3, Matrix4, Texture, Vector3 } from 'three'

// The same material may appear in a hundred spatial batches. Only keep
// one detailed pair and one request per species atlas. Radii are in metres
// at a 1080 pixel-high view. Broader panels cover more metres per texel.
export const plantRadii = {
  pachira: 6, ramon: 5, ridge: 4, parlor: 3, blade: 4, epiphyte: 3, musa: 6,
  monstera: 3, quequeste: 3, arum: 2.5, fern: 2, calathea: 2, bloom: 2, sward: 2,
  bark: 4, ficus: 4, selva: 4,
}

export function plantSize(id) {
  return [id === 'bark' || id === 'selva' ? 2048 : 4096, id === 'monstera' ? 2048 : 4096]
}

function loadPlate(renderer) {
  return async (id, base, signal) => {
    const file = id + '-4k.webp'
    const response = await fetch(globalThis.anuaFiles?.[file] ?? './assets/' + file, { signal })
    if (!response.ok) throw Error('Missing plant detail ' + id)
    const bitmap = await createImageBitmap(await response.blob(), {
      premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    })
    const texture = new Texture(bitmap)
    try {
      const [w, h] = plantSize(id.replace(/-n$/, ''))
      if (bitmap.width !== w || bitmap.height !== h) throw Error('Unexpected size of ' + id)
      signal.throwIfAborted()
      texture.wrapS = base.wrapS
      texture.wrapT = base.wrapT
      texture.flipY = base.flipY
      texture.anisotropy = base.anisotropy
      texture.needsUpdate = true
      // Allocate during the async load. No decoding or mip generation
      // on the first draw through a new stand.
      await renderer.preparePlantTexture(texture)
      return texture
    } catch (e) {
      texture.dispose()
      throw e
    } finally {
      bitmap.close()
    }
  }
}

// Reuse the instance and tile bounds before wind and shadow padding.
// A spatial lookup also finds plants just behind the eye before a turn.
export function plantDetail(renderer, tex, handheld, params, load = loadPlate(renderer)) {
  if (renderer.capabilities.maxTextureSize < 4096) return
  const override = Number(params.get('plantMiB'))
  const budget = params.has('plantMiB') && Number.isFinite(override) && override >= 0
    ? override : handheld ? 512 : Infinity
  if (!budget) return
  const entries = new Map()
  for (const [id, radius] of Object.entries(plantRadii)) {
    if (!tex[id] || !tex[id + '-n']) continue
    const [width, height] = plantSize(id)
    const cost = width * height * 8 * 4 / 3 / 1048576
    entries.set(id, { id, radius, cost, bases: [tex[id], tex[id + '-n']], score: Infinity, retry: 0 })
  }
  const cells = new Map(), floor = []
  const key = (x, z) => x + 65536 * z
  function track(mesh) {
    const { name, defines } = mesh.material
    const id = defines?.SCAN_BARK ? 'selva' : name === 'grass' ? 'sward' : name
    const item = entries.get(id)
    if (!item || mesh.userData.minRange) return
    if (mesh.userData.moving && mesh.isInstancedMesh && defines?.FLOOR_PATCH) {
      floor.push({ mesh, item })
      return
    }
    return box => {
      const { min, max } = box
      // Culling subsequently expands these boxes to include wind and
      // the trunk foot. Keep the actual foliage bounds for close detail.
      const record = { item, box: box.clone() }
      for (let x = Math.floor(min.x / 10); x <= Math.floor(max.x / 10); x++)
        for (let z = Math.floor(min.z / 10); z <= Math.floor(max.z / 10); z++) {
          const k = key(x, z)
          if (!cells.has(k)) cells.set(k, [])
          cells.get(k).push(record)
        }
    }
  }

  let active, next = 0, closed = false, failures = 0, pressure = 0
  const position = new Vector3(), bounds = new Box3(), transform = new Matrix4()
  function release(item) {
    if (!item.maps) return
    for (const base of item.bases) delete base.userData.plantDetail
    for (const map of item.maps) map.dispose()
    item.maps = null
  }

  async function promote(item) {
    const controller = new AbortController()
    active = { item, controller }
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)])
    const maps = []
    try {
      for (const base of item.bases) {
        maps.push(await load(item.id + (maps.length ? '-n' : ''), base, signal))
        signal.throwIfAborted()
      }
      // Resolve the pair together between frames for the eye, mirrors
      // and sun. Keep the base textures valid throughout a failed load.
      item.maps = maps
      for (let i = 0; i < 2; i++) item.bases[i].userData.plantDetail = maps[i]
    } catch (e) {
      for (const map of maps) map.dispose()
      if (!controller.signal.aborted) {
        item.retry = performance.now() + 60000
        failures++
        if (e.constructor?.name === 'GPUOutOfMemoryError') pressure++
      }
    } finally {
      active = null
    }
  }

  function update(eye, volume, height, now = performance.now()) {
    if (closed || now < next) return
    next = now + 250
    const scale = Math.min(1.6, Math.max(.58, height / 1080))
    const col = Math.floor(eye.x / 10), row = Math.floor(eye.z / 10)
    for (const entry of entries.values()) entry.score = Infinity
    for (let x = col - 1; x <= col + 1; x++) for (let z = row - 1; z <= row + 1; z++) {
      const group = cells.get(key(x, z))
      if (!group) continue
      for (const { item, box } of group) {
        const distance = box.distanceToPoint(eye)
        const score = (distance + .2) / (item.radius * scale)
        if (score < item.score && score < 1.35)
          item.score = Math.min(item.score, score * (volume.intersectsBox(box) ? 1 : 1.8))
      }
    }
    // Moving ground cover already has a compact list of live transforms.
    for (const { mesh, item } of floor) {
      if (!mesh.visible) continue
      for (let i = 0; i < mesh.count; i++) {
        position.fromArray(mesh.instanceMatrix.array, 16 * i + 12)
        // The root can be out of frame while a fern crosses the lens.
        if (position.distanceToSquared(eye) > (item.radius * scale * 1.35 + 3) ** 2) continue
        mesh.getMatrixAt(i, transform)
        bounds.copy(mesh.geometry.boundingBox).applyMatrix4(transform)
        const score = bounds.distanceToPoint(eye) / (item.radius * scale)
        if (score < item.score && volume.intersectsBox(bounds)) item.score = score
      }
    }
    // Retain near misses through short turns. The phone budget is for
    // additional RGBA8 mips only. Desktop has no count or memory cap.
    const ranked = []
    for (const item of entries.values()) {
      if (item.maps || active?.item === item) item.score *= .74
      if (item.score <= 1 && now >= item.retry) {
        item.last = now
        ranked.push(item)
      } else if (item.maps && now - item.last < 4500) ranked.push(item)
      else release(item)
    }
    ranked.sort((a, b) => a.score - b.score)
    let used = 0, request, keepLoading = false
    for (const item of ranked) {
      if (used + item.cost > budget) {
        release(item)
        continue
      }
      used += item.cost
      if (item === active?.item) keepLoading = true
      if (!item.maps && !request) request = item
    }
    if (active && !keepLoading) active.controller.abort()
    if (!active && request) void promote(request)
  }

  return {
    track, update,
    stats() {
      const live = [...entries.values()].filter(entry => entry.maps)
      return { loaded: live.map(entry => entry.id), pending: active?.item.id, failures, pressure,
        MiB: live.reduce((n, entry) => n + entry.cost, 0) }
    },
    dispose() {
      closed = true
      active?.controller.abort()
      for (const item of entries.values()) release(item)
      cells.clear()
      floor.length = 0
    },
  }
}

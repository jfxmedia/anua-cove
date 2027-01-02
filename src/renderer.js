import { islandFar } from './view-distance.js'
import { createShoreBird } from './grackle.js'
import { birdSenses } from './bird-senses.js'
import { canSee, clearLine, sightCeiling } from './grackle-sight.js'
import { createSanderlings } from './sanderlings.js'
import { createGhostCrabs } from './ghost-crabs.js'
import { riverPerches } from './river-perches.js'
import { createRiverBirds } from './river-birds.js'
import { canopySites } from './canopy-sites.js'
import { createTodies } from './todies.js'
import { createCanopyBirds } from './canopy-birds.js'
import { jetty } from './jetty.js'
import { createSeabirds } from './seabirds.js'
import { geometryContacts } from './geometry-contacts.js'
import { ridgeTrees } from './ridge-trees.js'
import { easternForest } from './eastern-forest.js'
import { trailFloor } from './trail-floor.js'
import { moor } from './marisol.js'
import { indexObstacles } from './collisions.js'
import { cliffRocks } from './cliff-rocks.js'
import { prepareCove } from './startup.js'
import { plantDetail } from './plant-detail.js'
import { materialArrays } from './material-arrays.js'
import { sceneryVisibility, supportsTileBatches, viewVolume } from './visibility.js'
import { causticProjector } from './caustics.js'
import { installWaves } from './surf.js'
import { offshoreWind } from './sea-wind.js'
import { clearWave, manualWave } from './sets.js'
import * as T from 'three'
import { atmosphere, skyDome, uniform } from './atmosphere.js'
import { placements } from './coast.js'
import { impressions } from './impressions.js'
import { Swash } from './swash.js'
import { scenery, terrain, geology } from './geometry.js'
import { batchBeachRocks, batchBeachShadows, batchCoastCells } from './beach-mesh.js'
import { rainCurtain } from './rain-curtain.js'
import { rainShower } from './rain-shower.js'
import { leafDew } from './dew.js'
import { BrushField } from './brush.js'
import { SprayFronds } from './spray-fronds.js'
import { groundCover } from './understory.js'
import { batchPalms, plant } from './vegetation.js'
import { lightField } from './light-field.js'
import { waterSettings } from './quality.js'
import { effectScales, projectorWidth } from './resolution.js'
import { irradiance } from './irradiance.js'
import { materialFootprint } from './surfaces.js'
import { exposure } from './exposure.js'
import { rockGrit } from './rock-grit.js'
import { mossShoots } from './moss-shoots.js'
import { traveler } from './traveler.js'
import { followCamera } from './camera.js'
import { cloudShadows } from './cloud-shadow.js'
import { sunShadows } from './shadows.js'
import { fallsMirror } from './falls-mirror.js'
import { refreshMirror, mirrorVisibility, reflectedLens, boatNeedsMirror } from './reflection.js'
import { ocean } from './water.js'
import { passWorkCounter } from './telemetry.js'
// Requiring both switches keeps legacy bookmarks (including PC ?msaa=1)
// on their original sampling policy. Never write a profile from a URL.
export function reconstructionMode(params, storage) {
  const name = params.get('upscale')
  if (params.get('msaa') !== '1' || (name !== 'reconstruct' && name !== 'control')) return null
  let saved
  try {
    saved = storage?.getItem('anua.renderScale')
  } catch {}
  return { name, initialScale: saved == null ? 75 : null }
}
export function islandSamples(handheld, singleSample, maxSamples) {
  return maxSamples >= 4 && !(handheld && singleSample) ? 4 : 0
}
export function createView(
  renderer, loaded, temporal = false, handheld = false, singleSample = false, spatial = false,
  seaProfile = null, motionStudy = false, initialSampling = null,
) {
  const compact = false
  if (!loaded.wavesReady) {
    loaded.tex.swell = installWaves(loaded.tex.swell, loaded.seaSeed)
    loaded.wavesReady = true
  }
  const colliders = [],
    swash = new Swash(compact, true)
  const world = new T.Scene(),
    camera = new T.PerspectiveCamera(65, 1, 0.035, islandFar)
  const { u, clock } = atmosphere(loaded.seaSeed)
  const shade = cloudShadows(u)
  const indirect = irradiance(
    u,
    loaded.tex.light.image,
    loaded.tex['island-light'].image,
    loaded.tex['leaf-shelter'].image,
  )
  u.showSurface = uniform(true)
  u.particleEffects = uniform(true)
  u.eyeDepth = uniform(0)
  u.trackFrame = uniform(new T.Vector4(0, 0, 0, 0))
  u.trackVP = uniform(new T.Matrix4())
  u.poolMap = uniform(null)
  u.fallSpray = uniform(null)
  u.surfOrigin = uniform(swash.surfOrigin)
  u.wavelets = uniform(null)
  u.rippleOrigin = uniform(new T.Vector2(-16, -11))
  u.causticCenter = uniform(new T.Vector2())
  u.wakeRegion = uniform(new T.Vector4())
  u.rockWet = uniform(swash.contact.wet)
  u.waveMap = uniform(loaded.tex.swell)
  u.bigWave = uniform(new T.Vector2())
  u.seaWind = uniform(new T.Vector4(1, 0, 0, 0))
  u.advancedLight = uniform(true)
  u.causticMap = uniform(null)
  u.causticBias = uniform(0)
  u.causticQuality = uniform(waterSettings.caustics)
  u.mirrorConfidence = uniform(1)
  u.mirrorHeight = uniform(0)
  u.mirrorDetail = uniform(waterSettings.reflections)
  u.seaMist = uniform(waterSettings.mist)
  u.foamAmount = uniform(waterSettings.foam)
  u.creekScale = uniform(1)
  u.events = uniform(Array.from({ length: 7 }, () => new T.Vector4(0, 0, -10, 0)))
  const brush = new BrushField()
  brush.spray = new SprayFronds(brush)
  u.spraySlots = uniform(brush.spray.range)
  u.brushMap = uniform(brush.texture)
  u.rotations = uniform(brush.rotations)
  u.activeHinges = uniform(brush.activeHinges)
  u.rainSlots = uniform(brush.leafRain.range)
  u.shoreMap.value = swash.map
  u.grit.value = loaded.tex.foam
  u.bladeAtlas = uniform(loaded.tex.blade)
  const layers = materialArrays(renderer, loaded.tex)
  u.terrainMaps = uniform(layers.terrain)
  u.shoreBubbles = uniform(layers.sea)
  if (renderer.capabilities.separateSea) {
    u.foamMap = uniform(loaded.tex.foam)
    u.chopMap = u.shoreBubbles
  } else u.seaMaps = u.shoreBubbles
  u.sandReflection = uniform(null)
  u.mirrorVP = uniform(new T.Matrix4())
  const samples = compact ? 0 : islandSamples(handheld, singleSample, renderer.capabilities.maxSamples)
  u.multisample = uniform(samples > 1)
  // Antialiasing is independent of the compact material's baked shader profile.
  u.mobileMaterial = uniform(compact)
  u.focus = uniform(new T.Vector4())
  u.soles = uniform(new T.Vector4(100, 100, 100, 100))
  u.heels = uniform([new T.Vector3(), new T.Vector3()])
  const marks = impressions(u, swash, compact)
  const deposit = (...args) => marks.memory.deposit(...args)
  const env = scenery(world, u, loaded, swash, colliders, compact)
  env.brush = brush
  env.stampCrown = indirect.stampCrown
  const tile = placements()
  terrain(env)
  geology(env, tile.rocks)
  const posts = jetty(env)
  u.rockFlow = uniform(swash.flow.bake())
  u.poolMap.value = swash.installPool(compact, true, loaded.seaSeed)
  u.fallSpray.value = swash.creek.cascade.drips.sources
  swash.creek.cascade.enableFluid(renderer.springFluid?.())
  env.canopy = canopySites(colliders, env.birdPerches ??= [])
  plant(env, tile.palms)
  const garden = groundCover(env)
  env.flush()
  batchBeachRocks(world, env)
  batchBeachShadows(world, env)
  batchCoastCells(world, env)
  easternForest(env, indirect.stampCrown)
  ridgeTrees(env, indirect.stampCrown)
  batchPalms(world, env)
  indirect.finishCanopy()
  const updateFloor = trailFloor(world, env)
  const boat = moor(env, u)
  cliffRocks(env)
  const contacts = geometryContacts(swash, world)
  const perches = riverPerches(env)
  indexObstacles(colliders)
  env.canopy.finish()
  const dome = skyDome(u)
  dome.layers.enable(2)
  world.add(dome)
  const stone = new T.Mesh(loaded.meshes.pebble, env.material('pebble', ['DOUBLE']))
  stone.name = 'Thrown stone'
  const pebbleScale = new T.Vector3(.127, .21, .115)
  if (!stone.geometry.boundingBox) stone.geometry.computeBoundingBox()
  const rockSize = stone.geometry.boundingBox.getSize(new T.Vector3())
  const rockCenter = stone.geometry.boundingBox.getCenter(new T.Vector3())
  const offset = new T.Vector3()
  let lodged
  stone.scale.copy(pebbleScale)
  stone.visible = false
  world.add(stone)
  const chase = followCamera(camera, u)
  const avatar = traveler(world, env, loaded, u)
  swash.creek.contactPose = avatar.contactPose
  loaded.study?.build(env, renderer, world, u)
  const diagnostic = new URLSearchParams(globalThis.location?.search ?? '')
  const grackle = createShoreBird(
    world, u, colliders, env.birdPerches ?? [], swash, env.birdTrunks, env.birdCanopy,
    diagnostic.get('birds'),
  )
  grackle.habitat.aboveSurface = sightCeiling(env.floorPatches[0], colliders)
  const sanderlings = createSanderlings(world, u, swash, grackle)
  const ghostCrabs = createGhostCrabs(world, u, swash, grackle.habitat, env.floorPatches)
  const riverBirds = createRiverBirds(world, u, perches, swash, grackle.habitat, grackle.birds)
  const canopyBirds = createCanopyBirds(world, u, env.canopy)
  const todies = createTodies(world, u, env, grackle.habitat, swash)
  const seabirds = createSeabirds(world, u, posts, swash, diagnostic.get('start') === 'pilings')
  const senses = birdSenses({ grackle, sanderlings, riverBirds, canopyBirds, todies, seabirds }, u, (a, b, t) => {
    if (a.group === grackle) return canSee(a.bird, b, t, 0.06)
    const sand = a.group === sanderlings, small = a.group === todies
    const eye = { x: a.x, y: a.y + (small ? 0.04 : sand ? 0.13 : 0.12), z: a.z }
    const bill = { x: b.x, y: b.y + (small ? 0.035 : sand ? 0.025 : 0.06), z: b.z }
    return clearLine(grackle.habitat, eye, bill, t) && (!small || todies.visible(eye, bill, t)) &&
      (a.group !== canopyBirds || canopyBirds.visible(eye, bill))
  })
  const shadows = sunShadows(world, u, compact)
  const terrainBlocks = handheld && diagnostic.has('verify') &&
    diagnostic.get('terrainBlocks') === '1' && supportsTileBatches(renderer)
  const clusterLod = !terrainBlocks && diagnostic.get('clusterLod') === '1' && supportsTileBatches(renderer)
  const plants = plantDetail(renderer, loaded.tex, handheld, diagnostic)
  const visibility = sceneryVisibility(
    world,
    u.sun.value,
    supportsTileBatches(renderer),
    renderer.instanceBatches,
    terrainBlocks,
    handheld,
    clusterLod,
    plants,
  )
  // Install after static visibility indexing so the moving chips keep their transforms.
  const moss = mossShoots(world, u)
  const grit = rockGrit(
    world,
    loaded.meshes['pebble-lo'],
    env.material('pebble', ['DOUBLE', 'STRANDED']),
    avatar.actor,
  )
  const base = new T.WebGLRenderTarget(1, 1)
  // Only the main opaque target uses the streamed rock draw. Mirrors,
  // sunlight, startup and the reference switch retain their own tile lists.
  if (env.springRock && diagnostic.get('rockClusters') !== '0')
    base.springClusters = renderer.springClusters?.(env.springRock)
  base.samples = initialSampling ? 0 : samples
  base.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType)
  const caustics = causticProjector(u, camera)
  const reflection = new T.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  // The water cone is capped at 42 and both foam terms are normalized.
  // Wet sand reaches level 4, the screen-edge fade 2.4 and ray correction 1.65.
  reflection.texture.userData.maxSampleLod = 0.12 + 0.5 * Math.log2(1 + 42) + 0.94 + 0.81
  const mirrorCam = new T.PerspectiveCamera()
  mirrorCam.layers.set(2)
  const projection = {
    phoneEffects: uniform(false),
    eyeToWorld: uniform(new T.Matrix4()),
    mirror: uniform(reflection.texture),
    under: uniform(base.texture),
    depth: uniform(base.depthTexture),
    clip: uniform(new T.Vector2(camera.near, camera.far)),
    size: uniform(new T.Vector2()),
    reflectionVP: u.mirrorVP,
    // The scattering integral already includes the local cloud path.
    sunlight: u.clearSun,
  }
  const dew = leafDew(world, u, projection.size, brush, garden.tips, deposit, garden.leaves)
  brush.spray.setup(colliders)
  const lighting = lightField(u, projection, compact)
  const spatialEnabled = handheld && spatial
  const legacy = temporal && !spatialEnabled && !initialSampling && !motionStudy
  const metering = exposure(compact, u.darkness, legacy ? projection : null, spatialEnabled, u)
  const activeSeaProfile = handheld ? seaProfile : null
  const water = ocean(u, compact, world, projection, deposit, swash, renderer, dew, activeSeaProfile)
  water.rafts.prepare(colliders)
  const curtain = rainCurtain(water.waterScene, water.surfaceMaterial.uniforms)
  const shower = rainShower(water.waterScene, water.surfaceMaterial.uniforms)
  grackle.habitat.impact = water.impact
  // Only the background copy leaves composite alpha clear. Water and
  // spray must not inherit the motion of the bed beneath them.
  let motion, reconstruction
  let trackSurfaces = false, nativeAA = false
  function setSurfaceTracking(enabled) {
    if (enabled === trackSurfaces) return
    trackSurfaces = enabled
    if (reconstruction?.active)
      reconstruction.resize(
        base.width, base.height, renderer.domElement.width, renderer.domElement.height,
        water.backgroundCopy, true, nativeAA, enabled ? water.surfaceMaterial : null,
      )
  }
  if (!initialSampling && motionStudy && handheld && singleSample && !samples) {
    metering.composite.alphaSkip = water.backgroundCopy
    motion = renderer.motionInputs(base, metering.composite, boat.hull, stone)
  }
  function resetHistory() {
    reconstruction?.reset()
    motion?.reset()
  }
  contacts.watch()
  const placeMirror = reflectedLens()
  const candidateLens = new T.PerspectiveCamera(), candidateFrustum = new T.Frustum()
  const plane = fallsMirror(colliders, grackle.habitat.aboveSurface)
  const receivers = mirrorVisibility(renderer.receiverProbe)
  let adaptive = false,
    oldReflection = -10,
    reflectedActor = false,
    reflectedBoat = true,
    lastHour = -1,
    lastPos = new T.Vector3(100, 0, 0),
    lastRot = new T.Quaternion()
  let effects = effectScales.full
  let sunGrid = effects.caustics
  function resize(width, height, aspect, outputWidth = width, outputHeight = height, preset = 'full', upscale = initialSampling) {
    nativeAA = upscale === 'aa'
    const reconstruct = nativeAA || upscale === 'reconstruct'
    const nextSamples = upscale ? 0 : samples
    if (base.samples !== nextSamples) {
      // Even a manual 75% -> Quality change needs fresh attachment descriptors.
      base.dispose()
      base.samples = nextSamples
    }
    u.multisample.value = nextSamples > 1
    if (reconstruct && !reconstruction)
      reconstruction = renderer.reconstruction(base, metering.composite, boat.hull, stone)
    const previousEffects = effects
    effects = Object.hasOwn(effectScales, preset) ? effectScales[preset] : effectScales.full
    u.reducedEffects.value = effects !== effectScales.full
    projection.phoneEffects.value = handheld && u.reducedEffects.value
    base.orderFoliage = projection.phoneEffects.value && nextSamples === 4
    if (renderer.domElement.width !== outputWidth || renderer.domElement.height !== outputHeight)
      renderer.setSize(outputWidth, outputHeight, false)
    projection.size.value.set(width, height)
    camera.aspect = aspect
    camera.fov = aspect < 1 ? Math.min(91, 64 / Math.pow(aspect, 0.47)) : 64
    camera.updateProjectionMatrix()
    base.setSize(width, height)
    sunGrid = projectorWidth(effects, width, height)
    // Scale the filter footprint in metres with the map's texel density.
    // Leave some low-pass filtering at small sizes to suppress sparkling.
    u.causticBias.value = Math.max(-0.55, Math.min(0, Math.log2(sunGrid / 1024)))
    lighting.resize(width, height, effects.lighting)
    metering.resize(width, height, outputWidth, outputHeight)
    motion?.reset()
    reconstruction?.resize(
      width, height, outputWidth, outputHeight, water.backgroundCopy, reconstruct, nativeAA,
      reconstruct && trackSurfaces ? water.surfaceMaterial : null, previousEffects !== effects,
    )
    u.detailFootprint.value = materialFootprint(width, height, outputWidth, outputHeight, reconstruction?.active)
    const sc = effects.mirror
    reflection.setSize(Math.max(1, Math.ceil(width * sc)), Math.max(1, Math.ceil(height * sc)))
    oldReflection = -10
    receivers.reset()
    plane.reset()
    caustics.invalidate()
  }
  function updateAtmosphere(time, hour, observer) {
    u.t.value = time
    offshoreWind(time, u.seaWind.value)
    clock(hour, observer)
  }
  let inspecting = false
  function render(
    player,
    time,
    hour,
    pebble,
    benchmark = null,
    flight = null,
    autoSample = null,
    prepared = null,
  ) {
    renderer.info.reset()
    const rock = pebble || player.lodgedStone || player.sunkStone
    if (lodged !== player.lodgedStone) {
      oldReflection = -10
      lodged = player.lodgedStone
    }
    stone.visible = !!rock
    if (rock) {
      stone.userData.throwSeed = rock.seed ?? rock.id?.seed
      stone.position.copy(rock)
      if (rock.spin !== undefined) stone.rotation.set(rock.angleX, rock.angleY, rock.angleZ, 'YXZ')
      else stone.rotation.set(0, 0, 0)
      if (rock.radius) {
        stone.scale.setScalar(2 * rock.radius).divide(rockSize)
      } else stone.scale.copy(pebbleScale)
      stone.position.sub(offset.copy(rockCenter).multiply(stone.scale).applyQuaternion(stone.quaternion))
    }
    const observer = flight || player
    const frozen = !!flight && flight.paused !== false
    updateAtmosphere(time, hour, observer)
    const wave = manualWave(time)
    u.bigWave.value.set(wave.origin, wave.amplitude)
    if (indirect.update(hour)) oldReflection = -10
    const beforeShore = prepared?.start ?? (benchmark ? performance.now() : 0)
    const priorShore = prepared?.previous ?? swash.last
    if (!frozen && !prepared) swash.update(time, hour, player, false, null, null, observer)
    const afterShore = benchmark ? performance.now() : 0
    const sample = benchmark
      ? benchmark.gpu?.sample(benchmark.elapsed, !!benchmark.island)
      : autoSample
    const passWork = benchmark ? passWorkCounter(renderer.info.render) : null
    passWork?.mark('ripples')
    sample?.mark('ripples')
    if (!frozen) {
      boat.update(time)
      water.step(time, player, contacts, observer)
      senses.step(time)
      grackle.step(time, player, hour)
      sanderlings.step(time, player, hour)
      ghostCrabs.step(time, player, hour)
      riverBirds.step(time, player, hour)
      canopyBirds.step(time, player, hour)
      todies.step(time, player, hour)
      seabirds.step(time, player, hour)
    }
    const afterEffects = benchmark ? performance.now() : 0
    let show
    if (flight) {
      // The skeleton is already posed, even when hidden in first person.
      if (frozen) water.inspectFalls(time, flight, player)
      camera.position.copy(flight)
      camera.rotation.set(flight.pitch, flight.yaw, 0, 'YXZ')
      if (camera.zoom !== 1) {
        camera.zoom = 1
        camera.updateProjectionMatrix()
      }
      u.focus.value.w = 0
      show = camera.position.distanceToSquared(player) > 0.16
      if (frozen) {
        if (show && !avatar.actor.visible) avatar.actor.updateMatrixWorld(true)
        avatar.actor.visible = show
      }
    }
    if (!frozen) {
      marks.draw(renderer, player, time, hour)
      if (!flight) show = chase.update(player, time)
      avatar.update(player, time, show)
      grit.update(player, time)
      brush.step(avatar.body, time)
      brush.spray.step(swash.creek.cascade)
      if (u.particleEffects.value) dew.step(time, hour, player)
    }
    if (pebble) avatar.followGrip(player, stone.position)
    const afterActor = benchmark?.island ? performance.now() : 0
    camera.updateMatrixWorld()
    projection.eyeToWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    u.eyeDepth.value = swash.level(camera.position.x, camera.position.z, time) - camera.position.y
    shower.step()
    curtain.visible = u.rainCell.value.w > 0 && u.eyeDepth.value < -.028
    // Reflections reproject the last mirrored view between updates.
    const shoreStep = priorShore !== swash.last
    // Only stagger secondary passes on reduced presets. Full remains the
    // reference, including for players who chose Adaptive reflections.
    const reducedAdaptive = adaptive && effects !== effectScales.full && !frozen && !inspecting
    const stagger = reducedAdaptive && shoreStep
    const phoneReuse = reducedAdaptive && projection.phoneEffects.value
    const canSkip = adaptive && !frozen && !show && !pebble && oldReflection >= 0
    // Only a paused inspection needs an immediate mirror exchange.
    plane.update(camera, observer, time, !frozen && u.mirrorDetail.value > 0)
    if (plane.force) {
      receivers.reset()
      caustics.invalidate()
    }
    const hidden = !plane.force && receivers.hidden(camera, time, canSkip, plane.height)
    const nearBoat = boat.near(camera.position)
    const boatGuard = phoneReuse && !hidden && u.mirrorDetail.value > 0 && nearBoat
    let inLens = false
    if (boatGuard) {
      placeMirror(camera, candidateLens, plane.height)
      inLens = boat.inMirror(viewVolume(candidateLens, candidateFrustum), u.sun.value)
    }
    const boatRefresh = boatNeedsMirror(nearBoat, phoneReuse, reflectedBoat, inLens)
    // Keep the cached reflected lens available to the light projector on
    // a still phone. Never expand the shadow or scenery lists for it.
    const stillMirror = phoneReuse && canSkip && !hidden && u.mirrorDetail.value > 0 &&
      !reflectedActor && !boatRefresh && Math.abs(hour - lastHour) <= 0.001 &&
      camera.position.equals(lastPos) && camera.quaternion.equals(lastRot) &&
      camera.projectionMatrix.equals(mirrorCam.projectionMatrix)
    const refresh =
      !hidden &&
      u.mirrorDetail.value > 0 &&
      (plane.force ||
        frozen ||
        inspecting ||
        camera.projectionMatrix.elements[5] !== mirrorCam.projectionMatrix.elements[5] ||
        Math.abs(hour - lastHour) > 0.001 ||
        reflectedActor !== show ||
        refreshMirror(
          adaptive,
          shoreStep,
          time - oldReflection,
          camera.position.distanceToSquared(lastPos),
          1 - Math.abs(lastRot.dot(camera.quaternion)),
          show || !!pebble || boatRefresh,
          u.mirrorDetail.value,
          stagger,
          // If the last mirror landed on a full shore update, take the
          // next quiet slot. Otherwise two 30 Hz clocks can lock together.
          phoneReuse && oldReflection !== swash.last,
        ))
    inspecting = frozen
    if (refresh) {
      reflectedActor = show
      // When out of range, retain the conservative default. The first
      // newly-near frame then clears/refreshes any previously drawn hull.
      reflectedBoat = !boatGuard || inLens
      placeMirror(camera, mirrorCam, plane.height)
    }
    // A trunk can retract the third-person boom by metres in one frame.
    // Follow the traveler for range fades and cell residency, but always
    // use the actual lens for projection and frustum culling.
    const anchor = player.third && !flight ? player : camera.position
    // Bound simplification in display pixels even when the input is upscaled.
    const terrainHeight = clusterLod ? Math.max(base.height, renderer.domElement.height) : base.height
    visibility.cameras(camera, mirrorCam, refresh, brush.active, anchor, effects !== effectScales.full, terrainHeight)
    updateFloor(anchor, visibility.floor)
    plants?.update(camera.position, visibility.eye, renderer.domElement.height)
    // The world root is identity. Passes change draw lists and uniforms,
    // never transforms. The traveler already updated its contact chains.
    world.matrixWorldAutoUpdate = false
    for (const child of world.children) if (child !== avatar.actor) child.updateMatrixWorld()
    const priorFixed = benchmark && shadows.passes.static
    const priorMoving = benchmark && shadows.passes.moving
    const priorLight = benchmark && caustics.passes
    passWork?.mark('shadows')
    sample?.mark('shadows')
    shade.render(renderer, hour)
    shadows.render(renderer, hour, visibility, observer)
    passWork?.mark('caustics')
    sample?.mark('caustics')
    // At 30 Hz a small timing variation can expire the projection on the
    // quiet frame, just before the mirror asks for its own coverage.
    const reserve = stillMirror && !refresh ? viewVolume(mirrorCam, candidateFrustum) : null
    const carryLight = stillMirror || ((stagger || phoneReuse) && !refresh && !show && !pebble)
    caustics.render(renderer, visibility, observer, sunGrid, carryLight, reserve)
    if (refresh) {
      passWork?.mark('mirror')
      sample?.mark('mirror')
      u.sandReflection.value = null
      u.reflected.value = true
      visibility.prepare(mirrorCam, 2)
      renderer.setRenderTarget(reflection)
      renderer.render(world, mirrorCam)
      u.reflected.value = false
      // Publish the matrix and level together with their matching pixels.
      projection.reflectionVP.value.multiplyMatrices(
        mirrorCam.projectionMatrix,
        mirrorCam.matrixWorldInverse,
      )
      u.mirrorHeight.value = plane.height
      plane.drawn()
      u.sandReflection.value = reflection.texture
      oldReflection = time
      lastPos.copy(camera.position)
      lastRot.copy(camera.quaternion)
    }
    u.mirrorConfidence.value = plane.alpha
    passWork?.mark('scenery')
    sample?.mark('scenery')
    lastHour = hour
    const cullStart = benchmark?.island ? performance.now() : 0
    visibility.prepare(camera, 0)
    moss.update(camera, visibility.eye, base.height)
    const cullMs = benchmark?.island ? performance.now() - cullStart : undefined
    // The bank test needs the current eye's opaque terrain selection.
    water.cull(visibility.eye, camera.position, visibility.waterView, prepared?.falls)
    // Keep the nominal lens for mirror scheduling, shadows and simulation.
    // Apply the same jitter only to the main eye and its dependent passes.
    const inverse = projection.eyeToWorld.value
    if (reconstruction?.active) {
      reconstruction.begin(camera, time, u)
      inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    }
    try {
      renderer.batch(() => {
        renderer.setRenderTarget(base)
        renderer.render(world, camera)
        passWork?.mark('lighting')
        sample?.mark('lighting')
        lighting.render(renderer, camera)
      })
      if (canSkip) receivers.sample(camera, time, base.depthTexture, projection.eyeToWorld.value, plane.height)
      passWork?.mark('sea')
      sample?.mark('sea')
      renderer.batch(() => {
        water.drawBreakers(visibility.eye, camera, projection.size.value.y)
        renderer.setRenderTarget(metering.composite)
        renderer.render(water.waterScene, camera, 'seaRaster')
        passWork?.mark('exposure')
        sample?.mark('exposure')
        motion?.draw(time, hour, camera, inverse)
        const resolved = reconstruction?.draw(time, hour, camera, inverse, u.eyeDepth.value)
        metering.render(renderer, time, camera, resolved)
      })
    } finally {
      if (reconstruction?.active) {
        u.trackFrame.value.x = 0
        reconstruction.finish(camera)
        inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      }
    }
    passWork?.mark()
    sample?.mark()
    if (benchmark)
      benchmark.workload.push({
        at: benchmark.elapsed,
        shoreMs: (prepared?.end ?? afterShore) - beforeShore + (prepared?.commitMs ?? 0),
        basinsMs: prepared?.basinsMs,
        basinWork: prepared?.basinWork,
        poolWorker: prepared?.poolWorker,
        poolWaitMs: prepared?.poolWaitMs,
        atlasMs: prepared?.atlasMs,
        commitMs: prepared?.commitMs,
        shoreUpdated: shoreStep,
        worker: prepared?.worker,
        waitMs: prepared?.waitMs ?? 0,
        repeat: benchmark.repeat,
        warmup: benchmark.warmup,
        effectsMs: afterEffects - afterShore,
        actorMs: benchmark.island ? afterActor - afterEffects : undefined,
        cullMs,
        callbackMs: performance.now() - benchmark.tickStart,
        fixed: shadows.passes.static !== priorFixed,
        moving: shadows.passes.moving !== priorMoving,
        caustic: caustics.passes !== priorLight,
        mirror: refresh,
        gpu: sample?.values,
        gpuPacing: sample?.pacing,
        passWork: passWork?.values,
        sprayDrops: water.sprayCount,
        breakerPatches: water.breakers?.count ?? 0,
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        gpuFoliageDraws: renderer.info.render.gpuFoliageDraws,
        gpuRockDraws: renderer.info.render.gpuRockDraws,
      })
  }
  function dispose() {
    loaded.study?.dispose()
    const materials = new Set(),
      geometries = new Set()
    for (const root of [world, water.waterScene])
      root.traverse((o) => {
        if (o.material) materials.add(o.material)
        if (o.geometry) geometries.add(o.geometry)
        if (o.isInstancedMesh) o.dispose()
      })
    materials.forEach((m) => {
      m.sunPass?.dispose()
      m.dispose()
    })
    geometries.forEach((g) => g.dispose())
    plants?.dispose()
    moss.dispose()
    base.springClusters?.dispose()
    visibility.dispose()
    layers.dispose()
    u.twilightMap.value.dispose()
    u.skyMap.value.dispose()
    u.rainCurve.value.dispose()
    lighting.dispose()
    motion?.dispose()
    reconstruction?.dispose()
    metering.dispose()
    marks.dispose()
    indirect.dispose()
    brush.dispose()
    swash.survey = null
    swash.creek.reset()
    swash.creek.cascade.fluid.dispose()
    swash.parallel?.stop()
    swash.basins?.invalidate()
    swash.basins?.stop()
    swash.pool.dispose()
    swash.sand.dispose()
    swash.roaming?.dispose()
    swash.atlas.dispose()
    swash.map.dispose()
    swash.contact.dispose()
    swash.rocks.texture.dispose()
    contacts.dispose()
    water.stopFallsWorker()
    water.wavelets.dispose()
    water.breakers?.dispose()
    swash.currentMap.dispose()
    swash.flow.map.dispose()
    shade.dispose()
    shadows.dispose()
    avatar.dispose()
    base.dispose()
    receivers.dispose()
    reflection.dispose()
    caustics.dispose()
  }
  function cameraCut() {
    chase.cut()
    resetHistory()
    oldReflection = -10
    receivers.reset()
    plane.reset()
    caustics.invalidate()
  }
  function reset() {
    clearWave()
    cameraCut()
    lighting.reset()
    shade.reset()
    shadows.reset()
    chase.reset()
    metering.reset()
    water.reset()
    dew.reset()
    shower.reset()
    curtain.visible = false
    boat.reset()
    contacts.reset()
    senses.reset()
    grackle.reset()
    sanderlings.reset()
    ghostCrabs.reset()
    riverBirds.reset()
    canopyBirds.reset()
    todies.reset()
    seabirds.reset()
    grit.reset()
    marks.reset()
    brush.reset()
    swash.reset()
  }
  return {
    motion, resetHistory, cameraCut, setSurfaceTracking, setSharpness: metering.setSharpness,
    get reconstruction() { return reconstruction },
    get temporal() { return metering.temporal },
    get spatialUpscale() { return metering.spatial },
    seaProfile: activeSeaProfile,
    clusterLod,
    get plantDetail() { return plants?.stats() },
    get terrainBlocks() { return terrainBlocks && effects !== effectScales.full },
    get gpuFoliage() { return !!renderer.instanceBatches?.gpuFoliage },
    get gpuFoliageDraws() { return renderer.info.render.gpuFoliageDraws ?? 0 },
    get spatialActive() { return metering.spatialActive },
    get phoneEffects() { return projection.phoneEffects.value },
    get mirrorCasterPolicy() { return adaptive && projection.phoneEffects.value ? 'shadow-swept-v1' : 'distance' },
    get samples() { return base.samples },
    get effects() {
      const dimensions = (target) => target.width + ' × ' + target.height
      return {
        mirror: dimensions(reflection),
        lighting: dimensions(lighting.target),
        caustics: dimensions(caustics.target),
      }
    },
    lighting,
    indirect,
    caustics,
    dew,
    memory: marks.memory,
    swash,
    brush,
    garden,
    moss,
    springClusters: base.springClusters,
    avatar,
    updateAtmosphere,
    senses,
    grackle,
    sanderlings,
    ghostCrabs,
    riverBirds,
    canopyBirds,
    todies,
    seabirds,
    shadows,
    colliders,
    water,
    resize,
    render,
    dispose,
    camera,
    zoom: chase.zoom,
    setAdaptiveReflections(enabled) {
      resetHistory()
      adaptive = enabled
      oldReflection = -10
      receivers.reset()
      plane.reset()
      caustics.invalidate()
    },
    prepare(hour, progress) {
      clock(hour)
      projection.size.value.set(4, 4)
      return prepareCove(
        renderer,
        {
          world,
          sea: water.waterScene,
          imprints: marks.scene,
          shadows,
          visibility,
          samples: base.samples,
          reconstruct: initialSampling === 'reconstruct' || initialSampling === 'aa',
          reflected: u.reflected,
        },
        progress,
      )
    },
    reset,
  }
}

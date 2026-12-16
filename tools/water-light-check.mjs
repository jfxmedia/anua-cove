// Offline image and workload comparisons. No network, no client-facing flags.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'
const root = resolve(process.env.ARCHIVE || 'dist'),
  out = process.argv[2] || 'captures/water-light'
const W = +(process.env.W || 640),
  H = +(process.env.H || 600),
  repeats = +(process.env.RUNS || 1)
const poses = {
  knees: [-2.4, -5.9, 0, 0.096, 4.7, 9.7, true, Math.PI, -2],
  rocks: [-4.85, -5.4, 2.55, -0.48, 10.91, 9.7],
  brim: [6.48, 14.16, 0.47, -0.56, 7.2, 9.72, true, -1.84, -3.35],
  wade: [7.79, 14.75, -2.09, -0.69, 4.82, 9.72, true, 0.38, -3.35],
  shade: [6.24, 14.25, 1.32, -0.65, 5.26, 9.82, true, -2.66, -2.8],
  bank: [6.77, 14.51, -2.96, -0.14, 3.21, 10.25],
  frond: [-6.14, 9.12, -0.86, -0.97, 4.8, 8.1, false, 0, -4],
  glancing: [-0.82, -12.5, -2.97, -0.078, 2.57, 9.22],
  reef: [-5.15, -9.8, 3, -0.16, 5.7, 16.22],
  spring: [7.06, 14.48, 1.48, -0.66, 6, 9.25, true, 3.9],
  creek: [6.93, 14.37, -2.91, -0.58, 7.2, 9.72, true, -0.53],
  shallow: [-3.7, -3.8, -2.77, -0.59, 12.76, 9.7, true, -0.51],
  canopy: [-0.86, 13.52, 0.08, -0.98, 2.9, 9.7],
  shadow: [3.5, 12.6, 1.21, -0.84, 6.7, 11],
  palm: [-4.82, 11.3, -1.13, -0.62, 4.8, 8.1],
  water: [6.92, 11.1, 3.1, -0.225, 1.64, 9.62],
  mirror: [-1.71, -3.25, 2.53, -0.17, 5.8, 8.2],
  wet: [-1.78, -0.18, 1.26, -0.25, 5.6, 8.1],
  view: [-5.1, 1.51, 0.245, -0.43, 1.3, 9.7],
  edge: [-1.05, 1.64, 1.17, -0.75, 5.42, 9.7],
  dusk: [-1.71, -3.25, 2.5, -0.17, 5.81, 17.3],
  swimming: [-2.27, -15.65, 2.88, -0.15, 2.63, 9.7, true, 2.33],
  night: [6.93, 14.37, -2.91, -0.58, 7.2, 20.4, true, -0.53],
}
const browser = await launch()
try {
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    isMobile: !!process.env.TOUCH,
    hasTouch: !!process.env.TOUCH,
  })
  const report = { width: W, height: H, version: browser.version(), errors: [], results: [] }
  page.on('pageerror', (e) => {
    report.errors.push(e.message.slice(-800))
    console.log(report.errors.at(-1))
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|feedback loop/.test(m.text())) {
      report.errors.push(m.text().slice(-800))
      console.log(report.errors.at(-1))
    }
  })
  page.setDefaultTimeout(210000)
  await page.route('**/*', (r) => {
    const p = new URL(r.request().url()).pathname,
      f = resolve(root, '.' + (p === '/' ? '/index.html' : p))
    return f.startsWith(root + '/') ? r.fulfill({ path: f }) : r.abort()
  })
  await page.addInitScript(() => {
    Date.now = () => 1737000000000
  })
  await page.goto('http://127.0.0.1:3191/?verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready === 'true' ||
      document.getElementById('state')?.textContent.includes('Could not start')
    )
  })
  assert.deepEqual(report.errors, [])
  report.renderer = await page.evaluate(() => anua.driver)
  console.log(report.renderer)
  for (const key of (process.env.VIEWS || 'spring,creek,shallow,palm,water,mirror,edge').split(',')) {
    const [scene, mode = 'normal'] = key.split('-')
    assert(poses[scene], key)
    for (let i = 0; i < repeats; i++) {
      const { pixels, ...row } = await page.evaluate(
        ({ pose, key, mode, i }) => {
          const [x, z, yaw, pitch, t, h, third, heading, zoom] = pose
          const { view, player, renderer } = anua,
            g = renderer.getContext()
          const plane = view.water.waterScene.children.find((o) =>
            o.material.fragmentShader.includes('distanceWet'),
          ).material
          const saved = plane.fragmentShader
          if (mode === 'mask') {
            // Show the pixels which would snap back to the original UV.
            // The new path only needs a final guard for ambiguous, thin silhouettes.
            if (saved.includes('if(path<=.015){'))
              plane.fragmentShader = saved.replace(
                'if(path<=.015){',
                'if(path<=.015){gl_FragColor=vec4(.95,0.,.7,1.);return;',
              )
            else {
              const fallback = [
                'if(foreground(z,bend,down,drop,here))return thickness+here;',
                'if(z*(down.x+down.y*bend)<drop){behind=uv;return thickness+here;}',
                'behind=uv;z=thickness+here;',
              ].find((guard) => saved.includes(guard))
              if (!fallback) throw new Error('Missing refraction guard')
              plane.fragmentShader = saved
                .replace(fallback, fallback.replace('thickness+here', '-1.'))
                .replace(
                  'float path=max(.0,baseDepth-here);',
                  'if(baseDepth<0.){gl_FragColor=vec4(.95,0.,.7,1.);return;}float path=max(.0,baseDepth-here);',
                )
            }
          }
          if (mode === 'flat')
            plane.fragmentShader = saved.replace(
              'float baseDepth=refractionDepth(',
              'offset=vec2(0.);float baseDepth=refractionDepth(',
            )
          if (mode === 'nomirror') plane.fragmentShader = saved.replace(/water=mix\(water,refl,.*?;/, '')
          if (mode !== 'normal' && saved === plane.fragmentShader)
            throw new Error('Missing diagnostic ' + mode)
          if (saved !== plane.fragmentShader) plane.needsUpdate = true
          if (i === 0) {
            view.reset()
            player.reset()
            if (zoom) view.zoom(zoom, !!third)
          }
          Object.assign(player, {
            third: !!third,
            heading: heading ?? yaw,
          })
          // anua.frame places the eye at standing height, so let actual
          // flotation settle and drive the camera for a swim capture.
          const swim = key === 'swimming'
          if (swim && i === 0) {
            Object.assign(player, { x, z, y: 0.2, yaw, pitch })
            for (let k = 0; k < 90; k++) player.move({ forward: 0, side: 0 }, 1 / 60, t + (k - 90) / 60)
            if (!player.swimming) throw new Error('Swimmer did not float')
          }
          const before = performance.now()
          if (swim) {
            player.move({ forward: 0.5, side: 0 }, 1 / 60, t + i / 60)
            view.render(player, t + i / 60, h)
          } else anua.frame(x, z, yaw, pitch, t + i / 60, h)
          const js = performance.now() - before
          const pix = new Uint8Array(g.drawingBufferWidth * g.drawingBufferHeight * 4)
          g.readPixels(0, 0, g.drawingBufferWidth, g.drawingBufferHeight, g.RGBA, g.UNSIGNED_BYTE, pix)
          const total = performance.now() - before
          if (saved !== plane.fragmentShader) {
            plane.fragmentShader = saved
            plane.needsUpdate = true
          }
          let data = ''
          for (let i = 0; i < pix.length; i += 32768)
            data += String.fromCharCode(...pix.subarray(i, i + 32768))
          let snapPixels = 0
          if (mode === 'mask')
            for (let j = 0; j < pix.length; j += 4)
              if (pix[j] > 200 && pix[j + 1] < 145 && pix[j + 2] > 160) snapPixels++
          return {
            key,
            i,
            eye: view.camera.position.toArray(),
            js,
            total,
            draws: renderer.info.render.calls,
            tri: renderer.info.render.triangles,
            textures: renderer.info.memory.textures,
            programs: renderer.info.programs.length,
            pixels: btoa(data),
            w: g.drawingBufferWidth,
            h: g.drawingBufferHeight,
            error: g.getError(),
            snapPixels: mode === 'mask' ? snapPixels : undefined,
          }
        },
        { pose: poses[scene], key, mode, i },
      )
      report.results.push(row)
      console.log(key, i, Math.round(row.total), row.tri, row.draws, row.error)
      await sharp(Buffer.from(pixels, 'base64'), { raw: { width: row.w, height: row.h, channels: 4 } })
        .flip()
        .png()
        .toFile(out + '/' + key + (i || '') + '.png')
      await writeFile(out + '/results.json', JSON.stringify(report, null, 2))
      assert.deepEqual(report.errors, [])
      assert.equal(row.error, 0)
    }
  }
} finally {
  await browser.close()
}

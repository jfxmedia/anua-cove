import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'

const file = (name) => new URL('../public/assets/' + name, import.meta.url).pathname

test('both beach scans meet at the same warm white without losing grain or growing the download', async () => {
  let bytes = 0
  for (const name of ['sand', 'dune']) {
    const image = sharp(file(name + '.webp'))
    const { width, height, channels } = await image.metadata()
    assert.deepEqual([width, height, channels], [1024, 1024, 4])
    const { channels: [red, green, blue, roughness] } = await image.stats()
    for (const [channel, target] of [[red, 214], [green, 205], [blue, 190]]) {
      assert(Math.abs(channel.mean - target) < 4, name + ' palette')
      assert(channel.stdev > 5 && channel.stdev < 17, name + ' grain')
    }
    assert(roughness.mean > 210 && roughness.stdev > 4, name + ' dry surface')
    for (const suffix of ['.webp', '-n.webp']) bytes += statSync(file(name + suffix)).size
  }
  assert(bytes < 2854602, 'beach maps exceeded the previous transfer size')
})

test('the packed height gradients agree with the signed normal image on both axes', async () => {
  // GL +Y points to the preceding source row. An inverted green channel or
  // absent height would make this correlation drop or change sign.
  for (const name of [
    'sand',
    'dune',
    'earth',
    'strata',
    'bark',
    'tor',
    'shard',
    'granite',
    'roots',
    'pebble',
    'reef',
  ]) {
    const n = 512,
      row = 4 * n
    const { data, info } = await sharp(file(name + '-n.webp'))
      .resize(n)
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.equal(info.channels, 4, name)
    let total = 0,
      gradientX = 0,
      gradientY = 0,
      normX = 0,
      normY = 0,
      dx2 = 0,
      dy2 = 0,
      sum = 0,
      sumSq = 0
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const i = y * row + 4 * x
        const vx = data[i] - 127.5,
          vy = data[i + 1] - 127.5,
          height = data[i + 3]
        const dx = data[i - 4 + 3] - data[i + 4 + 3],
          dy = data[i + row + 3] - data[i - row + 3]
        gradientX += dx * vx
        gradientY += dy * vy
        normX += vx * vx
        normY += vy * vy
        dx2 += dx * dx
        dy2 += dy * dy
        sum += height
        sumSq += height * height
        total++
      }
    assert(
      Math.sqrt(sumSq / total - (sum / total) ** 2) > 12,
      name + ' has little to no height variation',
    )
    assert(gradientX / Math.sqrt(normX * dx2) > 0.3, name + ' X')
    assert(gradientY / Math.sqrt(normY * dy2) > 0.3, name + ' Y')
  }
})

test('the dry roughness channels and focused light survive the offline asset build', async () => {
  for (const name of ['sand', 'dune', 'earth', 'strata', 'bark']) {
    const image = sharp(file(name + '.webp'))
    const { channels } = await image.metadata()
    assert.equal(channels, 4, name)
    const { data } = await image.extractChannel(3).raw().toBuffer({ resolveWithObject: true })
    assert(data.some((p) => p < 254) && data.some((p) => p > 145), name)
  }
  // Preserve the independently authored focused-light image exactly;
  // no longer duplicate its pixels over the capillary optical slopes.
  const flux = await sharp(file('caustic.webp')).greyscale().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([flux.info.width, flux.info.height, flux.info.channels], [512, 512, 1])
  assert.equal(createHash('sha256').update(flux.data).digest('hex'),
    '16ce882665b17538f2248d1ead1f8e32c7e3b56fcc7d0cab64244628860cb752')
})

test('the capillary map preserves original flow RG and deterministic periodic optical BA', async () => {
  const { data, info } = await sharp(file('capillary.png')).raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [512, 512, 4])
  const rg = Buffer.alloc(512 * 512 * 2), ba = Buffer.alloc(rg.length)
  for (let i = 0; i < 512 * 512; i++) {
    rg[i * 2] = data[i * 4]
    rg[i * 2 + 1] = data[i * 4 + 1]
    ba[i * 2] = data[i * 4 + 2]
    ba[i * 2 + 1] = data[i * 4 + 3]
  }
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
  // Check decoded pixels, not compression metadata or encoder version.
  assert.equal(hash(rg), '2929054c2852d461fbd449ae8dde28cb7609acebbdf6f6efc043c3dc1ed30aa4')
  assert.equal(hash(ba), '38d20569e238a98cba4fe59baf77dadd6eb080842c3530643704de12403f2631')
})

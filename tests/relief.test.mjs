import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const file = (name) => new URL('../public/assets/' + name, import.meta.url).pathname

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
  const flux = await sharp(file('caustic.webp')).greyscale().raw().toBuffer()
  const blue = await sharp(file('capillary.png')).extractChannel(2).raw().toBuffer()
  assert.equal(blue.length, flux.length)
  assert(blue.equals(flux))
})

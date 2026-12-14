// Render the existing vector mark with room for desktop and adaptive icon masks.
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

const mark = (await readFile('public/mark.svg', 'utf8')).replace('<svg ', '<svg width="40" height="40" ')
for (const [file, size, mask] of [
  ['app-192', 192, false],
  ['app-512', 512, false],
  ['app-maskable', 512, true],
]) {
  const inset = mask ? 46 : 24
  const edge = 512 - 2 * inset
  const art = `<svg width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="sea" x1="0" y1="0" x2=".32" y2="1">
        <stop stop-color="#1c5751"/><stop offset=".62" stop-color="#0c3536"/><stop offset="1" stop-color="#082022"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" fill="url(#sea)" rx="${mask ? 0 : 106}"/>
    <g transform="translate(${inset},${inset}) scale(${edge / 40})">${mark}</g>
  </svg>`
  await sharp(Buffer.from(art))
    .png()
    .toFile('public/' + file + '.png')
}

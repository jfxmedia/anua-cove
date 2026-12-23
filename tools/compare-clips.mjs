// Use the lossless PNGs. Never scale, pad or resample a mismatched pair.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

async function shot(path) {
  assert(path.endsWith('.json'), 'Expected the shot JSON next to its frame directory')
  const dir = path.slice(0, -5)
  const data = JSON.parse(await readFile(path, 'utf8'))
  delete data.settings.version
  assert.equal(data.settings.layers?.waterMesh, false, 'Record both clips without the debug mesh')
  const count = data.fps * data.duration
  const files = (await readdir(dir)).filter((file) => file.endsWith('.png')).sort()
  assert(files.length > 0 && files.length === count, 'Incomplete clip')
  files.forEach((file, i) => assert.equal(file, String(i).padStart(4, '0') + '.png'))
  return { data, frames: join(dir, '%04d.png') }
}

export async function compareClips(before, after, output) {
  const left = await shot(before)
  const right = await shot(after)
  assert.deepEqual(right.data, left.data, 'Camera, timing, renderer and settings must match')
  const fps = String(left.data.fps)
  execFileSync('ffmpeg', [
    '-v', 'error', '-n', '-framerate', fps, '-i', left.frames, '-framerate', fps, '-i', right.frames,
    '-filter_complex', 'hstack,scale=out_color_matrix=bt709', '-an', '-c:v', 'libx264', '-crf', '14',
    '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', output,
  ])
}

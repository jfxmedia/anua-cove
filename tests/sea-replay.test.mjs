import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seaPair } from '../tools/sea-replay.mjs'

test('frozen sea comparisons require a distinct fragment in the active layout and identical draw inputs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'anua-sea-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const textures = ['currentMap', 'rockFlow', 'mirror'].map(name => ({ name }))
  const ocean = { vertex: 0, fragment: 1, slots: 80, textures }
  const programs = {
    array: ocean,
    separate: { ...ocean, fragment: 2, separateSea: true },
    ground: { ...ocean, textures: [{ name: 'mirror' }] },
  }
  const make = async (name, modules, entries = programs) => {
    const root = join(dir, name)
    await mkdir(join(root, 'gpu'), { recursive: true })
    await writeFile(join(root, 'gpu/island-abcd.json'), JSON.stringify({ programs: entries, modules }))
    return root
  }
  const first = await make('first', ['vertex', 'old', 'expanded'])
  const second = await make('second', ['vertex', 'new', 'expanded'])
  const pair = await seaPair(first, second, false)
  const withDaylight = await make('day', ['vertex', 'bright'], { array: { ...ocean, daylightVariant: true } })
  assert.equal((await seaPair(first, withDaylight, false)).referenceDaylight, false)
  assert.equal((await seaPair(withDaylight, second, false)).referenceDaylight, true)
  assert.equal(pair.id, 'array')
  assert.equal(pair.reference, 'old')
  assert.notEqual(...pair.shaders)
  await assert.rejects(seaPair(first, second, true), /Identical ocean fragment/)
  const changed = await make('changed', ['other vertex', 'new', 'new expanded'])
  await assert.rejects(seaPair(first, changed, true), /Different ocean vertex/)
  const moved = await make('moved', ['vertex', 'new'], { array: { ...ocean, slots: 81 } })
  await assert.rejects(seaPair(first, moved, false), /Different ocean bindings/)
  await assert.rejects(seaPair(first, moved, true), /Expected one ocean program/)
})

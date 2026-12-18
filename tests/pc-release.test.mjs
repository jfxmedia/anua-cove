import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { windowsLaunch } from '../src/desktop-install.js'
import { walkSummary } from '../src/telemetry.js'
import {
  buildVersion,
  nextVersion,
  publishedCount,
  stampVersion,
  versionFor,
} from '../tools/versions.mjs'

test('a roller experiment labels both launch screens without reserving a release', () => {
  const branch = 'water/roller-097-01'
  assert.equal(versionFor(branch), 'v0.097.01')
  assert.equal(versionFor('water/roller-097-02'), 'v0.097.02')
  assert.equal(versionFor(branch, 97), 'v0.098')
  for (const other of ['main', '', undefined, branch + 'x']) assert.equal(versionFor(other), 'dev')
  assert.throws(() => publishedCount(`<small id="version">${versionFor(branch)}</small>`))
})

test('only the plain Windows app window at the root follows the PC release', () => {
  const host = {
    location: { pathname: '/', search: '', hash: '' },
    navigator: { platform: 'Win32' },
    matchMedia: (query) => ({ matches: query === '(display-mode: standalone)' }),
  }
  assert(windowsLaunch(host))
  assert(windowsLaunch({ ...host, navigator: { userAgentData: { platform: 'Windows' } } }))
  assert(!windowsLaunch({ ...host, matchMedia: () => ({ matches: false }) }))
  for (const platform of ['MacIntel', 'Linux armv8l', 'iPhone', 'Linux x86_64']) {
    assert(!windowsLaunch({ ...host, navigator: { platform } }))
  }
  for (const override of [
    { pathname: '/pc/' },
    { pathname: '/gpu/' },
    { pathname: '/water/' },
    { pathname: '/inlet/' },
    { pathname: '/offline.html' },
    { search: '?hour=12' },
    { hash: '#walk=anything' },
  ]) {
    assert(!windowsLaunch({ ...host, location: { ...host.location, ...override } }))
  }
})

test('the Windows launch file and manual shortcut share the PC address, profile and GPU preference', async () => {
  const cmd = await readFile('tools/windows/Anua Cove.cmd', 'utf8')
  const args = cmd.match(/^start .*? (--user-data-dir=.+)$/m)[1]
  assert.match(args, /--app="https:\/\/anua-cove\.jesf777\.workers\.dev\/pc\/"$/)
  assert(args.includes('--force-high-performance-gpu'))
  assert(args.includes('--user-data-dir="%LOCALAPPDATA%\\AnuaCove\\Chrome"'))
  assert((await readFile('tools/windows/Readme.txt', 'utf8')).includes(args))
})

test('one increment per live publish including leading zeroes and rollover', () => {
  for (const [n, label] of [
    [0, 'v0.001'],
    [49, 'v0.050'],
    [50, 'v0.051'],
    [99, 'v0.100'],
    [999, 'v1.000'],
    [12345, 'v12.346'],
  ]) {
    assert.equal(nextVersion(n), label)
    assert.equal(publishedCount('<small id="version">' + label + '</small>'), n + 1)
  }
  for (const n of ['', 'NaN', '0.1', -1, Number.MAX_SAFE_INTEGER]) assert.throws(() => nextVersion(n))
  for (const label of ['', 'dev', 'v1.1', 'v1.0009'])
    assert.throws(() => publishedCount('<span id="version">' + label + '</span>'))
  const marker = '<small id="version">dev</small>'
  const loading = '<span id="loading-version">dev</span>'
  const page = marker + loading
  assert.equal(stampVersion(page), page.replaceAll('dev', buildVersion))
  assert.throws(() => stampVersion(marker))
  assert.throws(() => stampVersion(page + marker))
  assert.throws(() => stampVersion(page + loading))
  assert.throws(() => stampVersion(''))
})

test('the local walk summary identifies the version that actually ran', () => {
  const summary = walkSummary({
    version: 'v0.050',
    renderer: 'WebGPU',
    fps: 42,
    mean: 24,
    p95: 26,
    frames: 123,
    sections: {},
  })
  assert.match(summary, /^Anua Cove v0\.050 · WebGPU/)
})

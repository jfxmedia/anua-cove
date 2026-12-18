import { spawnSync } from 'node:child_process'

// One publish is one thousandth. Integer arithmetic preserves trailing zeroes.
export function nextVersion(previous) {
  const count = Number(previous)
  if (!/^(0|[1-9]\d*)$/.test(String(previous)) || !Number.isSafeInteger(count + 1))
    throw Error('Expected the number of completed Anua deployments')
  return 'v' + Math.floor((count + 1) / 1000) + '.' + String((count + 1) % 1000).padStart(3, '0')
}

export function publishedCount(page) {
  const match = page.match(/id="version">v(0|[1-9]\d*)\.(\d{3})</)
  if (!match) throw Error('Missing live version. Supply the verified Cloudflare deployment count.')
  return Number(match[1] + match[2])
}

// A water experiment identifies its live base and its own two-digit revision.
// Keep release numbering independent of the checkout, including in CI.
export function versionFor(branch, count) {
  if (count !== undefined) return nextVersion(count)
  const trial = /^water\/roller-(\d{3})-(\d{2})$/.exec(branch)
  return trial ? `v0.${trial[1]}.${trial[2]}` : 'dev'
}

const branch =
  process.env.GITHUB_HEAD_REF ||
  spawnSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).stdout?.trim()
export const buildVersion = versionFor(branch, process.env.ANUA_DEPLOYMENT_COUNT)

export function stampVersion(html) {
  for (const id of ['version', 'loading-version']) {
    const marker = `id="${id}">dev<`
    if (html.split(marker).length !== 2) throw Error(`Expected one ${id} label`)
    html = html.replace(marker, `id="${id}">${buildVersion}<`)
  }
  return html
}

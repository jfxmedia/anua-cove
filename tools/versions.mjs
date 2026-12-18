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

// Local builds and PR checks never reserve a public number.
export const buildVersion =
  process.env.ANUA_DEPLOYMENT_COUNT === undefined
    ? 'dev'
    : nextVersion(process.env.ANUA_DEPLOYMENT_COUNT)

export function stampVersion(html) {
  for (const id of ['version', 'loading-version']) {
    const marker = `id="${id}">dev<`
    if (html.split(marker).length !== 2) throw Error(`Expected one ${id} label`)
    html = html.replace(marker, `id="${id}">${buildVersion}<`)
  }
  return html
}

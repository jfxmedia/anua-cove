import { privateReport, reportPath, siteOrigin } from '../src/walk-report.js'

const response = (status) =>
  new Response(null, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })

async function readReport(body) {
  // Also cap the decoded stream for requests that omit Content-Length.
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let n = 0,
    json = ''
  for await (const piece of body) {
    n += piece.byteLength
    if (n > 12288) throw Error('Large report')
    json += decoder.decode(piece, { stream: true })
  }
  return privateReport(JSON.parse(json + decoder.decode()))
}

// Public game assets are served first. The only dynamic route accepts a
// ticketed write. Reading requires the account owner's Cloudflare access.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    // A same-origin POST with no-referrer can carry a literal null Origin.
    // Require browser-provided same-origin Fetch Metadata in that case.
    const origin = request.headers.get('Origin')
    const privatePost =
      origin === 'null' &&
      request.headers.get('Sec-Fetch-Site') === 'same-origin' &&
      request.headers.get('Sec-Fetch-Mode') === 'same-origin'
    if (
      request.method !== 'POST' ||
      url.origin !== siteOrigin ||
      url.pathname !== reportPath ||
      url.search ||
      (origin !== siteOrigin && !privatePost)
    )
      return response(404)
    if (
      request.headers.get('content-type') !== 'application/json' ||
      Number(request.headers.get('content-length')) > 12288
    )
      return response(400)
    const token = request.headers.get('X-Cove-Walk')
    if (!token || !/^[a-f0-9]{32}$/.test(token)) return response(403)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const id = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
    let report
    try {
      report = await readReport(request.body)
    } catch {
      return response(400)
    }
    try {
      if ((await env.WALKS.get('invite-' + id)) !== 'walk') return response(403)
      await env.WALKS.put('walk-' + id, JSON.stringify(report), { expirationTtl: 3600 })
      await env.WALKS.delete('invite-' + id)
      return response(204)
    } catch {
      return response(503)
    }
  },
}

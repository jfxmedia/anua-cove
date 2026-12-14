import { privateReport, reportPath, siteOrigin } from './walk-report.js'

// A fragment is local to the page. Remove it immediately so sharing the
// address of a running game never includes the invitation.
export function takeInvitation(location, history) {
  if (location.origin !== siteOrigin || location.search) return null
  const match = /^#walk=([a-f0-9]{32})$/.exec(location.hash)
  if (!match) return null
  history.replaceState(null, '', location.pathname)
  return match[1]
}

export async function submitWalk(ticket, run, send = fetch) {
  const result = await send(reportPath, {
    method: 'POST',
    mode: 'same-origin',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', 'X-Cove-Walk': ticket },
    body: JSON.stringify(privateReport(run)),
  })
  return result.status === 204
}

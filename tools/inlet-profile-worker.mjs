// The same offline-capable worker as the browser, with real buffer transfers.
import { parentPort } from 'node:worker_threads'
import { inletThread } from '../src/inlet-forecast.js'
globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) }
inletThread()
parentPort.on('message', data => self.onmessage({ data }))

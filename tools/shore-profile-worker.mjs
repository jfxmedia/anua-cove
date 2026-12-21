// Run the browser solver unchanged with actual transferable buffers.
import { parentPort } from 'node:worker_threads'
import { shoreThread } from '../src/shore-worker.js'

globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) }
shoreThread()
parentPort.on('message', (data) => self.onmessage({ data }))

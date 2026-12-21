// Run the browser solver unchanged with actual transferable buffers.
import { parentPort } from 'node:worker_threads'
import { surveyThread } from '../src/survey-worker.js'
import { shoreThread } from '../src/shore-worker.js'

globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) }
if (process.env.SHORE_WORKER === '3') surveyThread()
else shoreThread()
parentPort.on('message', (data) => self.onmessage({ data }))

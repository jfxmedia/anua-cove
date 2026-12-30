import test from 'node:test'
import assert from 'node:assert/strict'
import { autoTrace } from '../src/auto-trace.js'

test('Auto diagnostics include transition frames and asynchronous GPU timing without double counting', () => {
  const trace = autoTrace()
  trace.frame(9000)
  const pending = {}
  trace.gpu(pending)
  trace.gpu({ totalMs: NaN })
  trace.gpu({ totalMs: 12, values: { reconstruction: 1 } })
  for (let i = 0; i < 100; i++) trace.frame(20)
  trace.change(75, 75, 'balanced', 'economy')
  pending.totalMs = 18
  pending.values = { reconstruction: 3 }
  trace.change(75, 67, 'economy', 'economy')
  for (let i = 0; i < 50; i++) trace.frame(40)
  assert.match(trace.label, /4.0 s · 26.7 ms mean · 40.0 ms P95 · 2 changes \(last 75% → 67%\)/)
  assert.match(trace.label, /GPU mean 15.0 ms \(2 samples\) · Reconstruction mean 2.00 ms/)
  for (let i = 0; i < 200; i++) trace.frame(20)
  assert.match(trace.label, /0 changes$/)
  assert.doesNotMatch(trace.label, /GPU/)
})

test('Pauses discard partial Auto samples and never carry a stall or previous GPU values into a new run', () => {
  const trace = autoTrace()
  trace.frame(10)
  trace.frame(3000)
  trace.gpu({ totalMs: 29 })
  trace.reset()
  trace.frame(10000)
  trace.change(85, 85, 'full', 'balanced')
  for (let i = 0; i < 100; i++) trace.frame(20)
  assert.match(trace.label, /Measuring/)
  for (let i = 0; i < 100; i++) trace.frame(20)
  assert.match(trace.label, /20.0 ms mean · 20.0 ms P95 · 1 change \(last full → balanced\)$/)
  trace.reset()
  assert.match(trace.label, /Measuring/)
})

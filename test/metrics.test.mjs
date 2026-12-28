import test from 'node:test'
import assert from 'node:assert/strict'

import {
  deepSeekMetricsProjection,
  deepSeekPriceFamily,
  holidayCalendarCovers,
  isDeepSeekPeak,
  priceDeepSeekUsage,
} from '../metrics.js'

const PEAK_TIME = Date.parse('2026-12-22T01:00:00Z') // Tuesday 09:00 Beijing
const OFF_PEAK_TIME = Date.parse('2026-12-22T11:00:00Z') // Tuesday 19:00 Beijing

const close = (actual, expected, epsilon = 1e-12) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not within ${epsilon} of ${expected}`)
}

const usage = (overrides = {}) => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...overrides,
})

const streamWithUsage = (sample) => [
  { type: 'text-chunks', time0: 0, index: 0, dt: [0], texts: ['hi'] },
  { type: 'chunk', time: 1, chunk: { type: 'usage', usage: sample } },
]

const message = (turn, step, time, sample, provider = 'deepseek-official', model = 'deepseek-flash') => ({
  type: 'assistant/message',
  time,
  data: {
    turn,
    step,
    message: { role: 'assistant', source: { kind: 'model', provider, model }, content: [] },
    usage: sample,
    stream: [],
  },
})

const apply = (state, event) => {
  const next = deepSeekMetricsProjection.apply(state, event)
  deepSeekMetricsProjection.stateSchema.parse(next)
  deepSeekMetricsProjection.wire.viewSchema.parse(next.view)
  return next
}

test('peak pricing follows the Beijing-time weekday windows', () => {
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-22T00:59:59Z')), false)
  assert.equal(isDeepSeekPeak(PEAK_TIME), true)
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-22T03:59:59Z')), true)
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-22T04:00:00Z')), false)
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-22T06:00:00Z')), true)
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-22T10:00:00Z')), false)
  assert.equal(isDeepSeekPeak(OFF_PEAK_TIME), false)
  assert.equal(isDeepSeekPeak(Date.parse('2026-12-26T02:00:00Z')), false) // Saturday
})

test('Chinese public holidays are off-peak and the calendar advertises its range', () => {
  assert.equal(isDeepSeekPeak(Date.parse('2026-10-01T02:00:00Z')), false) // National Day
  assert.equal(isDeepSeekPeak(Date.parse('2027-02-08T02:00:00Z')), false) // Spring Festival
  assert.equal(isDeepSeekPeak(Date.parse('2027-02-15T02:00:00Z')), true)
  assert.equal(holidayCalendarCovers(Date.parse('2027-10-01T02:00:00Z')), true)
  assert.equal(holidayCalendarCovers(Date.parse('2028-01-03T02:00:00Z')), false)
})

test('published list prices produce peak and off-peak estimates', () => {
  const inputOnly = { uncachedInputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
  close(priceDeepSeekUsage(inputOnly, 'deepseek-flash', PEAK_TIME), 0.3)
  close(priceDeepSeekUsage(inputOnly, 'deepseek-flash', OFF_PEAK_TIME), 0.15)
  close(priceDeepSeekUsage(inputOnly, 'deepseek-v4-pro', PEAK_TIME), 1.32)
  close(priceDeepSeekUsage(inputOnly, 'deepseek-v4-pro', OFF_PEAK_TIME), 0.66)

  const cacheReadOnly = { uncachedInputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 0, outputTokens: 0 }
  close(priceDeepSeekUsage(cacheReadOnly, 'deepseek-flash', PEAK_TIME), 0.006)
  close(priceDeepSeekUsage(cacheReadOnly, 'deepseek-v4-pro', OFF_PEAK_TIME), 0.022)

  const cacheWriteAndOutput = {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 1_000_000,
    outputTokens: 1_000_000,
  }
  close(priceDeepSeekUsage(cacheWriteAndOutput, 'deepseek-flash', PEAK_TIME), 1.5)
  assert.equal(priceDeepSeekUsage(inputOnly, 'deepseek-unknown', PEAK_TIME), null)
  assert.equal(deepSeekPriceFamily('deepseek-flash'), 'flash')
  assert.equal(deepSeekPriceFamily('deepseek-v4-flash-vision-exp'), 'flash')
  assert.equal(deepSeekPriceFamily('deepseek-v4-pro-0813'), 'pro')
})

test('a retried attempt counts once while its billed predecessor remains counted', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  assert.equal(state.view.active, true)
  assert.equal(state.view.taskStartTime, PEAK_TIME)
  assert.equal(state.view.taskEndTime, null)

  state = apply(state, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
  })
  state = apply(state, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  state = apply(state, {
    type: 'assistant/attempt',
    time: PEAK_TIME + 20_000,
    data: { turn: 1, step: 0, stream: streamWithUsage(usage({ inputTokens: 1_000_000 })) },
  })
  close(state.view.taskCostUsd, 0.3)
  assert.equal(state.view.taskTokens.uncachedInputTokens, 1_000_000)

  state = apply(state, {
    type: 'llm/retry-started',
    time: PEAK_TIME + 30_000,
    data: { turn: 1, step: 0, retryId: 'retry-1' },
  })
  state = apply(state, message(1, 0, PEAK_TIME + 40_000, usage({
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    cacheReadTokens: 500_000,
  })))

  close(state.view.taskCostUsd, 1.803)
  close(state.view.sessionCostUsd, 1.803)
  assert.deepEqual(state.view.taskTokens, {
    uncachedInputTokens: 2_000_000,
    cacheReadTokens: 500_000,
    cacheWriteTokens: 0,
    outputTokens: 1_000_000,
    unpricedTokens: 0,
  })

  state = apply(state, { type: 'turn/end', time: PEAK_TIME + 60_000, data: { turn: 1, reason: { kind: 'completed' } } })
  assert.equal(state.view.active, false)
  assert.equal(state.view.taskEndTime, PEAK_TIME + 60_000)
  close(state.view.taskCostUsd, 1.803)

  const untouched = apply(state, { type: 'session/title', time: PEAK_TIME + 70_000, data: {} })
  assert.equal(untouched, state)
})

test('a later turn prices at its own period while session cost accumulates', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  state = apply(state, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
  })
  state = apply(state, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  state = apply(state, message(1, 0, PEAK_TIME + 1000, usage({ inputTokens: 1_000_000 })))
  state = apply(state, { type: 'turn/end', time: PEAK_TIME + 2000, data: { turn: 1, reason: { kind: 'completed' } } })

  state = apply(state, { type: 'turn/start', time: OFF_PEAK_TIME, data: { turn: 2 } })
  assert.equal(state.view.active, true)
  assert.equal(state.view.taskCostUsd, 0)
  assert.deepEqual(state.view.taskTokens, {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    unpricedTokens: 0,
  })
  close(state.view.sessionCostUsd, 0.3)

  state = apply(state, { type: 'step/start', time: OFF_PEAK_TIME, data: { turn: 2, step: 0 } })
  state = apply(state, message(2, 0, OFF_PEAK_TIME + 1000, usage({ inputTokens: 1_000_000 })))
  close(state.view.taskCostUsd, 0.15)
  close(state.view.sessionCostUsd, 0.45)
})

test('non-DeepSeek routes are ignored and unknown DeepSeek models are counted but unpriced', () => {
  let other = deepSeekMetricsProjection.init()
  other = apply(other, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  other = apply(other, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'some-other-provider', model: 'some-model' } } },
  })
  other = apply(other, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  other = apply(other, message(1, 0, PEAK_TIME + 1000, usage({ inputTokens: 50, outputTokens: 10 }), 'some-other-provider', 'some-model'))
  assert.equal(other.view.taskCostUsd, 0)
  assert.equal(other.view.sessionCostUsd, 0)
  assert.equal(other.view.taskTokens.uncachedInputTokens, 0)

  let unknown = deepSeekMetricsProjection.init()
  unknown = apply(unknown, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  unknown = apply(unknown, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-account', model: 'deepseek-future' } } },
  })
  unknown = apply(unknown, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  unknown = apply(unknown, message(1, 0, PEAK_TIME + 1000, usage({ inputTokens: 1000, outputTokens: 500 }), 'deepseek-account', 'deepseek-future'))
  assert.equal(unknown.view.taskCostUsd, 0)
  assert.equal(unknown.view.sessionCostUsd, 0)
  assert.equal(unknown.view.taskTokens.unpricedTokens, 1500)
  assert.equal(unknown.view.taskTokens.uncachedInputTokens, 1000)
  assert.equal(unknown.view.taskTokens.outputTokens, 500)
})

test('an in-step replacement replaces the earlier usage sample instead of adding it', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  state = apply(state, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
  })
  state = apply(state, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  state = apply(state, {
    type: 'assistant/attempt',
    time: PEAK_TIME + 1000,
    data: { turn: 1, step: 0, stream: streamWithUsage(usage({ inputTokens: 1_000_000 })) },
  })
  state = apply(state, message(1, 0, PEAK_TIME + 2000, usage({ inputTokens: 2_000_000 })))
  close(state.view.taskCostUsd, 0.6)
  assert.equal(state.view.taskTokens.uncachedInputTokens, 2_000_000)
})

test('the task ledger keeps the first human prompt and the turn boundaries', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  state = apply(state, {
    type: 'user/message',
    time: PEAK_TIME + 1,
    data: {
      source: { kind: 'runtime-context' },
      content: [{ type: 'text', text: 'Runtime context' }],
    },
  })
  state = apply(state, {
    type: 'user/message',
    time: PEAK_TIME + 2,
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: '  Fix the\n  tests  ' }],
    },
  })
  state = apply(state, {
    type: 'user/message',
    time: PEAK_TIME + 3,
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'A later steering message' }],
    },
  })
  state = apply(state, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
  })
  state = apply(state, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  state = apply(state, message(1, 0, PEAK_TIME + 1000, usage({ inputTokens: 1_000_000, outputTokens: 100 })))
  state = apply(state, {
    type: 'turn/end',
    time: PEAK_TIME + 5000,
    data: { turn: 1, reason: { kind: 'completed' } },
  })

  assert.equal(state.view.tasks.length, 1)
  assert.equal(state.view.tasks[0].turn, 1)
  assert.equal(state.view.tasks[0].startTime, PEAK_TIME)
  assert.equal(state.view.tasks[0].endTime, PEAK_TIME + 5000)
  assert.equal(state.view.tasks[0].prompt, 'Fix the tests')
  close(state.view.tasks[0].costUsd, 0.30012)
  assert.equal(state.view.tasks[0].tokens.uncachedInputTokens, 1_000_000)
  assert.equal(state.view.tasks[0].tokens.outputTokens, 100)
})

test('a retried task keeps its billed predecessors and its history across turns', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  state = apply(state, {
    type: 'request/header',
    time: PEAK_TIME,
    data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
  })
  state = apply(state, { type: 'step/start', time: PEAK_TIME, data: { turn: 1, step: 0 } })
  state = apply(state, {
    type: 'assistant/attempt',
    time: PEAK_TIME + 1000,
    data: { turn: 1, step: 0, stream: streamWithUsage(usage({ inputTokens: 1_000_000 })) },
  })
  state = apply(state, {
    type: 'llm/retry-started',
    time: PEAK_TIME + 2000,
    data: { turn: 1, step: 0, retryId: 'retry-1' },
  })
  state = apply(state, message(1, 0, PEAK_TIME + 3000, usage({ inputTokens: 2_000_000, outputTokens: 100 })))
  state = apply(state, { type: 'turn/end', time: PEAK_TIME + 4000, data: { turn: 1, reason: { kind: 'completed' } } })
  state = apply(state, { type: 'turn/start', time: OFF_PEAK_TIME, data: { turn: 2 } })
  state = apply(state, { type: 'step/start', time: OFF_PEAK_TIME, data: { turn: 2, step: 0 } })
  state = apply(state, message(2, 0, OFF_PEAK_TIME + 1000, usage({ inputTokens: 1_000_000 })))

  assert.equal(state.view.tasks.length, 2)
  close(state.view.tasks[0].costUsd, 0.90012)
  assert.equal(state.view.tasks[0].tokens.uncachedInputTokens, 3_000_000)
  assert.equal(state.view.tasks[0].tokens.outputTokens, 100)
  close(state.view.tasks[1].costUsd, 0.15)
  assert.equal(state.view.tasks[1].startTime, OFF_PEAK_TIME)
  assert.equal(state.view.tasks[1].endTime, null)
  close(state.view.sessionCostUsd, 1.05012)
})

test('the detailed ledger stays out of automatic session-list summaries', () => {
  assert.equal(deepSeekMetricsProjection.wire.summary, false)
  assert.equal(deepSeekMetricsProjection.init().view.version, 3)
  assert.equal(deepSeekMetricsProjection.stateVersion, 3)
})

test('an agent message prompt labels a subagent task without its routing prefix', () => {
  let state = deepSeekMetricsProjection.init()
  state = apply(state, { type: 'turn/start', time: PEAK_TIME, data: { turn: 1 } })
  state = apply(state, {
    type: 'user/message',
    time: PEAK_TIME + 1,
    data: {
      source: { kind: 'agent-message' },
      content: [
        { type: 'text', text: 'Agent lead sent a message: ' },
        { type: 'text', text: 'Review the metrics view\n\nDo not edit files.' },
      ],
    },
  })
  assert.equal(state.view.tasks[0].prompt, 'Review the metrics view Do not edit files.')
})

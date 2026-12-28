import test from 'node:test'
import assert from 'node:assert/strict'

let loaded
globalThis.window = {
  __ModuleLoader__: {
    load(module) { loaded = module },
  },
}
await import(new URL('../client.js', import.meta.url).href)
const plugin = loaded.factory((name) => name === 'react' ? {} : {})
test('client dependencies use the current associated-service key syntax', () => {
  assert.ok(plugin.inject.includes('remote:session'))
  assert.equal(plugin.inject.includes('remote.session'), false)
})

const {
  localPeakSchedules,
  formatLocalPeakSchedules,
  localPeriodWindow,
  buildUsageModel,
  sortRankedTasks,
  defaultMetricSession,
  collectSessionTasks,
  cacheHitRate,
  formatPercent,
  locales,
} = plugin.__test

const translate = (locale) => (key, parameters = {}) => {
  const template = locale[key]
  assert.ok(template, `missing locale key ${key}`)
  return template.replace(/\{(\w+)\}/g, (_, name) => parameters[name])
}

test('Europe/Paris peak hours include the standard-time and summer-time windows', () => {
  const schedules = localPeakSchedules(2026, 'Europe/Paris')
  assert.deepEqual(schedules, [
    {
      offset: 'UTC+1',
      groups: [{
        days: [1, 2, 3, 4, 5],
        ranges: [
          { start: '02:00', end: '05:00', nextDay: false },
          { start: '07:00', end: '11:00', nextDay: false },
        ],
      }],
    },
    {
      offset: 'UTC+2',
      groups: [{
        days: [1, 2, 3, 4, 5],
        ranges: [
          { start: '03:00', end: '06:00', nextDay: false },
          { start: '08:00', end: '12:00', nextDay: false },
        ],
      }],
    },
  ])

  assert.deepEqual(formatLocalPeakSchedules(schedules, translate(locales.en), 'UTC+1'), [
    'Mon–Fri 02:00–05:00, 07:00–11:00 (UTC+1 · now)',
    'Mon–Fri 03:00–06:00, 08:00–12:00 (UTC+2)',
  ])
  assert.deepEqual(formatLocalPeakSchedules(schedules, translate(locales.zh), 'UTC+2'), [
    '周一至周五 02:00–05:00、07:00–11:00（UTC+1）',
    '周一至周五 03:00–06:00、08:00–12:00（UTC+2 · 当前）',
  ])
})

test('a timezone west of Beijing reports the local weekday and midnight rollover', () => {
  const schedules = localPeakSchedules(2026, 'America/New_York')
  assert.deepEqual(formatLocalPeakSchedules(schedules, translate(locales.en), 'UTC-5'), [
    'Sun–Thu 20:00–23:00; Mon–Fri 01:00–05:00 (UTC-5 · now)',
    'Sun–Thu 21:00–00:00 (+1 day); Mon–Fri 02:00–06:00 (UTC-4)',
  ])
})

test('fixed-offset zones show one deduplicated local schedule', () => {
  const schedules = localPeakSchedules(2026, 'Asia/Kolkata')
  assert.equal(schedules.length, 1)
  assert.deepEqual(formatLocalPeakSchedules(schedules, translate(locales.en), 'UTC+5:30'), [
    'Mon–Fri 06:30–09:30, 11:30–15:30 (UTC+5:30 · now)',
  ])
})

const tokens = (overrides = {}) => ({
  uncachedInputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  unpricedTokens: 0,
  ...overrides,
})

const task = (overrides) => ({
  sessionId: 'a',
  turn: 1,
  startTime: Date.parse('2026-12-22T08:30:00Z'),
  endTime: null,
  costUsd: 0.5,
  tokens: tokens({ uncachedInputTokens: 100, cacheReadTokens: 300, outputTokens: 50 }),
  prompt: 'Fix tests',
  ...overrides,
})

test('day, week, month, and session buckets use local calendar boundaries', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const dayWindow = localPeriodWindow('day', now, 'Europe/Paris')
  assert.equal(new Date(dayWindow.start).toISOString(), '2026-12-21T23:00:00.000Z')
  assert.equal(new Date(dayWindow.end).toISOString(), '2026-12-22T23:00:00.000Z')
  const weekWindow = localPeriodWindow('week', now, 'Europe/Paris')
  assert.equal(new Date(weekWindow.start).toISOString(), '2026-12-20T23:00:00.000Z')
  assert.equal(new Date(weekWindow.end).toISOString(), '2026-12-27T23:00:00.000Z')
  const monthWindow = localPeriodWindow('month', now, 'Europe/Paris')
  assert.equal(new Date(monthWindow.start).toISOString(), '2026-11-30T23:00:00.000Z')
  assert.equal(new Date(monthWindow.end).toISOString(), '2026-12-31T23:00:00.000Z')

  const tasks = [
    task({}),
    task({ turn: 2, startTime: Date.parse('2026-12-22T11:00:00Z'), costUsd: 0.25 }),
    task({ sessionId: 'b', startTime: Date.parse('2026-12-21T10:00:00Z'), costUsd: 0.75 }),
    task({ sessionId: 'b', turn: 2, startTime: Date.parse('2026-12-01T10:00:00Z'), costUsd: 2 }),
    task({ sessionId: 'b', turn: 3, startTime: Date.parse('2026-11-30T10:00:00Z'), costUsd: 4 }),
  ]

  const day = buildUsageModel(tasks, 'day', now, 'Europe/Paris', 'a')
  assert.equal(day.tasks.length, 2)
  assert.equal(day.buckets.length, 24)
  assert.equal(day.buckets[9].costUsd, 0.5)
  assert.equal(day.buckets[12].costUsd, 0.25)
  assert.equal(day.totals.costUsd, 0.75)

  const week = buildUsageModel(tasks, 'week', now, 'Europe/Paris', 'a')
  assert.equal(week.tasks.length, 3)
  assert.equal(week.buckets.length, 7)
  assert.equal(week.buckets[0].costUsd, 0.75)
  assert.equal(week.buckets[1].costUsd, 0.75)
  assert.equal(week.totals.costUsd, 1.5)

  const month = buildUsageModel(tasks, 'month', now, 'Europe/Paris', 'a')
  assert.equal(month.tasks.length, 4)
  assert.equal(month.buckets.length, 31)
  assert.equal(month.buckets[0].costUsd, 2)
  assert.equal(month.buckets[20].costUsd, 0.75)
  assert.equal(month.buckets[21].costUsd, 0.75)
  assert.equal(month.totals.costUsd, 3.5)

  const session = buildUsageModel(tasks, 'session', now, 'Europe/Paris', 'a')
  assert.deepEqual(session.buckets.map(bucket => bucket.turn), [1, 2])
  assert.equal(session.totals.costUsd, 0.75)
})

test('task ranking orders by cost and exposes cache hit and token totals', () => {
  const ranked = sortRankedTasks([
    task({ turn: 1, costUsd: 0.5 }),
    task({ turn: 2, costUsd: 0.2, tokens: tokens({ uncachedInputTokens: 100, cacheReadTokens: 900, outputTokens: 20 }) }),
    task({ turn: 3, costUsd: 0.2, tokens: tokens({ uncachedInputTokens: 100, cacheReadTokens: 500, cacheWriteTokens: 400 }) }),
  ])
  assert.deepEqual(ranked.map(item => item.turn), [1, 2, 3])
  assert.equal(cacheHitRate(ranked[0].tokens), 75)
  assert.equal(cacheHitRate(tokens()), null)
  assert.equal(formatPercent(cacheHitRate(ranked[0].tokens)), '75%')
  assert.equal(formatPercent(null), '—')
})

test('a long DSH session chart groups turns into at most 24 comparable buckets', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const many = Array.from({ length: 60 }, (_, index) => task({
    turn: index + 1,
    costUsd: 1,
    startTime: now + index * 1000,
  }))
  const model = buildUsageModel(many, 'session', now, 'Europe/Paris', 'a')
  assert.ok(model.buckets.length <= 24)
  assert.equal(model.totals.costUsd, 60)
  assert.equal(model.buckets.reduce((sum, bucket) => sum + bucket.taskCount, 0), 60)
  assert.equal(model.buckets.reduce((sum, bucket) => sum + bucket.costUsd, 0), 60)
  assert.ok(model.buckets.every(bucket => bucket.endTurn !== null))
})

test('the DSH session scope defaults to the most recently updated top-level session', () => {
  assert.equal(defaultMetricSession([
    { id: 'subagent', origin: 'subagent', updatedAt: 100 },
    { id: 'old', updatedAt: 1 },
    { id: 'latest', updatedAt: 5 },
  ]), 'latest')
  assert.equal(defaultMetricSession([
    { id: 'only-subagent', origin: 'subagent', updatedAt: 100 },
  ]), 'only-subagent')
  assert.equal(defaultMetricSession([]), null)
})

test('the open session live projection wins when collecting tasks across sessions', () => {
  const listed = task({ prompt: 'Stale list row' })
  const live = task({ prompt: 'Live prompt' })
  const other = task({ sessionId: 'b', prompt: 'Another task' })
  const sessions = {
    byId: {
      a: { displayTitle: 'Alpha', projectionValues: { deepseekMetrics: { version: 3, tasks: [listed] } } },
      b: { displayTitle: 'Beta', projectionValues: { deepseekMetrics: { version: 3, tasks: [other] } } },
    },
  }
  const collected = collectSessionTasks(sessions, 'a', { version: 3, tasks: [live] })
  assert.equal(collected.length, 2)
  assert.equal(collected.find(item => item.sessionId === 'a').prompt, 'Live prompt')
  assert.equal(collected.find(item => item.sessionId === 'b').sessionTitle, 'Beta')
})

test('an old-shape live projection falls back to a task-bearing session row', () => {
  const sessions = {
    byId: {
      a: {
        displayTitle: 'Alpha',
        projectionValues: {
          deepseekMetrics: { version: 3, tasks: [task({ prompt: 'Projected prompt' })] },
        },
      },
    },
  }
  const oldShape = {
    version: 2,
    tasks: [task({ prompt: 'Stale live prompt' })],
    active: false,
    taskStartTime: null,
    taskEndTime: null,
    taskCostUsd: 0,
    sessionCostUsd: 0,
    taskTokens: tokens(),
    sessionTokens: tokens(),
  }
  const collected = collectSessionTasks(sessions, 'a', oldShape)
  assert.equal(collected.length, 1)
  assert.equal(collected[0].prompt, 'Projected prompt')
})

test('English and Chinese UI dictionaries expose the same keys', () => {
  assert.deepEqual(Object.keys(locales.en).sort(), Object.keys(locales.zh).sort())
})

/**
 * Pure state fold for the DeepSeek metrics projection.
 *
 * Task means the current agent turn, or the most recently completed turn when
 * the agent is idle. Costs are estimates from provider-reported token usage
 * at DeepSeek's published USD list prices. Each billed attempt is assigned a
 * peak or off-peak rate from the time its request started.
 */

export const DEEPSEEK_METRICS_KEY = 'deepseekMetrics'
const METRICS_STATE_VERSION = 3

const HOUR_MS = 3_600_000
const BEIJING_SHIFT_MS = 8 * HOUR_MS

/** Official DeepSeek routes in this Harness build. */
const DEEPSEEK_PROVIDERS = new Set(['deepseek-official', 'deepseek-account'])

/**
 * Mainland Chinese public holiday dates, from the State Council notices for
 * 2026 and 2027. These are the dates DeepSeek excludes from peak pricing.
 */
const HOLIDAY_RANGES = [
  // 2026
  ['2026-01-01', '2026-01-03'],
  ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'],
  ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
  // 2027
  ['2027-01-01', '2027-01-03'],
  ['2027-02-05', '2027-02-13'],
  ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'],
  ['2027-06-09', '2027-06-09'],
  ['2027-09-15', '2027-09-15'],
  ['2027-10-01', '2027-10-07'],
]

const HOLIDAY_YEARS = new Set([2026, 2027])
const HOLIDAYS = new Set()

for (const [start, end] of HOLIDAY_RANGES) {
  const last = Date.parse(`${end}T00:00:00Z`)
  for (let time = Date.parse(`${start}T00:00:00Z`); time <= last; time += 86_400_000) {
    HOLIDAYS.add(new Date(time).toISOString().slice(0, 10))
  }
}

/**
 * Peak pricing is Beijing-time Monday–Friday 09:00–12:00 and 14:00–18:00,
 * excluding mainland Chinese public holidays. Every other instant is off-peak.
 * @param {number} timestampMs - Unix epoch milliseconds.
 * @returns {boolean} whether DeepSeek's peak rate applies.
 */
export function isDeepSeekPeak(timestampMs) {
  const beijing = new Date(timestampMs + BEIJING_SHIFT_MS)
  const weekday = beijing.getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  if (HOLIDAYS.has(beijing.toISOString().slice(0, 10))) return false
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
  return (minutes >= 9 * 60 && minutes < 12 * 60)
    || (minutes >= 14 * 60 && minutes < 18 * 60)
}

/**
 * Whether the built-in public holiday calendar covers an instant's year.
 * @param {number} timestampMs - Unix epoch milliseconds.
 * @returns {boolean} true for 2026 and 2027.
 */
export function holidayCalendarCovers(timestampMs) {
  return HOLIDAY_YEARS.has(new Date(timestampMs + BEIJING_SHIFT_MS).getUTCFullYear())
}

/**
 * Published DeepSeek USD list prices per million tokens, checked 2026-12-22.
 * Off-peak rates are half the peak rates. Cache writes use the cache-miss rate.
 */
const PRICING = {
  flash: {
    peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 },
    offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 },
  },
  pro: {
    peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 },
    offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 },
  },
}

/**
 * Resolve a DeepSeek model to a price family. Only the documented model ids
 * (including dated ids for the same family) are priced.
 * @param {string} model - Provider model id.
 * @returns {'flash' | 'pro' | null} price family, or null when unrecognised.
 */
export function deepSeekPriceFamily(model) {
  const id = String(model ?? '').trim().toLowerCase()
  if (id === 'deepseek-flash' || id.startsWith('deepseek-flash-')
    || id === 'deepseek-v4-flash' || id.startsWith('deepseek-v4-flash-')) return 'flash'
  if (id === 'deepseek-v4-pro' || id.startsWith('deepseek-v4-pro-')) return 'pro'
  return null
}

/**
 * Estimate one billed attempt's cost in USD.
 * @param {{ uncachedInputTokens: number, cacheReadTokens: number, cacheWriteTokens: number, outputTokens: number }} usage
 * @param {string} model
 * @param {number} timestampMs - Request start time.
 * @returns {number | null} USD cost, or null when the model is not priced.
 */
export function priceDeepSeekUsage(usage, model, timestampMs) {
  const family = deepSeekPriceFamily(model)
  if (family === null) return null
  const rates = PRICING[family][isDeepSeekPeak(timestampMs) ? 'peak' : 'offPeak']
  return (
    (usage.uncachedInputTokens + usage.cacheWriteTokens) * rates.cacheMiss
    + usage.cacheReadTokens * rates.cacheHit
    + usage.outputTokens * rates.output
  ) / 1_000_000
}

const emptyBuckets = () => ({
  uncachedInputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  unpricedTokens: 0,
})

const freshView = () => ({
  version: METRICS_STATE_VERSION,
  active: false,
  taskStartTime: null,
  taskEndTime: null,
  taskCostUsd: 0,
  sessionCostUsd: 0,
  taskTokens: emptyBuckets(),
  sessionTokens: emptyBuckets(),
  tasks: [],
})

const freshTask = (turn, startTime) => ({
  turn,
  startTime,
  endTime: null,
  costUsd: 0,
  tokens: emptyBuckets(),
  prompt: null,
})

function addTokens(left, right) {
  return {
    uncachedInputTokens: left.uncachedInputTokens + right.uncachedInputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    unpricedTokens: left.unpricedTokens + right.unpricedTokens,
  }
}

function subtractTokens(left, right) {
  return {
    uncachedInputTokens: Math.max(0, left.uncachedInputTokens - right.uncachedInputTokens),
    cacheReadTokens: Math.max(0, left.cacheReadTokens - right.cacheReadTokens),
    cacheWriteTokens: Math.max(0, left.cacheWriteTokens - right.cacheWriteTokens),
    outputTokens: Math.max(0, left.outputTokens - right.outputTokens),
    unpricedTokens: Math.max(0, left.unpricedTokens - right.unpricedTokens),
  }
}

function totalTokens(tokens) {
  // `unpricedTokens` is a subset marker for the four buckets above, not a
  // separate bucket, so it must not be added into their total.
  return tokens.uncachedInputTokens
    + tokens.cacheReadTokens
    + tokens.cacheWriteTokens
    + tokens.outputTokens
}

function isCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isTime(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isMoney(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function validateTokens(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`)
  }
  for (const field of ['uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens', 'unpricedTokens']) {
    if (!isCount(value[field])) throw new Error(`${label}.${field} must be a non-negative safe integer`)
  }
  return value
}

function validateView(view) {
  if (view === null || typeof view !== 'object' || Array.isArray(view)) throw new Error('view must be an object')
  if (view.version !== METRICS_STATE_VERSION) throw new Error('view.version is invalid')
  if (typeof view.active !== 'boolean') throw new Error('view.active must be a boolean')
  if (view.taskStartTime !== null && !isTime(view.taskStartTime)) throw new Error('view.taskStartTime is invalid')
  if (view.taskEndTime !== null && !isTime(view.taskEndTime)) throw new Error('view.taskEndTime is invalid')
  if (!isMoney(view.taskCostUsd)) throw new Error('view.taskCostUsd is invalid')
  if (!isMoney(view.sessionCostUsd)) throw new Error('view.sessionCostUsd is invalid')
  validateTokens(view.taskTokens, 'view.taskTokens')
  validateTokens(view.sessionTokens, 'view.sessionTokens')
  if (!Array.isArray(view.tasks)) throw new Error('view.tasks must be an array')
  for (const task of view.tasks) validateTask(task)
  return view
}

function validateTask(task) {
  if (task === null || typeof task !== 'object' || Array.isArray(task)) {
    throw new Error('view.tasks entry must be an object')
  }
  if (!isCount(task.turn)) throw new Error('view.tasks[].turn is invalid')
  if (!isTime(task.startTime)) throw new Error('view.tasks[].startTime is invalid')
  if (task.endTime !== null && !isTime(task.endTime)) throw new Error('view.tasks[].endTime is invalid')
  if (!isMoney(task.costUsd)) throw new Error('view.tasks[].costUsd is invalid')
  validateTokens(task.tokens, 'view.tasks[].tokens')
  if (task.prompt !== null && typeof task.prompt !== 'string') {
    throw new Error('view.tasks[].prompt is invalid')
  }
  return task
}

function validateState(state) {
  if (state === null || typeof state !== 'object' || Array.isArray(state)) throw new Error('state must be an object')
  if (state.taskTurn !== null && !isCount(state.taskTurn)) throw new Error('state.taskTurn is invalid')
  if (state.attemptTurn !== null && !isCount(state.attemptTurn)) throw new Error('state.attemptTurn is invalid')
  if (state.attemptStep !== null && !isCount(state.attemptStep)) throw new Error('state.attemptStep is invalid')
  if (state.attemptStartTime !== null && !isTime(state.attemptStartTime)) throw new Error('state.attemptStartTime is invalid')
  if (state.route !== null) {
    if (typeof state.route !== 'object' || typeof state.route.provider !== 'string'
      || typeof state.route.model !== 'string') throw new Error('state.route is invalid')
  }
  if (state.lastAttempt !== null) {
    const last = state.lastAttempt
    if (typeof last !== 'object' || Array.isArray(last)) throw new Error('state.lastAttempt is invalid')
    if (!isCount(last.turn) || !isCount(last.step) || typeof last.counted !== 'boolean') {
      throw new Error('state.lastAttempt is invalid')
    }
    if (!isMoney(last.costUsd)) throw new Error('state.lastAttempt.costUsd is invalid')
    validateTokens(last.buckets, 'state.lastAttempt.buckets')
  }
  validateView(state.view)
  return state
}

const validator = (validate) => ({
  parse(value) {
    return validate(value)
  },
})

function normalizeUsage(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  if (!isCount(value.inputTokens) || !isCount(value.outputTokens)) return null
  const cacheRead = value.cacheReadTokens ?? 0
  const cacheWrite = value.cacheWriteTokens ?? 0
  if (!isCount(cacheRead) || !isCount(cacheWrite)) return null
  return {
    uncachedInputTokens: value.inputTokens,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    outputTokens: value.outputTokens,
  }
}

function lastStreamUsage(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record && record.type === 'chunk' && record.chunk && record.chunk.type === 'usage') {
      return record.chunk.usage
    }
  }
  return undefined
}

function usageFromEvent(event) {
  if (event.type === 'assistant/message' && event.data.usage !== undefined) {
    return normalizeUsage(event.data.usage)
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return null
  return normalizeUsage(lastStreamUsage(event.data.stream))
}

function promptFromEvent(event) {
  const kind = event.data?.source?.kind
  if ((kind !== 'user' && kind !== 'agent-message') || !Array.isArray(event.data.content)) return null
  let text = event.data.content
    .filter(block => block !== null && typeof block === 'object' && block.type === 'text'
      && typeof block.text === 'string')
    .map(block => block.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length === 0) return null
  if (kind === 'agent-message') {
    const marker = 'sent a message:'
    const index = text.indexOf(marker)
    if (index !== -1) text = text.slice(index + marker.length).trim()
  }
  if (text.length === 0) return null
  return [...text].slice(0, 140).join('')
}

function routeFromEvent(event, currentRoute) {
  if (event.type === 'request/header') {
    const config = event.data?.header?.config
    if (typeof config?.provider === 'string' && config.provider.length > 0
      && typeof config?.model === 'string' && config.model.length > 0) {
      return { provider: config.provider, model: config.model }
    }
  }
  if (event.type === 'request/context') {
    const { provider, model } = event.data ?? {}
    if (typeof provider === 'string' && provider.length > 0
      && typeof model === 'string' && model.length > 0) {
      return { provider, model }
    }
  }
  if (event.type === 'assistant/message') {
    const source = event.data?.message?.source
    if (typeof source?.provider === 'string' && source.provider.length > 0
      && typeof source?.model === 'string' && source.model.length > 0) {
      return { provider: source.provider, model: source.model }
    }
  }
  return currentRoute
}

function sameRoute(left, right) {
  return left === right
    || (left !== null && right !== null && left.provider === right.provider && left.model === right.model)
}

function applyUsageSample(state, event) {
  const usage = usageFromEvent(event)
  if (usage === null) return state

  const turn = event.data.turn
  const step = event.data.step
  const route = routeFromEvent(event, state.route)
  const isDeepSeek = route !== null && DEEPSEEK_PROVIDERS.has(route.provider)

  let costUsd = 0
  let unpricedTokens = 0
  if (isDeepSeek) {
    const family = deepSeekPriceFamily(route.model)
    if (family === null) {
      unpricedTokens = totalTokens(usage)
    } else {
      costUsd = priceDeepSeekUsage(usage, route.model, state.attemptStartTime ?? event.time)
    }
  }

  const buckets = { ...usage, unpricedTokens }
  const previous = state.lastAttempt !== null
    && state.lastAttempt.turn === turn
    && state.lastAttempt.step === step
    ? state.lastAttempt
    : null

  const view = state.view
  let taskCostUsd = view.taskCostUsd
  let sessionCostUsd = view.sessionCostUsd
  let taskTokens = view.taskTokens
  let sessionTokens = view.sessionTokens
  let tasks = view.tasks

  if (previous !== null && previous.counted) {
    sessionCostUsd = Math.max(0, sessionCostUsd - previous.costUsd)
    sessionTokens = subtractTokens(sessionTokens, previous.buckets)
    if (previous.turn === state.taskTurn) {
      taskCostUsd = Math.max(0, taskCostUsd - previous.costUsd)
      taskTokens = subtractTokens(taskTokens, previous.buckets)
    }
    tasks = tasks.map(task => task.turn === previous.turn
      ? {
        ...task,
        costUsd: Math.max(0, task.costUsd - previous.costUsd),
        tokens: subtractTokens(task.tokens, previous.buckets),
      }
      : task)
  }

  if (isDeepSeek) {
    sessionCostUsd += costUsd
    sessionTokens = addTokens(sessionTokens, buckets)
    if (turn === state.taskTurn) {
      taskCostUsd += costUsd
      taskTokens = addTokens(taskTokens, buckets)
    }
    tasks = tasks.map(task => task.turn === turn
      ? {
        ...task,
        costUsd: task.costUsd + costUsd,
        tokens: addTokens(task.tokens, buckets),
      }
      : task)
  }

  const lastAttempt = {
    turn,
    step,
    counted: isDeepSeek,
    buckets: isDeepSeek ? buckets : emptyBuckets(),
    costUsd: isDeepSeek ? costUsd : 0,
  }

  return {
    ...state,
    lastAttempt,
    view: {
      ...view,
      taskCostUsd,
      sessionCostUsd,
      taskTokens,
      sessionTokens,
      tasks,
    },
  }
}

function apply(state, event) {
  if (event.type === 'turn/start') {
    if (state.view.active && state.taskTurn === event.data.turn) return state
    const task = freshTask(event.data.turn, event.time)
    const tasks = state.view.tasks.some(existing => existing.turn === event.data.turn)
      ? state.view.tasks.map(existing => existing.turn === event.data.turn ? task : existing)
      : [...state.view.tasks, task]
    return {
      ...state,
      taskTurn: event.data.turn,
      attemptTurn: null,
      attemptStep: null,
      attemptStartTime: null,
      lastAttempt: null,
      view: {
        ...state.view,
        active: true,
        taskStartTime: event.time,
        taskEndTime: null,
        taskCostUsd: 0,
        taskTokens: emptyBuckets(),
        tasks,
      },
    }
  }

  if (event.type === 'turn/end') {
    if (!state.view.active || state.taskTurn !== event.data.turn) return state
    return {
      ...state,
      attemptTurn: null,
      attemptStep: null,
      attemptStartTime: null,
      lastAttempt: null,
      view: {
        ...state.view,
        active: false,
        taskEndTime: event.time,
        tasks: state.view.tasks.map(task => task.turn === event.data.turn
          ? { ...task, endTime: event.time }
          : task),
      },
    }
  }

  if (event.type === 'user/message') {
    const prompt = promptFromEvent(event)
    if (prompt === null || !state.view.active || state.taskTurn === null) return state
    let changed = false
    const tasks = state.view.tasks.map(task => {
      if (task.turn !== state.taskTurn || task.prompt !== null) return task
      changed = true
      return { ...task, prompt }
    })
    return changed ? { ...state, view: { ...state.view, tasks } } : state
  }

  if (event.type === 'step/start') {
    return {
      ...state,
      attemptTurn: event.data.turn,
      attemptStep: event.data.step,
      attemptStartTime: event.time,
    }
  }

  if (event.type === 'llm/retry-started') {
    if (state.attemptTurn !== event.data.turn || state.attemptStep !== event.data.step) return state
    return {
      ...state,
      attemptStartTime: event.time,
      lastAttempt: null,
    }
  }

  if (event.type === 'request/header' || event.type === 'request/context') {
    const route = routeFromEvent(event, state.route)
    return sameRoute(route, state.route) ? state : { ...state, route }
  }

  if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
    const route = routeFromEvent(event, state.route)
    const routed = sameRoute(route, state.route) ? state : { ...state, route }
    return applyUsageSample(routed, event)
  }

  return state
}

/**
 * The session-projection definition registered by the Host half.
 */
export const deepSeekMetricsProjection = {
  key: DEEPSEEK_METRICS_KEY,
  stateVersion: METRICS_STATE_VERSION,
  stateSchema: validator(validateState),
  init: () => ({
    taskTurn: null,
    attemptTurn: null,
    attemptStep: null,
    attemptStartTime: null,
    route: null,
    lastAttempt: null,
    view: freshView(),
  }),
  apply,
  wire: {
    viewSchema: validator(validateView),
    view: state => state.view,
    summary: false,
  },
}

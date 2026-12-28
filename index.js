/** Host half of the DeepSeek metrics bundle: owns the session projection fold. */

import Schema from '@deepseek-ai/schemastery'
import { deepSeekMetricsProjection } from './metrics.js'

export const name = 'deepseek-metrics'

/** Profile options shown on this plugin's page in Plugins. */
export const Config = Schema.object({
  sidebarShortcut: Schema.boolean()
    .default(true)
    .description('Show the Metrics shortcut below Automation tasks in the sidebar.')
    .volatile(),
})

/** The projection registry is required: without it the bundle stays inactive. */
export const inject = ['sessionProjections']

/**
 * Register the cost/time projection unit. The registration belongs to this
 * plugin's fiber, so unloading removes its key from client snapshots.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Plugin context.
 * @returns {Promise<void>} when the projection is ready.
 */
export async function apply(ctx) {
  await ctx.sessionProjections.register(deepSeekMetricsProjection)
}

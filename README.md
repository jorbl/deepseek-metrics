# DeepSeek metrics

Adds a compact DeepSeek usage control below the message composer and a **Metrics** page opened from a sidebar shortcut below **Automation tasks**.

## Installation

In DeepSeek Harness, open **Plugins → Add plugin**, enter

```text
https://github.com/jorbl/deepseek-metrics
```

then choose **Install** and **Enable now**. The plugin requires a DSH version accepted by its `engines.dsh` declaration (currently `^0.4.0-rc.1`).

To update an installation from this repository in place, install a URL pinned to a full commit, such as `https://github.com/jorbl/deepseek-metrics#<full-commit-sha>`. An installation from a branch URL has to be removed and reinstalled to pick up newer commits.

## Composer control

The control combines:

- **Task time** — wall-clock time of the current turn, or of the most recently ended turn when idle.
- **Peak / off-peak** — DeepSeek API pricing period for the current instant, with the next period change in its tooltip and details.
- **Task and session cost** — estimated USD cost of DeepSeek API tokens used by the current (or latest) turn and by the whole current session.

Select the control to open a single compact details panel with the task status, time, token totals, next pricing change, local peak hours, and collapsible estimation notes. The control appears once a session has a turn; empty new sessions stay unchanged. A cost that has no priced DeepSeek tokens yet reads `—` rather than `$0.0000`.

## Metrics page

The **Metrics** sidebar entry sits directly below **Automation tasks** and opens a global page. It shows four scopes: **Daily** (today), **Weekly** (Monday–Sunday for the current week), **Monthly** (the current calendar month), and **DSH session**. The DSH session scope has a **Session to inspect** selector; it defaults to the most recently updated top-level session and lists the available DSH sessions, including subagent sessions. Each scope has:

- estimated cost, total tokens, cache-hit rate, and task totals;
- a cost-over-time bar chart with an expandable per-period data table, a cache-hit-rate trend line (split across periods without input-token data), and a token-mix chart;
- a **Most expensive tasks** ranking sorted by estimated cost, with cache-hit rate and cached-read count, total token count, input/output split, and unpriced-token detail next to each task.

Tasks are turns and are named by the first user or agent prompt in that turn, falling back to `Turn N`. The Tasks card notes that each task is one turn. A task is assigned to the period containing its turn start time. Periods use the browser's local timezone, and the page states that timezone in the header and notes. A long **DSH session** chart groups consecutive turns into at most 24 buckets, while the ranking still lists individual turns. On narrow screens the ranking scrolls sideways with a keyboard-focusable region and a visible hint.

Daily, weekly, and monthly scopes aggregate every session listed for the profile, including subagent session logs. **DSH session** reads only the session chosen in the **Session to inspect** selector; its options show the session title, last activity time and whether it is a subagent session. The selector latches its most-recent top-level default until the person picks another session, and the page shows a clear empty state before any session exists. The number of sessions contributing to each period is shown on the Tasks card. Opening the page reads its projections lazily through the Session Controller's non-activating projection read; it shows a labelled loading state with per-session progress until those reads settle, an updated-at time, a **Refresh** action, and an actionable warning if any fail. Opening the page does not start an Agent or make a model request.

The shortcut is registered in `sidebar.panellist` with id `deepseek-metrics` and order `20`, immediately after the shipped `automation tasks` entry (`schedules`). The page occupies the matching `main` slot key. It has its own scroll viewport so it behaves as a top-level sidebar page rather than a conversation tab. All chart and layout styling uses the Harness theme's alias tokens; the page imports no Harness Client packages and draws its charts with plain CSS and inline SVG.

## Plugin options

The Host half exports a `Config` schema with one volatile boolean: `sidebarShortcut`, default `true`. The Client registers a `plugins.row.config` page under `@local/deepseek-metrics#deepseek-metrics`, so it appears under **Plugins → Installed plugins → DeepSeek metrics → Configure**. The switch writes through the shared configuration form and takes effect immediately by adding or removing only the sidebar shortcut; the composer metrics control, session projections and stored usage remain available when the shortcut is off. The choice persists in the profile's `cordis.patch.yml`. The Browser registration waits for the configuration form to be ready before showing the shortcut.

## Cost model

Costs are estimates, not an invoice. They are computed from provider-reported token usage in the durable session logs and cover DeepSeek model requests:

- Routes: `deepseek-official` and `deepseek-account`.
- Models and USD prices per million tokens, from the [DeepSeek API pricing page](https://api-docs.deepseek.com/quick_start/pricing) checked on 22 December 2026:

| Model family | Period | Cache hit | Cache miss | Output |
| --- | --- | ---: | ---: | ---: |
| `deepseek-flash` (and `deepseek-v4-flash*`) | Peak | $0.006 | $0.30 | $1.20 |
| `deepseek-flash` (and `deepseek-v4-flash*`) | Off-peak | $0.003 | $0.15 | $0.60 |
| `deepseek-v4-pro` | Peak | $0.044 | $1.32 | $3.96 |
| `deepseek-v4-pro` | Off-peak | $0.022 | $0.66 | $1.98 |

Cache writes use the cache-miss rate. Each billed attempt is priced at the rate in force at its request start time (the step start, or `llm/retry-started` for a retry). `cacheWriteTokens` are treated as cache-miss input. Unrecognised DeepSeek model ids still count toward the token total but contribute no cost.

The composer control's task and session costs cover DeepSeek model requests in the current session only and exclude child subagent sessions, which have their own logs. The Metrics page's daily, weekly, and monthly totals include those subagent logs. Both scopes exclude title-generation requests and web-search helper calls, which do not record provider usage in the session log, and exclude other providers' tokens. The dialog and plugin description state this scope.

Cache hit is `cacheReadTokens / (uncachedInputTokens + cacheReadTokens + cacheWriteTokens)`, so it measures the cached share of all input tokens. `unpricedTokens` is a subset marker for DeepSeek tokens with an unrecognised model; it is not added again to totals.

Peak pricing is Beijing-time Monday–Friday 09:00–12:00 and 14:00–18:00, excluding mainland Chinese public holidays. All other times, including weekends and holidays, are off-peak. The details panel converts those windows to the browser's local timezone and lists both sides of a daylight-saving split when the local clock changes. For example, in `Europe/Paris` the standard-time peak windows are 02:00–05:00 and 07:00–11:00 (UTC+1), and the summer windows are 03:00–06:00 and 08:00–12:00 (UTC+2). The holiday calendar contains the State Council schedules for [2026](https://www.gov.cn/gongbao/2025/issue_12406/202511/content_7048922.html) and [2027](https://www.gov.cn/gongbao/2026/issue_13106/202611/content_7086651.html). After 2027 the control still follows the weekday/time rule but cannot include future holidays.

The model labels are a convenience for this build. DeepSeek may change its rates or schedule; update `PRICING` and the holiday ranges in `metrics.js`, and mirror the holiday ranges in `client.js`, when that happens. Bump `stateVersion` in `metrics.js` whenever pricing, the holiday calendar, or the fold's fields or semantics change, because cached projections keep previously computed costs. State version 2 added the per-turn `tasks` ledger; version 3 added agent-message task labels and the matching `view.version` marker. The page keeps `wire.summary: false` so session lists stay light; the Metrics page reads what it needs only while mounted.

## Data and dependencies

The plugin registers a `deepseekMetrics` Host session projection. Its wire view includes a matching `version` marker and per-turn task history (`turn`, `startTime`, `endTime`, `costUsd`, `tokens`, `prompt`) in addition to the existing live summary and totals. The composer control reads the open conversation's projection through the injected `useProjection`. The sidebar Metrics page uses `useSessions` for the list of session identities and titles, then reads each session's projection through the Session Controller's generated `remote.session.projections` call, skipping rows whose already-loaded view is current. That read folds the log without activating an Agent. Returned views are kept in the page's local map, so a stale Client projection cache cannot hide older sessions from daily, weekly, or monthly totals. Reopening the page reads fresh session snapshots.

No model requests are made, no credentials are read, and the plugin imports no Harness Client packages. All state is derived from durable Session events; the plugin keeps no separate metric storage.

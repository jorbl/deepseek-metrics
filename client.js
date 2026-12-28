window.__ModuleLoader__.load({
  id: '@local/deepseek-metrics',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const NS = 'deepSeekMetrics'
    const PROJECTION = 'deepseekMetrics'
    const METRICS_VIEW_VERSION = 3
    const CONFIG_ID = 'deepseek-metrics'
    const PANEL_ID = CONFIG_ID
    const PLUGIN_ROW_CONFIG_KEY = '@local/deepseek-metrics#' + CONFIG_ID
    const HOUR_MS = 3_600_000
    const DAY_MS = 86_400_000
    const BEIJING_SHIFT_MS = 8 * HOUR_MS
    const LOCAL_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const WEEKDAY_KEYS = ['weekday.sun', 'weekday.mon', 'weekday.tue', 'weekday.wed', 'weekday.thu', 'weekday.fri', 'weekday.sat']

    // Keep this holiday calendar in sync with metrics.js on the Host half.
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
      const last = Date.parse(start + 'T00:00:00Z')
      const stop = Date.parse(end + 'T00:00:00Z')
      for (let time = last; time <= stop; time += 86_400_000) {
        HOLIDAYS.add(new Date(time).toISOString().slice(0, 10))
      }
    }

    function isDeepSeekPeak(timestampMs) {
      const beijing = new Date(timestampMs + BEIJING_SHIFT_MS)
      const weekday = beijing.getUTCDay()
      if (weekday === 0 || weekday === 6) return false
      if (HOLIDAYS.has(beijing.toISOString().slice(0, 10))) return false
      const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
      return (minutes >= 9 * 60 && minutes < 12 * 60)
        || (minutes >= 14 * 60 && minutes < 18 * 60)
    }

    function holidayCalendarCovers(timestampMs) {
      return HOLIDAY_YEARS.has(new Date(timestampMs + BEIJING_SHIFT_MS).getUTCFullYear())
    }

    function localDateParts(timestampMs, timeZone) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(timestampMs)
      const values = {}
      for (const part of parts) {
        if (part.type !== 'literal') values[part.type] = part.value
      }
      return {
        weekday: WEEKDAY_NAMES.indexOf(values.weekday),
        date: values.year + '-' + values.month + '-' + values.day,
        clock: values.hour.padStart(2, '0') + ':' + values.minute.padStart(2, '0'),
      }
    }

    function localOffsetMinutes(timestampMs, timeZone) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(timestampMs)
      const values = {}
      for (const part of parts) {
        if (part.type !== 'literal') values[part.type] = part.value
      }
      const asUtc = Date.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day),
        Number(values.hour),
        Number(values.minute),
        Number(values.second),
      )
      return Math.round((asUtc - timestampMs) / 60_000)
    }

    function localOffsetLabel(timestampMs, timeZone) {
      const name = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'shortOffset',
      }).formatToParts(timestampMs).find(part => part.type === 'timeZoneName')?.value
      const label = (name || 'UTC').replace('GMT', 'UTC')
      return label === 'UTC+0' ? 'UTC' : label
    }

    function beijingWeekStart(year, month) {
      let start = Date.UTC(year, month, 15) - BEIJING_SHIFT_MS
      const weekday = new Date(start + BEIJING_SHIFT_MS).getUTCDay()
      start -= ((weekday + 6) % 7) * DAY_MS
      return start
    }

    function peakIntervalsForWeek(startMs) {
      const intervals = []
      let intervalStart = null
      const end = startMs + 7 * DAY_MS
      for (let time = startMs; time < end; time += 60_000) {
        if (isDeepSeekPeak(time)) {
          if (intervalStart === null) intervalStart = time
        } else if (intervalStart !== null) {
          intervals.push([intervalStart, time])
          intervalStart = null
        }
      }
      if (intervalStart !== null) intervals.push([intervalStart, end])
      return intervals
    }

    function findPeakWeek(year, month, timeZone) {
      const anchor = beijingWeekStart(year, month)
      for (let step = 0; step < 8; step += 1) {
        const candidates = step === 0
          ? [anchor]
          : [anchor + step * 7 * DAY_MS, anchor - step * 7 * DAY_MS]
        for (const start of candidates) {
          const offset = localOffsetMinutes(start + 3 * DAY_MS, timeZone)
          if (localOffsetMinutes(start, timeZone) !== offset
            || localOffsetMinutes(start + 7 * DAY_MS, timeZone) !== offset) continue
          const intervals = peakIntervalsForWeek(start)
          if (intervals.length === 10) {
            return {
              intervals,
              offset: localOffsetLabel(start + 3 * DAY_MS, timeZone),
            }
          }
        }
      }
      return null
    }

    /**
     * Express the Beijing-time peak windows in a local timezone. Both sides of
     * a daylight-saving split are returned when the local clock changes.
     */
    function localPeakSchedules(year, timeZone) {
      const schedules = []
      const seen = new Set()
      for (const month of [0, 6]) {
        const week = findPeakWeek(year, month, timeZone)
        if (week === null) continue
        const groups = new Map()
        for (const [start, end] of week.intervals) {
          const startParts = localDateParts(start, timeZone)
          const endParts = localDateParts(end, timeZone)
          const nextDay = startParts.date !== endParts.date
          const key = startParts.clock + '|' + endParts.clock + '|' + nextDay
          let group = groups.get(key)
          if (group === undefined) {
            group = { start: startParts.clock, end: endParts.clock, nextDay, days: new Set() }
            groups.set(key, group)
          }
          group.days.add(startParts.weekday)
        }

        const byDays = new Map()
        for (const group of groups.values()) {
          const days = [...group.days].sort((left, right) => left - right)
          const key = days.join(',')
          let merged = byDays.get(key)
          if (merged === undefined) {
            merged = { days, ranges: [] }
            byDays.set(key, merged)
          }
          merged.ranges.push({
            start: group.start,
            end: group.end,
            nextDay: group.nextDay,
          })
        }
        const normalized = [...byDays.values()]
          .map(group => ({
            days: group.days,
            ranges: group.ranges.sort((left, right) => left.start.localeCompare(right.start)),
          }))
          .sort((left, right) => left.days[0] - right.days[0])
        const signature = week.offset + JSON.stringify(normalized)
        if (seen.has(signature)) continue
        seen.add(signature)
        schedules.push({ offset: week.offset, groups: normalized })
      }
      return schedules
    }

    function weekdaySpans(days) {
      const sorted = [...days].sort((left, right) => left - right)
      const runs = []
      for (let index = 0; index < sorted.length;) {
        let last = index
        while (last + 1 < sorted.length && sorted[last + 1] === sorted[last] + 1) last += 1
        runs.push([sorted[index], sorted[last]])
        index = last + 1
      }
      if (runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1][1] === 6) {
        runs[0][0] = runs[runs.length - 1][0]
        runs.pop()
      }
      return runs
    }

    function formatWeekdays(days, t) {
      if (days.length === 7) return t('weekday.every')
      return weekdaySpans(days)
        .map(([start, end]) => start === end
          ? t(WEEKDAY_KEYS[start])
          : t('weekday.range', { start: t(WEEKDAY_KEYS[start]), end: t(WEEKDAY_KEYS[end]) }))
        .join(t('list.separator'))
    }

    function formatLocalPeakSchedules(schedules, t, currentOffset = null) {
      return schedules.map((schedule) => {
        const groups = schedule.groups.map(group => t('dialog.peakHours.group', {
          days: formatWeekdays(group.days, t),
          times: group.ranges.map(range =>
            t('dialog.peakRange', { start: range.start, end: range.end })
            + (range.nextDay ? t('dialog.nextDaySuffix') : '')).join(t('list.separator')),
        })).join('; ')
        return t('dialog.peakHours.variant', {
          schedule: groups,
          offset: schedule.offset,
          current: schedule.offset === currentOffset ? t('dialog.peakHours.currentSuffix') : '',
        })
      })
    }

    function nextPeriodChange(timestampMs) {
      const current = isDeepSeekPeak(timestampMs)
      let time = Math.floor(timestampMs / 60_000) * 60_000 + 60_000
      for (let i = 0; i < 60 * 24 * 45; i += 1, time += 60_000) {
        if (isDeepSeekPeak(time) !== current) return time
      }
      return null
    }

    const CSS = `
.dsm-root {
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
}
.dsm-anchor { display: inline-flex; min-width: 0; max-width: 100%; }
.dsm-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  padding: 1px 7px;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  font-variant-numeric: tabular-nums;
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  white-space: nowrap;
  cursor: pointer;
  appearance: none;
}
.dsm-trigger[aria-expanded='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
}
@media (hover: hover) {
  .dsm-trigger:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-secondary);
  }
}
.dsm-trigger:focus-visible { outline-offset: 1px; }
.dsm-icon { width: 14px; height: 14px; flex: none; }
.dsm-chevron {
  width: 11px;
  height: 11px;
  flex: none;
  opacity: 0.7;
  transition: transform 120ms ease;
}
.dsm-trigger[aria-expanded='true'] .dsm-chevron { transform: rotate(180deg); }
.dsm-period { display: inline-flex; align-items: center; gap: 5px; }
.dsm-status-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: currentColor; }
.dsm-status-peak { color: var(--dsw-alias-state-warn-primary); }
.dsm-status-offpeak { color: var(--dsw-alias-state-success-primary); }
.dsm-cost-label { display: inline-flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden; }
.dsm-cost-part { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsm-cost-kind { color: var(--dsw-alias-label-tertiary); margin-right: 4px; white-space: nowrap; }
.dsm-cost-value { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsm-sep { color: var(--dsw-alias-separator-primary); }
.dsm-panel {
  position: fixed;
  z-index: 1100;
  box-sizing: border-box;
  width: min(360px, calc(100vw - 24px));
  min-width: min(300px, calc(100vw - 24px));
  max-width: min(380px, calc(100vw - 24px));
  padding: 12px 14px;
  border: 0;
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-specific-menu);
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  box-shadow: var(--dsw-elevation-prominent);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  cursor: default;
  max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px)));
  overflow-x: hidden;
  overflow-y: auto;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: calc(anchor(top) + 8px);
  left: anchor(left);
  right: 12px;
  position-try-fallbacks: --dsm-panel-window, --dsm-panel-opposite, --dsm-panel-wide-opposite, --dsm-panel-tall, --dsm-panel-viewport;
  align-self: end;
  justify-self: start;
  height: fit-content;
  min-height: 0;
  margin: 0;
}
.dsm-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  padding-bottom: 8px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.dsm-panel-title-label { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsm-state {
  flex: none;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
}
.dsm-stats {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: start;
  gap: 8px 14px;
  margin: 0;
}
.dsm-stats dt { margin: 0; color: var(--dsw-alias-label-tertiary); }
.dsm-stats dd {
  min-width: 0;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.dsm-stat-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 6px; }
.dsm-stat-line + .dsm-stat-line { margin-top: 2px; }
.dsm-primary { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dsm-meta { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsm-status-row { display: inline-flex; align-items: center; gap: 6px; }
.dsm-hours { margin-top: 4px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.dsm-hours-label { color: var(--dsw-alias-label-secondary); }
.dsm-hours-line { display: block; }
.dsm-notes {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 0.5px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 16px;
}
.dsm-notes summary {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  list-style: none;
}
.dsm-notes summary::-webkit-details-marker { display: none; }
.dsm-disclosure-icon {
  display: inline-block;
  font-size: 9px;
  transition: transform 120ms ease;
}
.dsm-notes[open] .dsm-disclosure-icon { transform: rotate(90deg); }
.dsm-notes p { margin: 6px 0 0; }
.dsm-notes p + p { margin-top: 4px; }
.dsm-warning {
  margin: 6px 0 0;
  color: var(--dsw-alias-state-warn-primary);
  font-size: 11px;
  line-height: 16px;
}
@position-try --dsm-panel-window {
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: calc(anchor(top) + 8px);
  left: 12px;
  right: 12px;
  margin: 0;
  align-self: safe end;
  justify-self: safe end;
}
@position-try --dsm-panel-opposite {
  top: calc(anchor(bottom) + 8px);
  bottom: 12px;
  align-self: start;
}
@position-try --dsm-panel-wide-opposite {
  top: calc(anchor(bottom) + 8px);
  bottom: 12px;
  left: 12px;
  right: 12px;
  align-self: start;
  justify-self: safe end;
}
@position-try --dsm-panel-tall {
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: 12px;
  left: anchor(left);
  right: 12px;
  margin: 0;
  align-self: safe start;
  justify-self: start;
}
@position-try --dsm-panel-viewport {
  position-area: none;
  inset: max(12px, var(--dsh-frame-overlay-top, 12px)) 12px 12px;
  margin: 0;
  align-self: safe start;
  justify-self: safe end;
}
`

    const VIEW_CSS = `
.dsmx-page {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.45;
  scrollbar-gutter: stable;
}
.dsmx-root {
  box-sizing: border-box;
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  padding: 28px clamp(20px, 4vw, 36px) 48px;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.45;
}
[data-platform='darwin'] .dsmx-root {
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
}
.dsmx-root *, .dsmx-root *::before, .dsmx-root *::after { box-sizing: border-box; }
.dsmx-root button { font: inherit; }
.dsmx-root :focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsmx-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px 20px;
  margin-bottom: 14px;
}
.dsmx-heading {
  min-width: 0;
}
.dsmx-heading h1 {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.2;
}
.dsmx-subtitle {
  margin: 5px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 1.45;
}
.dsmx-header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.dsmx-refresh {
  flex: none;
  padding: 7px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font-size: 12px;
  line-height: 1.3;
  white-space: nowrap;
}
.dsmx-refresh:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsmx-refresh:disabled { cursor: default; opacity: 0.55; }
.dsmx-scope {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1);
  max-width: 100%;
}
.dsmx-scope-button {
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  padding: 6px 10px;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsmx-scope-button:hover { color: var(--dsw-alias-label-primary); }
.dsmx-scope-button[aria-pressed='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dsmx-period-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 16px;
  min-height: 18px;
  margin-bottom: 12px;
}
.dsmx-period-caption {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
}
.dsmx-session-picker {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin: 0 0 12px;
}
.dsmx-session-picker-label {
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 500;
}
.dsmx-session-picker select {
  min-width: 0;
  max-width: min(100%, 560px);
  padding: 5px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
}
.dsmx-period-zone {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
.dsmx-period-meta {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.dsmx-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.dsmx-metric, .dsmx-card {
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1);
}
.dsmx-metric { padding: 13px 15px 12px; }
.dsmx-metric-label {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.015em;
  line-height: 1.35;
}
.dsmx-metric-value {
  margin: 5px 0 0;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary);
  font-size: 24px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.18;
}
.dsmx-metric-sub {
  margin: 4px 0 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 1.35;
}
.dsmx-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}
.dsmx-card { padding: 15px 16px 14px; }
.dsmx-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.dsmx-card-heading { min-width: 0; }
.dsmx-card-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
}
.dsmx-card-sub {
  margin: 3px 0 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 1.35;
}
.dsmx-card-total {
  flex: none;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1.35;
  white-space: nowrap;
}
.dsmx-costplot {
  display: grid;
  align-items: end;
  gap: 2px;
  height: 132px;
  padding-top: 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsmx-costslot {
  display: flex;
  align-items: flex-end;
  min-width: 0;
  height: 100%;
  border-radius: 4px 4px 0 0;
}
.dsmx-costslot:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsmx-costbar {
  width: 100%;
  min-width: 1px;
  max-width: 30px;
  margin: 0 auto;
  border-radius: 4px 4px 1px 1px;
  background: var(--dsw-alias-brand-primary);
  opacity: 0.88;
  transition: opacity 120ms ease;
}
.dsmx-costslot:hover .dsmx-costbar { opacity: 1; }
.dsmx-axis {
  display: grid;
  gap: 2px;
  height: 13px;
  margin-top: 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10px;
  line-height: 1.25;
  text-align: center;
}
.dsmx-axis span { overflow: visible; white-space: nowrap; }
.dsmx-axis-hidden { visibility: hidden; }
.dsmx-hitplot {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.dsmx-hitplot text {
  fill: var(--dsw-alias-label-tertiary);
  font-family: inherit;
  font-size: 10px;
}
.dsmx-hitplot .dsmx-hit-grid { stroke: var(--dsw-alias-border-l1); stroke-width: 1; }
.dsmx-hitplot .dsmx-hit-line {
  fill: none;
  stroke: var(--dsw-alias-state-success-primary);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2.25;
  vector-effect: non-scaling-stroke;
}
.dsmx-hitplot .dsmx-hit-dot {
  fill: var(--dsw-alias-state-success-primary);
  stroke: var(--dsw-alias-bg-layer-1);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.dsmx-hit-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 132px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
}
.dsmx-mix {
  display: flex;
  width: 100%;
  height: 16px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
}
.dsmx-mix-seg { height: 100%; min-width: 0; }
.dsmx-legend {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px 16px;
  margin-top: 12px;
}
.dsmx-legend-item { min-width: 0; }
.dsmx-legend-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.dsmx-legend-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsmx-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; }
.dsmx-legend-value {
  margin-top: 3px;
  padding-left: 14px;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}
.dsmx-legend-share { color: var(--dsw-alias-label-tertiary); }
.dsmx-ranking-card {
  margin-top: 12px;
  padding: 0;
  overflow: hidden;
}
.dsmx-ranking-head { padding: 15px 16px 12px; margin: 0; }
.dsmx-scroll-hint {
  display: none;
  margin: 0 16px 10px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
.dsmx-table-wrap { overflow-x: auto; }
.dsmx-table-wrap:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}
.dsmx-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12px;
  line-height: 1.4;
}
.dsmx-table th, .dsmx-table td {
  padding: 9px 16px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  text-align: left;
  vertical-align: top;
}
.dsmx-table thead th {
  border-top: 0;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.dsmx-table tbody th { font-weight: 400; }
.dsmx-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsmx-table .dsmx-num {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.dsmx-task-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.dsmx-task-meta {
  overflow: hidden;
  margin-top: 3px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsmx-ranknum {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.dsmx-num-primary {
  display: block;
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dsmx-num-secondary {
  display: block;
  margin-top: 2px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 400;
}
.dsmx-more {
  display: flex;
  justify-content: center;
  padding: 10px 16px 12px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsmx-more-button {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font-size: 12px;
  padding: 5px 12px;
}
.dsmx-more-button:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsmx-empty {
  margin: 0;
  padding: 15px 16px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
}
.dsmx-loading-card {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 260px;
  padding: 24px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  text-align: center;
}
.dsmx-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  padding: 24px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1);
  text-align: center;
}
.dsmx-empty-state-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 15px;
  font-weight: 600;
}
.dsmx-empty-state-hint {
  max-width: 54ch;
  margin: 6px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.dsmx-spinner {
  width: 16px;
  height: 16px;
  flex: none;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: dsmx-spin 0.8s linear infinite;
}
@keyframes dsmx-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .dsmx-spinner { animation: none; }
}
}
.dsmx-warning-row {
  margin: 0 0 10px;
  color: var(--dsw-alias-state-warn-primary);
  font-size: 12px;
}
.dsmx-inline-button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.dsmx-chart-data {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsmx-chart-data-summary {
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font-size: 11px;
  line-height: 1.35;
}
.dsmx-chart-data-wrap {
  max-height: 196px;
  margin-top: 7px;
  overflow: auto;
  outline-offset: 2px;
}
.dsmx-chart-data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}
.dsmx-chart-data-table th,
.dsmx-chart-data-table td {
  padding: 4px 6px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  text-align: left;
  white-space: nowrap;
}
.dsmx-chart-data-table thead th {
  border-top: 0;
  color: var(--dsw-alias-label-tertiary);
  font-weight: 500;
}
.dsmx-chart-data-table tbody th {
  color: var(--dsw-alias-label-secondary);
  font-weight: 400;
}
.dsmx-chart-data-table .dsmx-num { text-align: right; }
.dsmx-notes {
  margin-top: 14px;
  padding-top: 3px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 1.5;
}
.dsmx-notes summary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  list-style: none;
}
.dsmx-notes summary::-webkit-details-marker { display: none; }
.dsmx-notes-icon { display: inline-block; font-size: 9px; transition: transform 120ms ease; }
.dsmx-notes[open] .dsmx-notes-icon { transform: rotate(90deg); }
.dsmx-notes p { margin: 5px 0 0; max-width: 78ch; }
@media (max-width: 760px) {
  .dsmx-root { padding-top: 20px; }
  .dsmx-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsmx-charts { grid-template-columns: minmax(0, 1fr); }
  .dsmx-legend { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsmx-scroll-hint { display: block; }
}
@media (max-width: 420px) {
  .dsmx-scope { width: 100%; }
  .dsmx-scope-button { flex: 1; padding-left: 6px; padding-right: 6px; }
  .dsmx-metric-value { font-size: 21px; }
  .dsmx-summary { gap: 8px; }
}
`

    function totalTokens(tokens) {
      return tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens
        + tokens.outputTokens
    }

    function pricedTokens(tokens) {
      return totalTokens(tokens) - tokens.unpricedTokens
    }

    function formatDuration(ms, t) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const days = Math.floor(total / 86_400)
      const hours = Math.floor((total % 86_400) / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      if (days > 0) return t('duration.days', { days, hours })
      if (hours > 0) return t('duration.hours', { hours, minutes })
      if (minutes > 0) return t('duration.minutes', { minutes, seconds })
      return t('duration.seconds', { seconds })
    }

    function formatMoney(usd, t) {
      if (!Number.isFinite(usd) || usd <= 0) return t('currency.usd', { value: '0.0000' })
      if (usd < 0.0001) return t('currency.lessThan', { value: t('currency.usd', { value: '0.0001' }) })
      const value = usd.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
      return t('currency.usd', { value })
    }

    function formatCount(value) {
      return Number(value).toLocaleString('en-US')
    }

    function emptyTokenBuckets() {
      return {
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        unpricedTokens: 0,
      }
    }

    function addTokenBuckets(left, right) {
      return {
        uncachedInputTokens: left.uncachedInputTokens + right.uncachedInputTokens,
        cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
        cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
        outputTokens: left.outputTokens + right.outputTokens,
        unpricedTokens: left.unpricedTokens + right.unpricedTokens,
      }
    }

    function sumTaskUsage(tasks) {
      let costUsd = 0
      let tokens = emptyTokenBuckets()
      for (const task of tasks) {
        costUsd += task.costUsd
        tokens = addTokenBuckets(tokens, task.tokens)
      }
      return { costUsd, tokens }
    }

    function cacheHitRate(tokens) {
      const inputTokens = tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens
      return inputTokens > 0 ? tokens.cacheReadTokens / inputTokens * 100 : null
    }

    function sortRankedTasks(tasks) {
      return tasks.filter(task => totalTokens(task.tokens) > 0).sort((left, right) =>
        right.costUsd - left.costUsd
        || totalTokens(right.tokens) - totalTokens(left.tokens)
        || left.startTime - right.startTime)
    }

    function defaultMetricSession(choices) {
      let latest = null
      for (const choice of choices) {
        if (choice.origin === 'subagent') continue
        if (latest === null || choice.updatedAt > latest.updatedAt) latest = choice
      }
      return latest?.id ?? choices[0]?.id ?? null
    }

    function padTwo(value) {
      return String(value).padStart(2, '0')
    }

    function dateKeyFor(year, month, day) {
      return year + '-' + padTwo(month) + '-' + padTwo(day)
    }

    function addDaysToDateKey(dateKey, amount) {
      const [year, month, day] = dateKey.split('-').map(Number)
      return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10)
    }

    function localMidnight(year, monthIndex, day, timeZone) {
      const target = Date.UTC(year, monthIndex, day)
      let guess = target
      for (let pass = 0; pass < 4; pass += 1) {
        const next = target - localOffsetMinutes(guess, timeZone) * 60_000
        if (next === guess) break
        guess = next
      }
      return guess
    }

    function localMidnightFromKey(dateKey, timeZone) {
      const [year, month, day] = dateKey.split('-').map(Number)
      return localMidnight(year, month - 1, day, timeZone)
    }

    function localPeriodWindow(scope, now, timeZone) {
      const parts = localDateParts(now, timeZone)
      const [year, month, day] = parts.date.split('-').map(Number)
      if (scope === 'day') {
        return {
          dateKey: parts.date,
          start: localMidnight(year, month - 1, day, timeZone),
          end: localMidnightFromKey(addDaysToDateKey(parts.date, 1), timeZone),
        }
      }
      if (scope === 'week') {
        const offset = (parts.weekday + 6) % 7
        const startDate = addDaysToDateKey(parts.date, -offset)
        return {
          dateKey: parts.date,
          startDate,
          start: localMidnightFromKey(startDate, timeZone),
          end: localMidnightFromKey(addDaysToDateKey(startDate, 7), timeZone),
        }
      }
      return {
        dateKey: parts.date,
        year,
        month,
        start: localMidnight(year, month - 1, 1, timeZone),
        end: localMidnight(year, month, 1, timeZone),
      }
    }

    /**
     * Build the time buckets and totals for one of the view's period scopes.
     * Each task belongs to the bucket containing its start time.
     */
    function buildUsageModel(tasks, scope, now, timeZone, sessionId) {
      const scoped = tasks.filter(task => task !== null && typeof task === 'object'
        && task.tokens !== null && typeof task.tokens === 'object'
        && (scope !== 'session' || task.sessionId === sessionId))
      const window = scope === 'session' ? null : localPeriodWindow(scope, now, timeZone)
      const selected = scoped
        .filter(task => window === null || (task.startTime >= window.start && task.startTime < window.end))
        .filter(task => totalTokens(task.tokens) > 0)
        .sort(scope === 'session'
          ? (left, right) => (left.turn - right.turn) || (left.startTime - right.startTime)
          : (left, right) => left.startTime - right.startTime)

      let buckets
      if (scope === 'session') {
        if (selected.length <= 24) {
          buckets = selected.map(task => ({
            key: 'turn-' + task.turn,
            turn: task.turn,
            endTurn: null,
            turnCount: 1,
            task,
            costUsd: task.costUsd,
            tokens: task.tokens,
            taskCount: 1,
          }))
        } else {
          const groupSize = Math.ceil(selected.length / 24)
          buckets = []
          for (let index = 0; index < selected.length; index += groupSize) {
            const group = selected.slice(index, index + groupSize)
            const usage = sumTaskUsage(group)
            const startTurn = group[0].turn
            const endTurn = group[group.length - 1].turn
            buckets.push({
              key: 'turns-' + startTurn + '-' + endTurn,
              turn: startTurn,
              endTurn,
              turnCount: group.length,
              costUsd: usage.costUsd,
              tokens: usage.tokens,
              taskCount: group.length,
            })
          }
        }
        return { tasks: selected, buckets, totals: sumTaskUsage(selected) }
      }

      if (scope === 'day') {
        buckets = Array.from({ length: 24 }, (_, hour) => ({
          key: 'hour-' + hour,
          hour,
          costUsd: 0,
          tokens: emptyTokenBuckets(),
          taskCount: 0,
        }))
      } else if (scope === 'week') {
        buckets = Array.from({ length: 7 }, (_, index) => {
          const dateKey = addDaysToDateKey(window.startDate, index)
          const parts = localDateParts(localMidnightFromKey(dateKey, timeZone), timeZone)
          return {
            key: dateKey,
            dateKey,
            weekday: parts.weekday,
            day: Number(dateKey.slice(8, 10)),
            costUsd: 0,
            tokens: emptyTokenBuckets(),
            taskCount: 0,
          }
        })
      } else {
        const daysInMonth = new Date(Date.UTC(window.year, window.month, 0)).getUTCDate()
        buckets = Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1
          const dateKey = dateKeyFor(window.year, window.month, day)
          return {
            key: dateKey,
            dateKey,
            day,
            costUsd: 0,
            tokens: emptyTokenBuckets(),
            taskCount: 0,
          }
        })
      }

      const byKey = new Map(buckets.map(bucket => [bucket.key, bucket]))
      for (const task of selected) {
        const parts = localDateParts(task.startTime, timeZone)
        const key = scope === 'day'
          ? 'hour-' + Number(parts.clock.slice(0, 2))
          : parts.date
        const bucket = byKey.get(key)
        if (bucket === undefined) continue
        bucket.costUsd += task.costUsd
        bucket.tokens = addTokenBuckets(bucket.tokens, task.tokens)
        bucket.taskCount += 1
      }
      return { ...window, tasks: selected, buckets, totals: sumTaskUsage(selected) }
    }

    /**
     * Collect per-task usage from every listed session's summary projection.
     * The open session's live projection wins over its list row.
     */
    function collectSessionTasks(sessions, sessionId, currentView) {
      const tasks = []
      const byId = sessions?.byId !== null && typeof sessions?.byId === 'object' ? sessions.byId : {}
      const seen = new Set()
      const live = currentView !== undefined && currentView !== null
        && currentView.version === METRICS_VIEW_VERSION && Array.isArray(currentView.tasks)
        ? currentView
        : undefined
      for (const [id, summary] of Object.entries(byId)) {
        if (summary === null || typeof summary !== 'object') continue
        const view = id === sessionId && live !== undefined
          ? live
          : summary.projectionValues?.[PROJECTION]
        if (view === null || typeof view !== 'object'
          || view.version !== METRICS_VIEW_VERSION || !Array.isArray(view.tasks)) continue
        seen.add(id)
        const sessionTitle = typeof summary.displayTitle === 'string' && summary.displayTitle.length > 0
          ? summary.displayTitle
          : (typeof summary.title === 'string' && summary.title.length > 0 ? summary.title : null)
        for (const task of view.tasks) {
          if (task === null || typeof task !== 'object') continue
          tasks.push({ ...task, sessionId: id, sessionTitle })
        }
      }
      if (live !== undefined && !seen.has(sessionId)) {
        const summary = byId[sessionId]
        const sessionTitle = typeof summary?.displayTitle === 'string' && summary.displayTitle.length > 0
          ? summary.displayTitle
          : (typeof summary?.title === 'string' && summary.title.length > 0 ? summary.title : null)
        for (const task of live.tasks) {
          if (task === null || typeof task !== 'object') continue
          tasks.push({ ...task, sessionId, sessionTitle })
        }
      }
      return tasks
    }

    function formatPercent(rate) {
      if (rate === null || !Number.isFinite(rate)) return '—'
      return rate.toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%'
    }

    function ClockIcon() {
      return h('svg', { className: 'dsm-icon', viewBox: '0 0 16 16', 'aria-hidden': true, focusable: 'false' },
        h('circle', { cx: 8, cy: 8, r: 5.75, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', {
          d: 'M8 4.7V8l2.25 1.35',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.4,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    function ChevronIcon() {
      return h('svg', { className: 'dsm-chevron', viewBox: '0 0 12 12', 'aria-hidden': true, focusable: 'false' },
        h('path', {
          d: 'M3 4.5 6 7.5l3-3',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.35,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    function statRow(key, label, children) {
      return h(React.Fragment, { key },
        h('dt', null, label),
        h('dd', null, children),
      )
    }

    function DeepSeekMetrics(props) {
      const t = props.t
      const view = props.useProjection(PROJECTION)
      const reactId = React.useId()
      const base = 'dsm-' + reactId.replace(/[^\w-]/g, '')
      const anchor = React.useMemo(() => '--' + base + '-metrics', [base])
      const panelId = base + '-panel'
      const rootRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const buttonRef = React.useRef(null)
      const [open, setOpen] = React.useState(false)
      const active = view !== undefined && view.active
      const [now, setNow] = React.useState(() => Date.now())

      React.useEffect(() => {
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), active ? 1000 : 10_000)
        return () => clearInterval(timer)
      }, [active])

      const minute = Math.floor(now / 60_000)
      const peak = React.useMemo(() => isDeepSeekPeak(now), [minute])
      const nextChangeAt = React.useMemo(() => nextPeriodChange(now), [minute])
      const currentOffset = React.useMemo(() => localOffsetLabel(now, LOCAL_TIME_ZONE), [minute])
      const scheduleYear = new Date(now).getFullYear()
      const localSchedules = React.useMemo(
        () => localPeakSchedules(scheduleYear, LOCAL_TIME_ZONE),
        [scheduleYear],
      )

      React.useEffect(() => {
        if (!open) return
        const onOutside = (event) => {
          const target = event.target
          if (!(target instanceof Node)) return
          if (rootRef.current !== null && rootRef.current.contains(target)) return
          if (panelRef.current !== null && panelRef.current.contains(target)) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          setOpen(false)
          const trigger = buttonRef.current
          if (trigger !== null && typeof trigger.focus === 'function') trigger.focus()
        }
        document.addEventListener('pointerdown', onOutside, true)
        document.addEventListener('click', onOutside, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onOutside, true)
          document.removeEventListener('click', onOutside, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      React.useEffect(() => {
        if (!open) return
        if (panelRef.current !== null) panelRef.current.focus({ preventScroll: true })
      }, [open])

      if (view === undefined || view.taskStartTime === null) return null

      const taskEnd = view.active ? Math.max(now, view.taskStartTime) : (view.taskEndTime ?? view.taskStartTime)
      const taskMs = Math.max(0, taskEnd - view.taskStartTime)
      const duration = formatDuration(taskMs, t)
      const remaining = nextChangeAt === null ? null : formatDuration(Math.max(0, nextChangeAt - now), t)
      const peakLabel = peak ? t('period.peak') : t('period.offPeak')
      const timeLabel = view.active
        ? t('task.time.running', { duration })
        : t('task.time.last', { duration })
      let peakLabelFull
      if (remaining !== null) {
        peakLabelFull = peak
          ? t('peak.aria.peak', { remaining })
          : t('peak.aria.offPeak', { remaining })
      } else {
        peakLabelFull = peak ? t('peak.aria.peakNoNext') : t('peak.aria.offPeakNoNext')
      }
      const none = t('value.none')
      const taskHasPriced = pricedTokens(view.taskTokens) > 0
      const sessionHasPriced = pricedTokens(view.sessionTokens) > 0
      const taskMoney = taskHasPriced ? formatMoney(view.taskCostUsd, t) : none
      const sessionMoney = sessionHasPriced ? formatMoney(view.sessionCostUsd, t) : none
      const costLabel = !taskHasPriced && !sessionHasPriced
        ? t('cost.aria.none')
        : t('cost.aria', { task: taskMoney, session: sessionMoney })
      const taskTokenTotal = totalTokens(view.taskTokens)
      const sessionTokenTotal = totalTokens(view.sessionTokens)
      const calendarKnown = holidayCalendarCovers(now)
      const localScheduleLines = localSchedules.length > 0
        ? formatLocalPeakSchedules(localSchedules, t, currentOffset)
        : [t('dialog.peakHours.value')]
      const summaryLabel = t('metrics.aria', {
        time: timeLabel,
        period: peakLabelFull,
        cost: costLabel,
      })
      const nextChangeText = remaining === null
        ? null
        : t('dialog.nextChange.value', {
          period: peak ? t('period.offPeak') : t('period.peak'),
          remaining,
        })
      const dotClass = 'dsm-status-dot ' + (peak ? 'dsm-status-peak' : 'dsm-status-offpeak')
      const taskSummary = [
        h('div', { key: 'time', className: 'dsm-stat-line' },
          h('span', { className: 'dsm-primary' }, duration),
        ),
        h('div', { key: 'numbers', className: 'dsm-stat-line' },
          h('span', null, taskMoney),
          h('span', { className: 'dsm-meta' }, ' · ' + t('dialog.tokens.value', { tokens: formatCount(taskTokenTotal) })),
        ),
        view.taskTokens.unpricedTokens > 0
          ? h('div', { key: 'unpriced', className: 'dsm-meta' }, t('dialog.unpriced.value', {
            tokens: formatCount(view.taskTokens.unpricedTokens),
          }))
          : null,
      ]
      const sessionSummary = [
        h('div', { key: 'cost', className: 'dsm-stat-line' },
          h('span', { className: 'dsm-primary' }, sessionMoney),
        ),
        h('div', { key: 'tokens', className: 'dsm-stat-line' },
          h('span', { className: 'dsm-meta' },
            t('dialog.tokens.value', { tokens: formatCount(sessionTokenTotal) })),
        ),
        view.sessionTokens.unpricedTokens > 0
          ? h('div', { key: 'unpriced', className: 'dsm-meta' }, t('dialog.unpriced.value', {
            tokens: formatCount(view.sessionTokens.unpricedTokens),
          }))
          : null,
      ]
      const pricingSummary = [
        h('div', { key: 'period', className: 'dsm-stat-line' },
          h('span', { className: 'dsm-status-row' },
            h('span', { className: dotClass, 'aria-hidden': true }),
            h('span', { className: 'dsm-primary' },
              t('dialog.nowPeriod', { period: peakLabel })),
          ),
        ),
        nextChangeText === null
          ? null
          : h('div', { key: 'next', className: 'dsm-stat-line' },
            h('span', { className: 'dsm-meta' }, nextChangeText),
          ),
        h('div', { key: 'hours', className: 'dsm-hours' },
          h('div', { className: 'dsm-hours-label' },
            t('dialog.peakHours.local', { zone: LOCAL_TIME_ZONE })),
          localScheduleLines.map((line, index) => h('div', {
            key: index,
            className: 'dsm-hours-line',
          }, line)),
          h('div', { className: 'dsm-hours-line' },
            calendarKnown ? t('dialog.offPeakNote') : t('dialog.offPeakNoteUnknown')),
        ),
      ]

      const panel = !open ? null : ReactDOM.createPortal(h('div', {
        ref: panelRef,
        id: panelId,
        className: 'dsm-panel',
        role: 'dialog',
        'aria-label': t('dialog.title'),
        tabIndex: -1,
        style: { positionAnchor: anchor },
      },
      h('div', { className: 'dsm-panel-head' },
        h('span', { className: 'dsm-panel-title-label' }, h(ClockIcon), t('dialog.title')),
        h('span', { className: 'dsm-state' }, view.active ? t('dialog.running') : t('dialog.finished')),
      ),
      h('dl', { className: 'dsm-stats' },
        statRow('task', t('dialog.task'), taskSummary),
        statRow('session', t('dialog.session'), sessionSummary),
        statRow('pricing', t('dialog.pricing'), pricingSummary),
      ),
      !calendarKnown && h('p', { className: 'dsm-warning' }, t('dialog.calendarUnknown')),
      h('details', { className: 'dsm-notes' },
        h('summary', null,
          h('span', { className: 'dsm-disclosure-icon', 'aria-hidden': true }, '▸'),
          t('dialog.notes')),
        h('p', null, t('dialog.costNote')),
        h('p', null, t('dialog.scopeNote')),
        calendarKnown && h('p', null, t('dialog.calendarNote')),
      ),
      ), document.body)

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, CSS),
        h('span', {
          key: 'group',
          ref: rootRef,
          className: 'dsm-root',
        },
        h('span', { className: 'dsm-anchor', style: { anchorName: anchor } },
          h('button', {
            type: 'button',
            ref: buttonRef,
            className: 'dsm-trigger',
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-controls': panelId,
            'aria-label': summaryLabel,
            title: summaryLabel,
            onClick: () => { setOpen(current => !current) },
          },
          h(ClockIcon),
          h('span', null, duration),
          h('span', { className: 'dsm-sep', 'aria-hidden': true }, '·'),
          h('span', { className: 'dsm-period' },
            h('span', { className: dotClass, 'aria-hidden': true }),
            peakLabel,
          ),
          h('span', { className: 'dsm-sep', 'aria-hidden': true }, '·'),
          h('span', { className: 'dsm-cost-label' },
            h('span', { className: 'dsm-cost-part' },
              h('span', { className: 'dsm-cost-kind' }, t('cost.kind.task')),
              h('span', { className: 'dsm-cost-value' }, taskMoney),
            ),
            h('span', { className: 'dsm-sep', 'aria-hidden': true }, '·'),
            h('span', { className: 'dsm-cost-part' },
              h('span', { className: 'dsm-cost-kind' }, t('cost.kind.session')),
              h('span', { className: 'dsm-cost-value' }, sessionMoney),
            ),
          ),
          h(ChevronIcon),
          ),
        ),
        ),
        panel === null ? null : h(React.Fragment, { key: 'panel' }, panel),
      )
    }

    function formatLocalTimestamp(timestampMs, timeZone, options, locale) {
      return new Intl.DateTimeFormat(locale || 'en-US', { timeZone, ...options }).format(timestampMs)
    }

    function showAxisTick(index, count) {
      if (count <= 8) return true
      const step = Math.ceil(count / 7)
      return index === 0 || index === count - 1 || index % step === 0
    }

    function bucketLabel(bucket, scope, t) {
      if (scope === 'day') return padTwo(bucket.hour)
      if (scope === 'week') return t(WEEKDAY_KEYS[bucket.weekday])
      if (scope === 'month') return String(bucket.day)
      return bucket.endTurn === null
        ? 'T' + bucket.turn
        : t('chart.turnRange', { start: bucket.turn, end: bucket.endTurn })
    }

    function bucketTitle(bucket, scope, timeZone, t, locale) {
      if (scope === 'day') {
        const start = padTwo(bucket.hour) + ':00'
        const end = padTwo((bucket.hour + 1) % 24) + ':00'
        return t('chart.hourRange', { start, end })
      }
      if (scope === 'week' || scope === 'month') {
        return formatLocalTimestamp(localMidnightFromKey(bucket.dateKey, timeZone), timeZone, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }, locale)
      }
      if (bucket.endTurn !== null) {
        return t('chart.turnRangeTitle', {
          start: bucket.turn,
          end: bucket.endTurn,
          count: bucket.turnCount,
        })
      }
      return bucket.task?.prompt
        ? t('chart.taskTitle', { turn: bucket.turn, title: bucket.task.prompt })
        : t('ranking.untitled', { turn: bucket.turn })
    }

    function AxisLabels({ model, scope, t }) {
      const count = model.buckets.length
      return h('div', {
        className: 'dsmx-axis',
        style: { gridTemplateColumns: 'repeat(' + count + ', minmax(0, 1fr))' },
        'aria-hidden': true,
      }, model.buckets.map((bucket, index) => h('span', {
        key: bucket.key,
        className: showAxisTick(index, count) ? undefined : 'dsmx-axis-hidden',
      }, bucketLabel(bucket, scope, t))))
    }

    function MetricCard({ label, value, sub, title }) {
      return h('div', { className: 'dsmx-metric', title },
        h('p', { className: 'dsmx-metric-label' }, label),
        h('p', { className: 'dsmx-metric-value' }, value),
        h('p', { className: 'dsmx-metric-sub' }, sub),
      )
    }

    function CostDataTable({ model, scope, t, timeZone, locale }) {
      const populated = model.buckets.filter(bucket => bucket.taskCount > 0)
      if (populated.length === 0) return null
      return h('details', { className: 'dsmx-chart-data' },
        h('summary', { className: 'dsmx-chart-data-summary' }, t('chart.data.toggle')),
        h('div', {
          className: 'dsmx-chart-data-wrap',
          role: 'region',
          tabIndex: 0,
          'aria-label': t('chart.data.aria'),
        }, h('table', { className: 'dsmx-chart-data-table' },
          h('thead', null, h('tr', null,
            h('th', { scope: 'col' }, t('chart.data.when')),
            h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.cost')),
            h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.cacheHit')),
            h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.tokens')),
          )),
          h('tbody', null, populated.map(bucket => {
            const label = scope === 'session'
              ? bucketLabel(bucket, scope, t)
              : bucketTitle(bucket, scope, timeZone, t, locale)
            return h('tr', { key: bucket.key },
              h('th', { scope: 'row' }, label),
              h('td', { className: 'dsmx-num' }, bucket.costUsd > 0 ? formatMoney(bucket.costUsd, t) : t('value.none')),
              h('td', { className: 'dsmx-num' }, formatPercent(cacheHitRate(bucket.tokens))),
              h('td', { className: 'dsmx-num' }, formatCount(totalTokens(bucket.tokens))),
            )
          })),
        )),
      )
    }

    function CostChart({ model, scope, t, timeZone, locale }) {
      const total = totalTokens(model.totals.tokens)
      const priced = total - model.totals.tokens.unpricedTokens
      const totalText = priced > 0 ? formatMoney(model.totals.costUsd, t) : t('value.none')
      const maxCost = model.buckets.reduce((largest, bucket) => Math.max(largest, bucket.costUsd), 0)
      const count = model.buckets.length
      return h('section', { className: 'dsmx-card', 'aria-label': t('chart.cost.title') },
        h('div', { className: 'dsmx-card-head' },
          h('div', { className: 'dsmx-card-heading' },
            h('h3', { className: 'dsmx-card-title' }, t('chart.cost.title')),
            h('p', { className: 'dsmx-card-sub' }, t('chart.cost.sub.' + scope)),
          ),
          h('span', { className: 'dsmx-card-total' }, totalText),
        ),
        maxCost === 0
          ? h('p', { className: 'dsmx-empty' }, t('chart.cost.empty'))
          : h(React.Fragment, null,
            h('div', {
              className: 'dsmx-costplot',
              role: 'img',
              'aria-label': t('chart.cost.aria', { total: totalText }),
              style: { gridTemplateColumns: 'repeat(' + count + ', minmax(0, 1fr))' },
            }, model.buckets.map(bucket => {
              const height = bucket.costUsd > 0
                ? Math.max(bucket.costUsd / maxCost * 100, 2)
                : 0
              return h('div', {
                key: bucket.key,
                className: 'dsmx-costslot',
                title: t('chart.bucketTitle', {
                  when: bucketTitle(bucket, scope, timeZone, t, locale),
                  cost: formatMoney(bucket.costUsd, t),
                  tokens: formatCount(totalTokens(bucket.tokens)),
                }),
              }, h('div', {
                className: 'dsmx-costbar',
                style: { height: height + '%' },
              }))
            })),
            h(AxisLabels, { model, scope, t }),
            h(CostDataTable, { model, scope, t, timeZone, locale }),
          ),
      )
    }

    function CacheHitChart({ model, scope, t, timeZone, locale }) {
      const total = totalTokens(model.totals.tokens)
      const overallRate = cacheHitRate(model.totals.tokens)
      const count = model.buckets.length
      const width = 400
      const height = 140
      const left = 30
      const right = 6
      const top = 12
      const bottom = 10
      const plotWidth = width - left - right
      const plotHeight = height - top - bottom
      const points = []
      model.buckets.forEach((bucket, index) => {
        const rate = cacheHitRate(bucket.tokens)
        if (rate === null) return
        points.push({
          bucket,
          index,
          rate,
          x: count <= 1 ? left + plotWidth / 2 : left + index * plotWidth / (count - 1),
          y: top + (1 - rate / 100) * plotHeight,
        })
      })
      const segments = []
      let segment = []
      for (const point of points) {
        if (segment.length > 0 && point.index !== segment[segment.length - 1].index + 1) {
          if (segment.length > 1) segments.push(segment)
          segment = []
        }
        segment.push(point)
      }
      if (segment.length > 1) segments.push(segment)
      return h('section', { className: 'dsmx-card', 'aria-label': t('chart.hit.title') },
        h('div', { className: 'dsmx-card-head' },
          h('div', { className: 'dsmx-card-heading' },
            h('h3', { className: 'dsmx-card-title' }, t('chart.hit.title')),
            h('p', { className: 'dsmx-card-sub' }, t('chart.hit.sub')),
          ),
          h('span', { className: 'dsmx-card-total' }, formatPercent(overallRate)),
        ),
        total === 0 || points.length === 0
          ? h('p', { className: 'dsmx-empty' }, t('chart.hit.empty'))
          : h(React.Fragment, null,
            h('svg', {
              className: 'dsmx-hitplot',
              viewBox: '0 0 400 140',
              role: 'img',
              'aria-label': t('chart.hit.aria', { rate: formatPercent(overallRate) }),
            },
            [100, 50, 0].map(value => {
              const y = top + (1 - value / 100) * plotHeight
              return h(React.Fragment, { key: value },
                h('line', {
                  className: 'dsmx-hit-grid',
                  x1: left,
                  x2: width - right,
                  y1: y,
                  y2: y,
                }),
                h('text', {
                  x: left - 6,
                  y,
                  textAnchor: 'end',
                  dominantBaseline: 'middle',
                }, value + '%'),
              )
            }),
            segments.map((run, index) => h('polyline', {
                key: 'run-' + index,
                className: 'dsmx-hit-line',
                points: run.map(point => point.x + ',' + point.y).join(' '),
              })),
            points.map(point => h('circle', {
              key: point.bucket.key,
              className: 'dsmx-hit-dot',
              cx: point.x,
              cy: point.y,
              r: 3,
            }, h('title', null, t('chart.hit.pointTitle', {
              when: bucketTitle(point.bucket, scope, timeZone, t, locale),
              rate: formatPercent(point.rate),
            })))),
            ),
            h(AxisLabels, { model, scope, t }),
          ),
      )
    }

    function TokenMixChart({ model, t }) {
      const tokens = model.totals.tokens
      const total = totalTokens(tokens)
      const parts = [
        { key: 'cacheRead', label: t('token.cacheRead'), value: tokens.cacheReadTokens, color: 'var(--dsw-alias-state-success-primary)' },
        { key: 'uncachedInput', label: t('token.uncachedInput'), value: tokens.uncachedInputTokens, color: 'var(--dsw-alias-brand-primary)' },
        { key: 'cacheWrite', label: t('token.cacheWrite'), value: tokens.cacheWriteTokens, color: 'var(--dsw-alias-state-warn-primary)' },
        { key: 'output', label: t('token.output'), value: tokens.outputTokens, color: 'var(--dsw-alias-label-tertiary)' },
      ]
      return h('section', { className: 'dsmx-card', 'aria-label': t('chart.tokenMix.title') },
        h('div', { className: 'dsmx-card-head' },
          h('div', { className: 'dsmx-card-heading' },
            h('h3', { className: 'dsmx-card-title' }, t('chart.tokenMix.title')),
            h('p', { className: 'dsmx-card-sub' }, t('chart.tokenMix.sub')),
          ),
          h('span', { className: 'dsmx-card-total' }, t('chart.tokenMix.total', { tokens: formatCount(total) })),
        ),
        total === 0
          ? h('p', { className: 'dsmx-empty' }, t('chart.tokenMix.empty'))
          : h(React.Fragment, null,
            h('div', {
              className: 'dsmx-mix',
              role: 'img',
              'aria-label': t('chart.tokenMix.aria', {
                cacheRead: formatCount(tokens.cacheReadTokens),
                uncachedInput: formatCount(tokens.uncachedInputTokens),
                cacheWrite: formatCount(tokens.cacheWriteTokens),
                output: formatCount(tokens.outputTokens),
              }),
            }, parts.filter(part => part.value > 0).map(part => h('div', {
              key: part.key,
              className: 'dsmx-mix-seg',
              title: part.label + ' · ' + formatCount(part.value),
              style: {
                width: (part.value / total * 100) + '%',
                background: part.color,
              },
            }))),
            h('div', { className: 'dsmx-legend' }, parts.map(part => h('div', {
              key: part.key,
              className: 'dsmx-legend-item',
            },
            h('div', { className: 'dsmx-legend-top' },
              h('span', { className: 'dsmx-dot', style: { background: part.color }, 'aria-hidden': true }),
              h('span', { className: 'dsmx-legend-label' }, part.label),
            ),
            h('div', { className: 'dsmx-legend-value' },
              formatCount(part.value),
              h('span', { className: 'dsmx-legend-share' },
                ' · ' + formatPercent(total > 0 ? part.value / total * 100 : null)),
            ),
            ))),
          ),
      )
    }

    function TaskRanking({ model, scope, t, sessionId, timeZone, locale }) {
      const [showAll, setShowAll] = React.useState(false)
      const ranked = React.useMemo(() => sortRankedTasks(model.tasks), [model.tasks])
      const limit = 8
      const visible = showAll ? ranked : ranked.slice(0, limit)
      return h('section', {
        className: 'dsmx-card dsmx-ranking-card',
        'aria-label': t('ranking.title'),
      },
      h('div', { className: 'dsmx-card-head dsmx-ranking-head' },
        h('div', { className: 'dsmx-card-heading' },
          h('h3', { className: 'dsmx-card-title' }, t('ranking.title')),
          h('p', { className: 'dsmx-card-sub' }, t(
            ranked.length === 1 ? 'ranking.subtitle.one' : 'ranking.subtitle.other',
            { count: formatCount(ranked.length) },
          )),
        ),
      ),
      ranked.length === 0
        ? h('p', { className: 'dsmx-empty' }, t('ranking.empty'))
        : h(React.Fragment, null,
          h('p', { className: 'dsmx-scroll-hint' }, t('ranking.scrollHint')),
          h('div', {
            className: 'dsmx-table-wrap',
            role: 'region',
            tabIndex: 0,
            'aria-label': t('ranking.scrollAria'),
          },
            h('table', { className: 'dsmx-table', 'aria-label': t('ranking.tableAria') },
              h('colgroup', null,
                h('col', { style: { width: '48px' } }),
                h('col'),
                h('col', { style: { width: '106px' } }),
                h('col', { style: { width: '124px' } }),
                h('col', { style: { width: '148px' } }),
              ),
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, '#'),
                h('th', { scope: 'col' }, t('ranking.col.task')),
                h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.cost')),
                h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.cacheHit')),
                h('th', { scope: 'col', className: 'dsmx-num' }, t('ranking.col.tokens')),
              )),
              h('tbody', null, visible.map((task, index) => {
                const prompt = typeof task.prompt === 'string' && task.prompt.trim().length > 0
                  ? task.prompt
                  : t('ranking.untitled', { turn: task.turn })
                const sessionTitle = task.sessionTitle
                  || (task.sessionId === sessionId ? t('ranking.thisSession') : t('ranking.untitledSession'))
                const timestamp = formatLocalTimestamp(task.startTime, timeZone, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hourCycle: 'h23',
                }, locale)
                const meta = scope === 'session'
                  ? timestamp
                  : t('ranking.taskMeta', { session: sessionTitle, time: timestamp })
                const tokens = task.tokens
                const total = totalTokens(tokens)
                const priced = total - tokens.unpricedTokens
                const input = tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens
                return h('tr', { key: task.sessionId + ':' + task.turn },
                  h('td', null, h('span', { className: 'dsmx-ranknum' }, index + 1)),
                  h('th', { scope: 'row' },
                    h('div', { className: 'dsmx-task-title', title: prompt }, prompt),
                    h('div', { className: 'dsmx-task-meta', title: meta }, meta),
                  ),
                  h('td', { className: 'dsmx-num' },
                    h('span', { className: 'dsmx-num-primary' }, priced > 0 ? formatMoney(task.costUsd, t) : t('value.none')),
                    tokens.unpricedTokens > 0
                      ? h('span', { className: 'dsmx-num-secondary' }, t('ranking.unpriced', {
                        tokens: formatCount(tokens.unpricedTokens),
                      }))
                      : null,
                  ),
                  h('td', { className: 'dsmx-num' },
                    h('span', { className: 'dsmx-num-primary' }, formatPercent(cacheHitRate(tokens))),
                    h('span', { className: 'dsmx-num-secondary' }, t('ranking.cachedReads', {
                      tokens: formatCount(tokens.cacheReadTokens),
                    })),
                  ),
                  h('td', { className: 'dsmx-num' },
                    h('span', { className: 'dsmx-num-primary' }, formatCount(total)),
                    h('span', { className: 'dsmx-num-secondary' }, t('ranking.tokenSplit', {
                      input: formatCount(input),
                      output: formatCount(tokens.outputTokens),
                    })),
                  ),
                )
              })),
            ),
          ),
          ranked.length > limit
            ? h('div', { className: 'dsmx-more' }, h('button', {
              type: 'button',
              className: 'dsmx-more-button',
              'aria-expanded': showAll,
              onClick: () => { setShowAll(current => !current) },
            }, showAll ? t('ranking.showLess', { shown: limit }) : t('ranking.showAll', { count: ranked.length })))
            : null,
        ),
      )
    }

    function MetricsView(props) {
      const { t, useSessions, fetchProjection } = props
      const getLocaleId = props.getLocaleId ?? (() => 'en-US')
      const subscribeLocale = props.subscribeLocale ?? (() => () => {})
      const activeLocale = React.useSyncExternalStore(subscribeLocale, getLocaleId, getLocaleId)
      const dateLocale = activeLocale === 'zh' ? 'zh-CN' : (activeLocale || 'en-US')
      const sessions = useSessions(state => state)
      const [scope, setScope] = React.useState('day')
      const [selectedSessionId, setSelectedSessionId] = React.useState(null)
      const [now, setNow] = React.useState(() => Date.now())
      const [supplemental, setSupplemental] = React.useState({})
      const [loadAttempt, setLoadAttempt] = React.useState(0)
      const [updatedAt, setUpdatedAt] = React.useState(null)
      const supplementalRef = React.useRef(supplemental)
      supplementalRef.current = supplemental

      React.useEffect(() => {
        const timer = setInterval(() => { setNow(Date.now()) }, 30_000)
        return () => { clearInterval(timer) }
      }, [])

      const sessionChoices = React.useMemo(() => {
        const ids = Array.isArray(sessions?.ids) ? sessions.ids : Object.keys(sessions?.byId ?? {})
        return ids.flatMap(id => {
          const summary = sessions?.byId?.[id]
          if (summary === undefined) return []
          return [{
            id,
            title: summary.displayTitle || summary.title || id,
            origin: summary.origin,
            updatedAt: summary.updatedAt ?? 0,
          }]
        })
      }, [sessions])
      const defaultSessionId = React.useMemo(() => {
        return defaultMetricSession(sessionChoices)
      }, [sessionChoices])
      React.useEffect(() => {
        if (selectedSessionId === null) {
          if (defaultSessionId !== null) setSelectedSessionId(defaultSessionId)
        } else if (sessions?.byId?.[selectedSessionId] === undefined) {
          setSelectedSessionId(null)
        }
      }, [selectedSessionId, defaultSessionId, sessions])
      const activeSessionId = selectedSessionId !== null && sessions?.byId?.[selectedSessionId] !== undefined
        ? selectedSessionId
        : defaultSessionId

      const missingKey = React.useMemo(() => {
        return Object.keys(sessions?.byId ?? {}).join('|')
      }, [sessions])
      const missingIds = missingKey === '' ? [] : missingKey.split('|')

      React.useEffect(() => {
        if (missingKey === '' || typeof fetchProjection !== 'function') return
        const ids = missingKey.split('|')
          .filter(id => supplementalRef.current[id]?.status !== 'ready')
        if (ids.length === 0) return
        const controller = new AbortController()
        let live = true
        setSupplemental(current => {
          const next = { ...current }
          for (const id of ids) next[id] = { status: 'loading' }
          return next
        })
        for (const id of ids) {
          Promise.resolve(fetchProjection(id, controller.signal)).then(result => {
            if (!live) return
            setSupplemental(current => ({
              ...current,
              [id]: result?.view?.version === METRICS_VIEW_VERSION && Array.isArray(result.view.tasks)
                ? { status: 'ready', view: result.view }
                : { status: 'error' },
            }))
          }).catch(() => {
            if (live) setSupplemental(current => ({ ...current, [id]: { status: 'error' } }))
          })
        }
        return () => {
          live = false
          controller.abort()
        }
      }, [missingKey, loadAttempt])

      const taskSessions = React.useMemo(() => {
        if (missingIds.length === 0) return sessions
        let changed = false
        const byId = { ...(sessions?.byId ?? {}) }
        for (const id of missingIds) {
          const entry = supplemental[id]
          if (entry?.status !== 'ready' || entry.view?.version !== METRICS_VIEW_VERSION
            || !Array.isArray(entry.view?.tasks)) continue
          const summary = byId[id]
          if (summary === undefined) continue
          byId[id] = {
            ...summary,
            projectionValues: { ...(summary.projectionValues ?? {}), [PROJECTION]: entry.view },
          }
          changed = true
        }
        return changed ? { ...sessions, byId } : sessions
      }, [sessions, supplemental, missingKey])

      const allTasks = React.useMemo(
        () => collectSessionTasks(taskSessions, activeSessionId),
        [taskSessions, activeSessionId],
      )
      const model = React.useMemo(
        () => buildUsageModel(allTasks, scope, now, LOCAL_TIME_ZONE, activeSessionId),
        [allTasks, scope, now, activeSessionId],
      )
      const tokens = model.totals.tokens
      const total = totalTokens(tokens)
      const priced = total - tokens.unpricedTokens
      const sessionSummary = sessions?.byId?.[activeSessionId]
      const sessionTitle = sessionSummary?.displayTitle || sessionSummary?.title || t('ranking.untitledSession')
      const sessionCount = new Set(model.tasks.map(task => task.sessionId)).size
      const loading = sessions?.phase === 'pending'
        || missingIds.some(id => supplemental[id] === undefined || supplemental[id].status === 'loading')
      const failedCount = missingIds
        .filter(id => supplemental[id]?.status === 'error').length
      const loadingSettled = missingIds
        .filter(id => supplemental[id]?.status === 'ready' || supplemental[id]?.status === 'error').length
      const loadingText = missingIds.length === 0
        ? t('view.loading')
        : t('view.loadingProgress', {
          loaded: formatCount(loadingSettled),
          total: formatCount(missingIds.length),
        })

      React.useEffect(() => {
        if (!loading) setUpdatedAt(Date.now())
      }, [loading])

      const retryFailed = () => {
        setUpdatedAt(null)
        setSupplemental(current => {
          const next = { ...current }
          for (const id of missingIds) {
            if (next[id]?.status === 'error') delete next[id]
          }
          return next
        })
        setLoadAttempt(current => current + 1)
      }
      const refreshUsage = () => {
        setUpdatedAt(null)
        setSupplemental({})
        setLoadAttempt(current => current + 1)
      }

      let caption
      if (scope === 'day') {
        caption = t('period.day.caption', {
          date: formatLocalTimestamp(now, LOCAL_TIME_ZONE, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }, dateLocale),
        })
      } else if (scope === 'week') {
        caption = t('period.week.caption', {
          range: formatLocalTimestamp(model.start, LOCAL_TIME_ZONE, { month: 'short', day: 'numeric' }, dateLocale)
            + ' – '
            + formatLocalTimestamp(model.end - 1, LOCAL_TIME_ZONE, { month: 'short', day: 'numeric', year: 'numeric' }, dateLocale),
        })
      } else if (scope === 'month') {
        caption = t('period.month.caption', {
          month: formatLocalTimestamp(model.start, LOCAL_TIME_ZONE, { month: 'long', year: 'numeric' }, dateLocale),
        })
      } else if (sessionChoices.length === 0) {
        caption = t('period.session.empty')
      } else {
        caption = t('period.session.caption', { title: sessionTitle })
      }

      const tasksScopeLabel = scope === 'session'
        ? t('metric.tasks.sub.session')
        : (sessionCount === 1
          ? t('metric.tasks.sub.one', { sessions: formatCount(sessionCount) })
          : t('metric.tasks.sub.other', { sessions: formatCount(sessionCount) }))
      const tasksSub = tasksScopeLabel + ' · ' + t('metric.tasks.turnNote')
      const inputTokens = tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens
      const inputSummary = h(React.Fragment, null,
        t('metric.tokens.sub', {
          input: formatCount(inputTokens),
          output: formatCount(tokens.outputTokens),
        }),
        tokens.unpricedTokens > 0
          ? ' · ' + t('metric.unpriced', { tokens: formatCount(tokens.unpricedTokens) })
          : '',
      )
      const cacheSub = cacheHitRate(tokens) === null
        ? t('metric.cacheHit.sub.empty')
        : t('metric.cacheHit.sub', { tokens: formatCount(tokens.cacheReadTokens) })
      const updatedLabel = updatedAt === null
        ? null
        : t('view.updatedAt', {
          time: formatLocalTimestamp(updatedAt, LOCAL_TIME_ZONE, {
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          }, dateLocale),
        })
      const scopes = [
        ['day', 'scope.day'],
        ['week', 'scope.week'],
        ['month', 'scope.month'],
        ['session', 'scope.session'],
      ]

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, VIEW_CSS),
        h('div', { key: 'page', className: 'dsmx-page' },
        h('div', { key: 'view', className: 'dsmx-root', 'aria-busy': loading },
          h('header', { className: 'dsmx-header' },
            h('div', { className: 'dsmx-heading' },
              h('h1', null, t('view.title')),
              h('p', { className: 'dsmx-subtitle' }, t('view.subtitle')),
            ),
            h('div', { className: 'dsmx-header-actions' },
              h('div', { className: 'dsmx-scope', role: 'group', 'aria-label': t('scope.aria') },
                scopes.map(([id, key]) => h('button', {
                  key: id,
                  type: 'button',
                  className: 'dsmx-scope-button',
                  'aria-pressed': scope === id,
                  onClick: () => { setScope(id) },
                }, t(key))),
              ),
              h('button', {
                type: 'button',
                className: 'dsmx-refresh',
                disabled: loading,
                onClick: refreshUsage,
              }, t('view.refresh')),
            ),
          ),
          scope === 'session' && sessionChoices.length > 0
            ? h('label', { className: 'dsmx-session-picker' },
              h('span', { className: 'dsmx-session-picker-label' }, t('scope.sessionPicker')),
              h('select', {
                value: activeSessionId ?? '',
                onChange: (event) => {
                  setSelectedSessionId(event.currentTarget.value || null)
                },
              }, sessionChoices.map(choice => h('option', {
                key: choice.id,
                value: choice.id,
                title: choice.title,
              }, t(choice.origin === 'subagent' ? 'scope.sessionOption.subagent' : 'scope.sessionOption.topLevel', {
                title: choice.title,
                time: choice.updatedAt > 0
                  ? formatLocalTimestamp(choice.updatedAt, LOCAL_TIME_ZONE, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hourCycle: 'h23',
                  }, dateLocale)
                  : t('value.none'),
              })))),
            )
            : null,
          loading
            ? h('div', {
              className: 'dsmx-loading-card',
              role: 'status',
              'aria-live': 'polite',
            },
            h('span', { className: 'dsmx-spinner', 'aria-hidden': true }),
            h('span', null, loadingText),
            )
            : sessionChoices.length === 0
              ? h('div', { className: 'dsmx-empty-state', role: 'status' },
                h('p', { className: 'dsmx-empty-state-title' }, t('view.noSessionsTitle')),
                h('p', { className: 'dsmx-empty-state-hint' }, t('view.noSessionsHint')),
                )
              : h(React.Fragment, null,
              failedCount > 0
                ? h('p', { className: 'dsmx-warning-row', role: 'status' },
                  t(failedCount === 1 ? 'view.loadError.one' : 'view.loadError.other', {
                    count: failedCount,
                  }),
                  ' ',
                  h('button', {
                    type: 'button',
                    className: 'dsmx-inline-button',
                    onClick: retryFailed,
                  }, t('view.retry')),
                )
                : null,
              h('div', { className: 'dsmx-period-row' },
                h('p', { className: 'dsmx-period-caption' }, caption),
                h('div', { className: 'dsmx-period-meta' },
                  updatedLabel === null
                    ? null
                    : h('p', { className: 'dsmx-period-zone' }, updatedLabel),
                  h('p', { className: 'dsmx-period-zone' }, t('period.timezone', { zone: LOCAL_TIME_ZONE })),
                ),
              ),
              h('div', { className: 'dsmx-summary' },
                h(MetricCard, {
                  label: t('metric.cost'),
                  value: priced > 0 ? formatMoney(model.totals.costUsd, t) : t('value.none'),
                  sub: t('metric.cost.sub'),
                }),
                h(MetricCard, {
                  label: t('metric.tokens'),
                  value: formatCount(total),
                  sub: inputSummary,
                }),
                h(MetricCard, {
                  label: t('metric.cacheHit'),
                  value: formatPercent(cacheHitRate(tokens)),
                  sub: cacheSub,
                }),
                h(MetricCard, {
                  label: t('metric.tasks'),
                  value: formatCount(model.tasks.length),
                  sub: tasksSub,
                }),
              ),
              h('div', { className: 'dsmx-charts' },
                h(CostChart, { model, scope, t, timeZone: LOCAL_TIME_ZONE, locale: dateLocale }),
                h(CacheHitChart, { model, scope, t, timeZone: LOCAL_TIME_ZONE, locale: dateLocale }),
              ),
              h(TokenMixChart, { model, t }),
              h(TaskRanking, {
                key: scope + ':' + (activeSessionId ?? ''),
                model,
                scope,
                t,
                sessionId: activeSessionId,
                timeZone: LOCAL_TIME_ZONE,
                locale: dateLocale,
              }),
              h('details', { className: 'dsmx-notes' },
                h('summary', null,
                  h('span', { className: 'dsmx-notes-icon', 'aria-hidden': true }, '▸'),
                  t('notes.summary'),
                ),
                h('p', null, t('notes.cost')),
                h('p', null, t('notes.scope')),
                h('p', null, t('notes.cache')),
                h('p', null, t('notes.time', { zone: LOCAL_TIME_ZONE })),
                h('p', null, t('notes.unpriced')),
                h('p', null, holidayCalendarCovers(now) ? t('dialog.calendarNote') : t('dialog.calendarUnknown')),
              ),
            ),
        ),
        ),
      )
    }

    const OPTIONS_CSS = `
.dsmo-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 12px;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.45;
}
.dsmo-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1);
}
.dsmo-copy { min-width: 0; }
.dsmo-title {
  display: block;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}
.dsmo-description {
  max-width: 66ch;
  margin: 4px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.dsmo-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  margin: 2px 0 0;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l2);
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  transition: background-color 120ms ease;
}
.dsmo-switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  transition: transform 120ms ease;
}
.dsmo-switch:checked { background: var(--dsw-alias-brand-primary); }
.dsmo-switch:checked::after { transform: translateX(16px); }
.dsmo-switch:disabled { cursor: default; opacity: 0.55; }
.dsmo-switch:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsmo-status {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 1.4;
}
@media (prefers-reduced-motion: reduce) {
  .dsmo-switch, .dsmo-switch::after { transition: none; }
}
`

    function MetricsSidebarIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', {
        d: 'M3.5 19.5h17',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        opacity: 0.45,
      }),
      h('path', {
        d: 'M6.5 19v-5.5M12 19V9M17.5 19V5',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
      }),
      )
    }

    function MetricsOptionsView(props) {
      const { t, view, form } = props
      if (view === 'summary') return t('options.summary')
      const fieldId = React.useId()
      const descriptionId = React.useId()
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [pending, setPending] = React.useState(null)
      const snapshot = form?.state
      const status = snapshot?.status ?? (form === undefined ? 'unavailable' : 'loading')
      const ready = status === 'ready'
      const enabled = pending === null ? snapshot?.value?.sidebarShortcut !== false : pending

      React.useEffect(() => {
        if (pending !== null && snapshot?.value?.sidebarShortcut === pending) setPending(null)
      }, [pending, snapshot?.value?.sidebarShortcut])

      const setShortcut = async (event) => {
        if (form === undefined || busy) return
        const next = event.currentTarget.checked
        setPending(next)
        setBusy(true)
        setNotice(null)
        try {
          const accepted = await form.mutate(
            [{ op: 'set', path: ['sidebarShortcut'], value: next }],
            snapshot?.revision,
          )
          if (accepted) {
            setNotice('options.saved')
          } else {
            setPending(null)
            setNotice('options.saveFailed')
          }
        } catch {
          setPending(null)
          setNotice('options.saveFailed')
        } finally {
          setBusy(false)
        }
      }

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, OPTIONS_CSS),
        h('div', { key: 'options', className: 'dsmo-options' },
          h('div', { className: 'dsmo-row' },
            h('div', { className: 'dsmo-copy' },
              ready
                ? h('label', { className: 'dsmo-title', htmlFor: fieldId }, t('options.sidebarShortcut'))
                : h('span', { className: 'dsmo-title' }, t('options.sidebarShortcut')),
              h('p', { id: descriptionId, className: 'dsmo-description' },
                t('options.sidebarShortcutDesc')),
            ),
            ready
              ? h('input', {
                id: fieldId,
                className: 'dsmo-switch',
                type: 'checkbox',
                role: 'switch',
                checked: enabled,
                disabled: busy || snapshot?.writable === false,
                'aria-describedby': descriptionId,
                'aria-busy': busy,
                onChange: setShortcut,
              })
              : null,
          ),
          !ready
            ? h('p', { className: 'dsmo-status', role: 'status' },
              t(status === 'loading' ? 'options.loading' : 'options.unavailable'))
            : h(React.Fragment, null,
              busy ? h('p', { className: 'dsmo-status', role: 'status' }, t('options.saving')) : null,
              notice === null
                ? null
                : h('p', { className: 'dsmo-status', role: 'status' }, t(notice)),
              snapshot?.writable === false && !busy
                ? h('p', { className: 'dsmo-status', role: 'status' }, t('options.readOnly'))
                : null,
            ),
        ),
      )
    }

    const EN = {
      'dialog.title': 'DeepSeek metrics',
      'dialog.task': 'Task',
      'dialog.session': 'Session',
      'dialog.pricing': 'Pricing',
      'dialog.running': 'Running',
      'dialog.finished': 'Ended',
      'dialog.tokens.value': '{tokens} tokens',
      'dialog.unpriced.value': '{tokens} unpriced',
      'dialog.nextChange.value': '{period} in {remaining}',
      'dialog.peakHours.value': 'Mon–Fri, 09:00–12:00 and 14:00–18:00 Beijing time',
      'dialog.peakHours.local': 'Peak hours · {zone}',
      'dialog.peakHours.group': '{days} {times}',
      'dialog.peakRange': '{start}–{end}',
      'dialog.nextDaySuffix': ' (+1 day)',
      'dialog.peakHours.variant': '{schedule} ({offset}{current})',
      'dialog.peakHours.currentSuffix': ' · now',
      'dialog.offPeakNote': 'Off-peak: all other times, including weekends and Chinese public holidays.',
      'dialog.offPeakNoteUnknown': 'Off-peak: all other times, including weekends; Chinese holidays after 2027 are not covered by this calendar.',
      'dialog.nowPeriod': '{period} now',
      'dialog.notes': 'Estimate details',
      'dialog.costNote': "Estimated from DeepSeek's published USD list prices. Each request is priced at its start time.",
      'dialog.scopeNote': 'Covers DeepSeek model requests in this session only; title generation, web-search helpers and subagent sessions are excluded. Unrecognised models are counted but not priced.',
      'dialog.calendarNote': 'Holiday calendar covers 2026–2027.',
      'dialog.calendarUnknown': 'Holiday calendar ends in 2027; later Chinese holidays are not included in this estimate.',
      'cost.aria': 'Task cost {task}, session cost {session}. Estimated.',
      'cost.aria.none': 'No priced DeepSeek tokens yet.',
      'cost.kind.task': 'task',
      'cost.kind.session': 'session',
      'metrics.aria': 'DeepSeek metrics. {time}. {period}. {cost}',
      'task.time.running': 'Task time, running: {duration}',
      'task.time.last': 'Last task time: {duration}',
      'peak.aria.peak': 'DeepSeek API peak pricing; off-peak in {remaining}',
      'peak.aria.offPeak': 'DeepSeek API off-peak pricing; peak in {remaining}',
      'peak.aria.peakNoNext': 'DeepSeek API peak pricing',
      'peak.aria.offPeakNoNext': 'DeepSeek API off-peak pricing',
      'period.peak': 'Peak',
      'period.offPeak': 'Off-peak',
      'value.none': '—',
      'duration.days': '{days}d {hours}h',
      'duration.hours': '{hours}h {minutes}m',
      'duration.minutes': '{minutes}m {seconds}s',
      'duration.seconds': '{seconds}s',
      'currency.usd': '${value}',
      'currency.lessThan': '<{value}',
      'weekday.sun': 'Sun',
      'weekday.mon': 'Mon',
      'weekday.tue': 'Tue',
      'weekday.wed': 'Wed',
      'weekday.thu': 'Thu',
      'weekday.fri': 'Fri',
      'weekday.sat': 'Sat',
      'weekday.range': '{start}–{end}',
      'weekday.every': 'Every day',
      'list.separator': ', ',
      'view.metrics': 'Metrics',
      'view.title': 'DeepSeek metrics',
      'view.subtitle': 'Estimated DeepSeek usage across your DSH sessions, with cached-token efficiency and task costs.',
      'view.loading': 'Loading usage from your DSH sessions…',
      'view.loadingProgress': 'Loading usage from DSH sessions… {loaded} of {total} sessions',
      'view.refresh': 'Refresh',
      'view.updatedAt': 'Updated {time}',
      'view.noSessionsTitle': 'No DSH sessions yet',
      'view.noSessionsHint': 'Start a conversation, then come back here to see usage and cost metrics.',
      'view.loadError.one': 'Could not load usage for {count} session; totals may be incomplete.',
      'view.loadError.other': 'Could not load usage for {count} sessions; totals may be incomplete.',
      'view.retry': 'Retry',
      'scope.aria': 'Metrics period',
      'scope.day': 'Daily',
      'scope.week': 'Weekly',
      'scope.month': 'Monthly',
      'scope.session': 'DSH session',
      'scope.sessionPicker': 'Session to inspect',
      'scope.sessionOption.topLevel': '{title} · {time}',
      'scope.sessionOption.subagent': '{title} · Subagent · {time}',
      'period.day.caption': 'Daily · {date}',
      'period.week.caption': 'Weekly · {range}',
      'period.month.caption': 'Monthly · {month}',
      'period.session.caption': 'DSH session · {title}',
      'period.session.empty': 'DSH session · no sessions yet',
      'period.timezone': 'Local time · {zone}',
      'metric.cost': 'Estimated cost',
      'metric.cost.sub': 'DeepSeek list prices',
      'metric.tokens': 'Total tokens',
      'metric.tokens.sub': '{input} in · {output} out',
      'metric.unpriced': '{tokens} unpriced',
      'metric.cacheHit': 'Cache hit',
      'metric.cacheHit.sub': '{tokens} cached reads',
      'metric.cacheHit.sub.empty': 'No input tokens yet',
      'metric.tasks': 'Tasks',
      'metric.tasks.sub.session': 'In selected session',
      'metric.tasks.sub.one': 'In {sessions} session',
      'metric.tasks.sub.other': 'In {sessions} sessions',
      'metric.tasks.turnNote': 'one task per turn',
      'chart.cost.title': 'Cost over time',
      'chart.cost.sub.day': 'Local hour',
      'chart.cost.sub.week': 'Local day',
      'chart.cost.sub.month': 'Local day',
      'chart.cost.sub.session': 'Conversation order',
      'chart.cost.empty': 'No priced cost in this period yet.',
      'chart.cost.aria': 'Estimated cost over time, {total} total.',
      'chart.hourRange': '{start}–{end}',
      'chart.taskTitle': 'Turn {turn} · {title}',
      'chart.turnRange': 'T{start}–{end}',
      'chart.turnRangeTitle': 'Turns {start}–{end} · {count} tasks',
      'chart.bucketTitle': '{when} · {cost} · {tokens} tokens',
      'chart.hit.title': 'Cache hit rate',
      'chart.hit.sub': 'Cached input ÷ all input tokens',
      'chart.hit.empty': 'No input token usage in this period yet.',
      'chart.hit.aria': 'Cache hit rate over time. {rate} overall.',
      'chart.hit.pointTitle': '{when} · {rate} cache hit',
      'chart.data.toggle': 'View data table',
      'chart.data.when': 'When',
      'chart.data.aria': 'Per-period cost, cache hit, and token data for the cost chart',
      'chart.tokenMix.title': 'Token mix',
      'chart.tokenMix.sub': 'Share of all tokens',
      'chart.tokenMix.total': '{tokens} tokens',
      'chart.tokenMix.empty': 'No token usage in this period yet.',
      'chart.tokenMix.aria': 'Token mix: {cacheRead} cache reads, {uncachedInput} uncached input, {cacheWrite} cache writes, and {output} output tokens.',
      'token.cacheRead': 'Cache read',
      'token.uncachedInput': 'Uncached input',
      'token.cacheWrite': 'Cache write',
      'token.output': 'Output',
      'ranking.title': 'Most expensive tasks',
      'ranking.subtitle.one': 'Highest estimated cost first · {count} task',
      'ranking.subtitle.other': 'Highest estimated cost first · {count} tasks',
      'ranking.empty': 'No tasks have DeepSeek usage in this period.',
      'ranking.tableAria': 'Tasks ranked by estimated cost',
      'ranking.scrollAria': 'Scrollable task ranking',
      'ranking.scrollHint': 'Swipe sideways to see cache hit and token details.',
      'ranking.col.task': 'Task',
      'ranking.col.cost': 'Cost',
      'ranking.col.cacheHit': 'Cache hit',
      'ranking.col.tokens': 'Tokens',
      'ranking.thisSession': 'This session',
      'ranking.untitledSession': 'Untitled session',
      'ranking.untitled': 'Turn {turn}',
      'ranking.taskMeta': '{session} · {time}',
      'ranking.unpriced': '{tokens} unpriced',
      'ranking.cachedReads': '{tokens} cached reads',
      'ranking.tokenSplit': '{input} in · {output} out',
      'ranking.showAll': 'Show all {count} tasks',
      'ranking.showLess': 'Show top {shown}',
      'notes.summary': 'How these figures are calculated',
      'notes.cost': 'Costs are estimates from DeepSeek’s published USD list prices; each request is priced at its start time.',
      'notes.scope': 'Covers DeepSeek model requests in this DSH profile. Daily, weekly, and monthly totals include subagent sessions. Title generation and web-search helper calls are excluded, as are non-DeepSeek providers.',
      'notes.cache': 'Cache hit is cached input tokens divided by all input tokens: cached reads + uncached input + cache writes.',
      'notes.time': 'Periods use {zone}. A task is assigned to the period containing its start time.',
      'notes.unpriced': 'Unrecognised DeepSeek models count toward token totals but not estimated cost.',
      'options.summary': 'Show the Metrics shortcut below Automation tasks in the sidebar.',
      'options.sidebarShortcut': 'Show sidebar shortcut',
      'options.sidebarShortcutDesc': 'Show Metrics below Automation tasks in the sidebar. Turning this off keeps the composer metrics control and stored usage data. Turn it back on under Plugins → Installed plugins → DeepSeek metrics → Configure.',
      'options.loading': 'Loading option…',
      'options.unavailable': 'This option is unavailable in the current profile.',
      'options.saving': 'Saving…',
      'options.saved': 'Saved.',
      'options.readOnly': 'This option is read-only in the current profile.',
      'options.saveFailed': 'Could not save this option. Try again.',
    }

    const ZH = {
      'dialog.title': 'DeepSeek 指标',
      'dialog.task': '任务',
      'dialog.session': '会话',
      'dialog.pricing': '计价',
      'dialog.running': '运行中',
      'dialog.finished': '已结束',
      'dialog.tokens.value': '{tokens} 个 token',
      'dialog.unpriced.value': '未计价 {tokens}',
      'dialog.nextChange.value': '{remaining} 后进入{period}',
      'dialog.peakHours.value': '北京时间周一至周五 09:00–12:00、14:00–18:00',
      'dialog.peakHours.local': '高峰时段 · {zone}',
      'dialog.peakHours.group': '{days} {times}',
      'dialog.peakRange': '{start}–{end}',
      'dialog.nextDaySuffix': '（次日）',
      'dialog.peakHours.variant': '{schedule}（{offset}{current}）',
      'dialog.peakHours.currentSuffix': ' · 当前',
      'dialog.offPeakNote': '空闲时段：其余所有时间，含周末与中国法定节假日全天。',
      'dialog.offPeakNoteUnknown': '空闲时段：其余所有时间，含周末；2027 年之后的中国法定节假日未纳入本日历。',
      'dialog.nowPeriod': '当前{period}',
      'dialog.notes': '估算说明',
      'dialog.costNote': '按 DeepSeek 官方公布的美元列表价估算。每次请求按发起时段计价。',
      'dialog.scopeNote': '仅统计当前会话中的 DeepSeek 模型请求；不含标题生成、网页搜索辅助调用和子会话。未识别的模型会计入 token 用量但不计价。',
      'dialog.calendarNote': '节假日日历覆盖 2026–2027 年。',
      'dialog.calendarUnknown': '节假日日历仅覆盖至 2027 年；之后的法定节假日未计入本次估算。',
      'cost.aria': '任务费用 {task}，会话总费用 {session}。估算值。',
      'cost.aria.none': '尚无已计价的 DeepSeek token。',
      'cost.kind.task': '任务',
      'cost.kind.session': '会话',
      'metrics.aria': 'DeepSeek 指标。{time}。{period}。{cost}',
      'task.time.running': '任务用时，运行中：{duration}',
      'task.time.last': '上个任务用时：{duration}',
      'peak.aria.peak': 'DeepSeek API 高峰计价；{remaining}后进入空闲时段',
      'peak.aria.offPeak': 'DeepSeek API 空闲计价；{remaining}后进入高峰时段',
      'peak.aria.peakNoNext': 'DeepSeek API 高峰计价',
      'peak.aria.offPeakNoNext': 'DeepSeek API 空闲计价',
      'period.peak': '高峰',
      'period.offPeak': '空闲',
      'value.none': '—',
      'duration.days': '{days}天 {hours}小时',
      'duration.hours': '{hours}小时 {minutes}分',
      'duration.minutes': '{minutes}分 {seconds}秒',
      'duration.seconds': '{seconds}秒',
      'currency.usd': '${value}',
      'currency.lessThan': '<{value}',
      'weekday.sun': '周日',
      'weekday.mon': '周一',
      'weekday.tue': '周二',
      'weekday.wed': '周三',
      'weekday.thu': '周四',
      'weekday.fri': '周五',
      'weekday.sat': '周六',
      'weekday.range': '{start}至{end}',
      'weekday.every': '每天',
      'list.separator': '、',
      'view.metrics': '指标',
      'view.title': 'DeepSeek 指标',
      'view.subtitle': '查看所有 DSH 会话的 DeepSeek 估算用量，以及缓存复用效率和任务费用。',
      'view.loading': '正在加载 DSH 会话的用量…',
      'view.loadingProgress': '正在加载 DSH 会话的用量… {loaded}/{total} 个会话',
      'view.refresh': '刷新',
      'view.updatedAt': '更新于 {time}',
      'view.noSessionsTitle': '尚无 DSH 会话',
      'view.noSessionsHint': '开始一段对话，然后回到这里查看用量与费用指标。',
      'view.loadError.one': '有 {count} 个会话的用量加载失败，合计可能不完整。',
      'view.loadError.other': '有 {count} 个会话的用量加载失败，合计可能不完整。',
      'view.retry': '重试',
      'scope.aria': '指标时间范围',
      'scope.day': '每日',
      'scope.week': '每周',
      'scope.month': '每月',
      'scope.session': 'DSH 会话',
      'scope.sessionPicker': '要查看的会话',
      'scope.sessionOption.topLevel': '{title} · {time}',
      'scope.sessionOption.subagent': '{title} · 子会话 · {time}',
      'period.day.caption': '每日 · {date}',
      'period.week.caption': '每周 · {range}',
      'period.month.caption': '每月 · {month}',
      'period.session.caption': 'DSH 会话 · {title}',
      'period.session.empty': 'DSH 会话 · 尚无会话',
      'period.timezone': '本地时间 · {zone}',
      'metric.cost': '估算费用',
      'metric.cost.sub': 'DeepSeek 列表价',
      'metric.tokens': '总 token',
      'metric.tokens.sub': '输入 {input} · 输出 {output}',
      'metric.unpriced': '未计价 {tokens}',
      'metric.cacheHit': '缓存命中',
      'metric.cacheHit.sub': '缓存读取 {tokens}',
      'metric.cacheHit.sub.empty': '尚无输入 token',
      'metric.tasks': '任务数',
      'metric.tasks.sub.session': '所选会话',
      'metric.tasks.sub.one': '共 {sessions} 个会话',
      'metric.tasks.sub.other': '共 {sessions} 个会话',
      'metric.tasks.turnNote': '每个任务对应一轮',
      'chart.cost.title': '费用走势',
      'chart.cost.sub.day': '本地小时',
      'chart.cost.sub.week': '本地日期',
      'chart.cost.sub.month': '本地日期',
      'chart.cost.sub.session': '按对话顺序',
      'chart.cost.empty': '该时段尚无已计价费用。',
      'chart.cost.aria': '按时间分组的估算费用，合计 {total}。',
      'chart.hourRange': '{start}–{end}',
      'chart.taskTitle': '第 {turn} 轮 · {title}',
      'chart.turnRange': '第 {start}–{end} 轮',
      'chart.turnRangeTitle': '第 {start}–{end} 轮 · {count} 个任务',
      'chart.bucketTitle': '{when} · {cost} · {tokens} 个 token',
      'chart.hit.title': '缓存命中率',
      'chart.hit.sub': '缓存读取 ÷ 全部输入 token',
      'chart.hit.empty': '该时段尚无输入 token。',
      'chart.hit.aria': '缓存命中率走势，整体 {rate}。',
      'chart.hit.pointTitle': '{when} · 缓存命中 {rate}',
      'chart.data.toggle': '查看数据表',
      'chart.data.when': '时间',
      'chart.data.aria': '费用图的各时段费用、缓存命中与 token 数据',
      'chart.tokenMix.title': 'Token 构成',
      'chart.tokenMix.sub': '占全部 token 的比例',
      'chart.tokenMix.total': '{tokens} 个 token',
      'chart.tokenMix.empty': '该时段尚无 token 用量。',
      'chart.tokenMix.aria': 'Token 构成：缓存读取 {cacheRead}，未缓存输入 {uncachedInput}，缓存写入 {cacheWrite}，输出 {output}。',
      'token.cacheRead': '缓存读取',
      'token.uncachedInput': '未缓存输入',
      'token.cacheWrite': '缓存写入',
      'token.output': '输出',
      'ranking.title': '费用最高的任务',
      'ranking.subtitle.one': '按估算费用从高到低 · {count} 个任务',
      'ranking.subtitle.other': '按估算费用从高到低 · {count} 个任务',
      'ranking.empty': '该时段暂无使用 DeepSeek 的任务。',
      'ranking.tableAria': '按估算费用排序的任务',
      'ranking.scrollAria': '可横向滚动的任务排名',
      'ranking.scrollHint': '横向滑动查看缓存命中与 token 详情。',
      'ranking.col.task': '任务',
      'ranking.col.cost': '费用',
      'ranking.col.cacheHit': '缓存命中',
      'ranking.col.tokens': 'Token',
      'ranking.thisSession': '当前会话',
      'ranking.untitledSession': '未命名会话',
      'ranking.untitled': '第 {turn} 轮',
      'ranking.taskMeta': '{session} · {time}',
      'ranking.unpriced': '未计价 {tokens}',
      'ranking.cachedReads': '{tokens} 缓存读取',
      'ranking.tokenSplit': '输入 {input} · 输出 {output}',
      'ranking.showAll': '显示全部 {count} 个任务',
      'ranking.showLess': '仅显示前 {shown} 个',
      'notes.summary': '这些数字如何计算',
      'notes.cost': '费用按 DeepSeek 官方公布的美元列表价估算；每次请求按发起时间计价。',
      'notes.scope': '统计此 DSH 配置档中的 DeepSeek 模型请求。每日、每周和每月合计包含子代理会话；不含标题生成、网页搜索辅助调用及其他提供商。',
      'notes.cache': '缓存命中率 = 缓存读取 token ÷ 全部输入 token（缓存读取 + 未缓存输入 + 缓存写入）。',
      'notes.time': '时段按 {zone} 划分，任务计入其开始时间所在的时段。',
      'notes.unpriced': '未识别的 DeepSeek 模型计入 token 总数，但不计入估算费用。',
      'options.summary': '在侧边栏的“自动化任务”下方显示“指标”快捷入口。',
      'options.sidebarShortcut': '显示侧边栏快捷入口',
      'options.sidebarShortcutDesc': '在侧边栏的“自动化任务”下方显示“指标”。关闭后仍保留输入框指标控件和已保存的用量数据。可前往“插件 → 已安装插件 → DeepSeek 指标 → 配置”重新开启。',
      'options.loading': '正在加载选项…',
      'options.unavailable': '当前配置档无法使用此选项。',
      'options.saving': '正在保存…',
      'options.saved': '已保存。',
      'options.readOnly': '当前配置档中此选项为只读。',
      'options.saveFailed': '无法保存此选项，请重试。',
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote:session', 'configForms'],
      __test: {
        localPeakSchedules,
        formatLocalPeakSchedules,
        localPeriodWindow,
        buildUsageModel,
        sumTaskUsage,
        sortRankedTasks,
        defaultMetricSession,
        collectSessionTasks,
        cacheHitRate,
        formatPercent,
        locales: { en: EN, zh: ZH },
      },
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'deepseek-metrics: locale')
        const t = ctx.locale.bind(NS)
        const options = ctx.configForms.get(CONFIG_ID)
        const viewInjections = () => ({
          fetchProjection: async (sessionId, signal) => {
            const result = await ctx.remote.session.projections({ sessionId }, signal)
            if (!result.ok) throw new Error(result.error?.code ?? 'projection read failed')
            const value = result.value
            return { view: value === null ? null : (value.values?.[PROJECTION] ?? null) }
          },
          getLocaleId: () => ctx.locale.getLocale().active,
          subscribeLocale: (listener) => ctx.locale.subscribe(listener),
        })
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'deepseek-metrics',
          order: 2,
          locale: NS,
        }, DeepSeekMetrics))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: viewInjections,
        }, MetricsView))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: PLUGIN_ROW_CONFIG_KEY,
          locale: NS,
        }, MetricsOptionsView))
        ctx.effect(() => {
          let disposeShortcut
          const sync = () => {
            const snapshot = options.getSnapshot()
            const enabled = snapshot.status === 'ready' && snapshot.value?.sidebarShortcut !== false
            if (enabled && disposeShortcut === undefined) {
              disposeShortcut = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
                name: 'sidebar.panellist',
                id: PANEL_ID,
                order: 20,
                locale: NS,
                label: () => t('view.metrics'),
              }, MetricsSidebarIcon))
            } else if (!enabled && disposeShortcut !== undefined) {
              disposeShortcut()
              disposeShortcut = undefined
            }
          }
          const unsubscribe = options.subscribe(sync)
          sync()
          return () => {
            unsubscribe()
            disposeShortcut?.()
            disposeShortcut = undefined
          }
        }, 'deepseek-metrics: sidebar shortcut')
      },
    }
  },
})

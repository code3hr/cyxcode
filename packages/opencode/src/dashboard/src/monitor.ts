import type { Monitor } from "./api/client"
import { ago, plural } from "./ui"

type Stage = { id: "done" | "idle" | "on" | "off" | "error"; label: string; note: string; tone?: "good" | "warn" | "bad" }

/** What the monitor will really do next, which its saved status alone does not say. */
export function stage(item: Monitor): Stage {
  const max = item.schedule.maxRuns ?? 0
  if (item.status === "error") return { id: "error", label: "Failed", note: item.lastError ?? "The last run failed.", tone: "bad" }
  if (max > 0 && item.runCount >= max) return { id: "done", label: "Finished", note: `Made all ${plural(max, "run")} it was set up for.` }
  if (item.status === "paused") return { id: "off", label: "Paused", note: "Will not run until you resume it." }
  if (item.status === "disabled") return { id: "off", label: "Off", note: "Will not run until you resume it." }
  if (!item.scheduled)
    return { id: "idle", label: "Not scheduled", note: "CyxCode restarted since this was set up. Resume it to start the schedule again.", tone: "warn" }
  return { id: "on", label: "Scheduled", note: item.nextRunAt ? `Next run ${ago(item.nextRunAt)}.` : "Waiting for the next run.", tone: "good" }
}

export function every(item: Monitor) {
  const ms = item.schedule.intervalMs ?? item.schedule.interval
  if (!ms) return item.schedule.expression ?? item.schedule.cron ?? "Custom schedule"
  const hours = ms / 3_600_000
  if (hours < 1) return `Every ${plural(Math.round(ms / 60_000), "minute")}`
  if (hours % 24 === 0) return hours === 24 ? "Every day" : `Every ${hours / 24} days`
  return hours === 1 ? "Every hour" : `Every ${Number(hours.toFixed(1))} hours`
}

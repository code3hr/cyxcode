import { createMemo, createSignal, For, Show } from "solid-js"
import type { WatchAlert, WatchEvent, WatchReport } from "./api/client"
import { Badge, Icon, num, Path, type IconName } from "./ui"

export type Period = WatchReport["period"]["name"]

export const periods = [
  ["1d", "24 hours"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["all", "All"],
] as const

export const during: Record<Period, string> = {
  "1h": "the last hour",
  "1d": "the last 24 hours",
  "7d": "the last 7 days",
  "30d": "the last 30 days",
  all: "all recorded time",
}

export const kinds: Record<WatchEvent["kind"], { label: string; icon: IconName }> = {
  "file.read": { label: "File read", icon: "file" },
  "file.write": { label: "File written", icon: "edit" },
  "shell.command": { label: "Command", icon: "shell" },
  "network.outbound": { label: "Web request", icon: "net" },
  "network.websocket": { label: "Live connection", icon: "net" },
  "prompt.turn": { label: "Prompt", icon: "chat" },
  "output.secret": { label: "Secret hidden from the model", icon: "key" },
  "memory.read": { label: "Memory read", icon: "memory" },
  "memory.write": { label: "Memory written", icon: "memory" },
  "memory.retrieve": { label: "Memory looked up", icon: "memory" },
  "memory.embed": { label: "Memory indexed", icon: "memory" },
  "memory.send": { label: "Context sent to a model", icon: "memory" },
  "memory.redact": { label: "Private memory held back", icon: "key" },
}

export const verdicts = {
  allow: { label: "Allowed", tone: undefined },
  warn: { label: "Warned", tone: "warn" },
  "require-approval": { label: "Needs approval", tone: "info" },
  block: { label: "Blocked", tone: "bad" },
} as const

export function Verdict(props: { value: keyof typeof verdicts }) {
  return <Badge tone={verdicts[props.value].tone}>{verdicts[props.value].label}</Badge>
}

/** "C:\\tools\\rg.exe --files" -> "rg.exe --files" */
const short = (cmd: string) => cmd.replace(/^"?[^\s"]*[\\/]([^\s\\/"]+)"?(?=\s|$)/, "$1")

/** What the event was about: a file, a command, an address or a prompt. */
export function Target(props: { item: Pick<WatchEvent, "cmd" | "path" | "host" | "prompt"> & { text?: string } }) {
  return (
    <Show when={!props.item.cmd} fallback={<span class="top mono" title={props.item.cmd}>{short(props.item.cmd!)}</span>}>
      <Show
        when={props.item.path && !/^(\w+:\/\/|(wiki|memory|recall|provider):)/.test(props.item.path)}
        fallback={
          <span class="top" title={props.item.path ?? props.item.text ?? props.item.prompt}>
            {props.item.path ? source(props.item.path) : undefined}
            {props.item.path ? "" : (props.item.host ?? props.item.text ?? props.item.prompt ?? "No details recorded")}
          </span>
        }
      >
        <Path value={props.item.path!} />
      </Show>
    </Show>
  )
}

export const alarms: Record<WatchAlert["kind"], string> = {
  policy_violation: "Stopped or flagged by a rule",
  sensitive_access: "Touched a sensitive file",
  network_exfil: "Large upload or private network request",
  prompt_drift: "Did something the prompt did not ask for",
  repeated_sensitive: "Opened the same sensitive file repeatedly",
}

export type Group = WatchAlert & { times: number; last: number }

/** Alerts that say the same thing about the same target, newest first. Local ports change at every start, so they do not count. */
export function groups(list: WatchAlert[]) {
  const out = new Map<string, Group>()
  for (const item of list) {
    const key = [item.kind, item.decision, item.path, item.host, item.cmd].join("\n").replaceAll(/(localhost|127\.0\.0\.1):\d+/g, "$1")
    const old = out.get(key)
    out.set(key, { ...item, times: (old?.times ?? 0) + 1, last: Math.max(item.ts, old?.last ?? 0) })
  }
  return [...out.values()].toSorted((a, b) => b.last - a.last)
}

/** One context packet, with the sources that went into it. */
export type Packet = WatchEvent & { times: number; parts: WatchEvent[] }

/** CyxCode logs the sources and the final text apart. Joined, there is one entry for each prompt and model. */
export function packets(list: WatchEvent[]) {
  const out = new Map<string, Packet>()
  const sent = list.filter((item) => item.path?.startsWith("provider:"))
  const known = new Set(sent.map((item) => item.messageID))
  for (const item of [...sent, ...list.filter((item) => !item.path?.startsWith("provider:") && !known.has(item.messageID))]) {
    const key = [item.messageID ?? item.id, item.path].join("\n")
    const old = out.get(key)
    const last = old && old.ts > item.ts ? old : item
    const parts = list.filter((part) => part.messageID && part.messageID === item.messageID && !part.path?.startsWith("provider:"))
    out.set(key, { ...last, times: (old?.times ?? 0) + 1, parts: [...new Map(parts.map((part) => [part.path, part])).values()] })
  }
  return [...out.values()].toSorted((a, b) => b.ts - a.ts)
}

const sources: Record<string, string> = {
  "wiki:prompt-context": "Notes and docs",
  "wiki:relevant": "Notes and docs",
  "memory:prompt-context": "Memory",
  "memory:project": "Memory",
  "recall:similar": "Earlier messages",
  "recall:query": "Your prompt, to search earlier messages",
}

export const source = (path?: string) =>
  path?.startsWith("provider:") ? path.slice(9).replace(":", "/") : (sources[path ?? ""] ?? path ?? "Context")

export function Kind(props: { value: WatchEvent["kind"] }) {
  return <Icon name={kinds[props.value]?.icon ?? "file"} />
}

const nice = (value: number) => {
  const step = 10 ** Math.floor(Math.log10(Math.max(1, value)))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((part) => part * step).find((item) => item >= value) ?? value
}

export function Activity(props: { report: WatchReport }) {
  const [at, setAt] = createSignal<number>()
  const list = () => props.report.series
  const top = createMemo(() => nice(Math.max(1, ...list().map((item) => item.active))))
  const wide = () => ["30d", "all"].includes(props.report.period.name)
  const mark = (ts: number) =>
    new Date(ts).toLocaleString(undefined, wide() ? { day: "numeric", month: "short" } : { weekday: "short", hour: "2-digit", minute: "2-digit" })
  const step = () => (list()[1]?.ts ?? 0) - (list()[0]?.ts ?? 0)

  return (
    <div class="chart">
      <div class="plot" onPointerLeave={() => setAt(undefined)}>
        <For each={[1, 0.5]}>
          {(part) => (
            <div class="line" style={{ bottom: `${part * 100}%` }}>
              <Show when={Number.isInteger(top() * part)}>
                <span>{num(top() * part)}</span>
              </Show>
            </div>
          )}
        </For>
        <For each={list()}>
          {(item, i) => (
            <button
              class="slot"
              aria-label={`${mark(item.ts)}: ${item.active} actions, ${item.risky} flagged, ${item.alerts} alerts`}
              onPointerEnter={() => setAt(i())}
              onFocus={() => setAt(i())}
              onBlur={() => setAt(undefined)}
            >
              <Show when={item.risky > 0}>
                <i class="flag" style={{ height: `${Math.max(1.5, (item.risky / top()) * 100)}%`, "--i": i() }} />
              </Show>
              <Show when={item.active > item.risky}>
                <i style={{ height: `${Math.max(1, ((item.active - item.risky) / top()) * 100)}%`, "--i": i() }} />
              </Show>
            </button>
          )}
        </For>
      </div>
      <div class="axis">
        <span>{mark(list()[0]?.ts ?? 0)}</span>
        <span>Now</span>
      </div>
      <Show when={at() !== undefined && list()[at()!]}>
        {(item) => (
          <div class="tip" style={{ left: `clamp(90px, ${((at()! + 0.5) / list().length) * 100}%, calc(100% - 90px))` }}>
            <b>
              {mark(item().ts)} to {mark(item().ts + step())}
            </b>
            <div>
              <span>Not flagged</span>
              {num(item().active - item().risky)}
            </div>
            <div>
              <span>Flagged</span>
              {num(item().risky)}
            </div>
            <div>
              <span>Alerts</span>
              {num(item().alerts)}
            </div>
          </div>
        )}
      </Show>
    </div>
  )
}


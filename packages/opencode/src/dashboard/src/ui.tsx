import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
  type Accessor,
  type JSX,
  type ParentProps,
} from "solid-js"
import { A, useLocation } from "@solidjs/router"
import type { ApiResponse } from "./api/client"

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

export type Query<T> = {
  data: Accessor<T | undefined>
  error: Accessor<string | undefined>
  busy: Accessor<boolean>
  set: (next: T) => void
  load: () => Promise<void>
}

/** Loads when created and again whenever a signal read by `fn` changes. The last result stays on screen meanwhile. */
export function useQuery<T>(fn: () => Promise<ApiResponse<T>>, every?: number): Query<T> {
  const [data, setData] = createSignal<T>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(true)
  let turn = 0

  const run = async (quiet: boolean) => {
    const id = ++turn
    if (!quiet) setBusy(true)
    const res = await fn()
    if (id !== turn) return
    batch(() => {
      setError(res.error)
      if (res.data !== undefined) setData(() => res.data)
      setBusy(false)
    })
  }

  createEffect(() => void run(false))
  if (every) {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !busy()) void run(true)
    }, every)
    onCleanup(() => window.clearInterval(timer))
  }
  onCleanup(() => turn++)

  return { data, error, busy, set: (next) => setData(() => next), load: () => run(false) }
}

/** Shows loading, failed or ready, so no page has to invent its own. */
export function Load<T>(props: { of: Query<T>; rows?: number; children: (data: Accessor<T>) => JSX.Element }) {
  return (
    <>
      <Show when={props.of.error()}>
        {(text) => (
          <div class="note bad" role="alert">
            <span>
              {props.of.data() === undefined ? "Could not load this." : "Could not refresh. Showing the last result."} {text()}
            </span>
            <button class="btn small" onClick={() => void props.of.load()}>
              Try again
            </button>
          </div>
        )}
      </Show>
      <Show
        when={props.of.data() !== undefined}
        fallback={
          <Show when={!props.of.error()}>
            <div class="skeleton" aria-busy="true" aria-label="Loading">
              <For each={Array.from({ length: props.rows ?? 4 })}>{() => <i />}</For>
            </div>
          </Show>
        }
      >
        {props.children(() => props.of.data()!)}
      </Show>
    </>
  )
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export const num = (value: number) => value.toLocaleString("en-US")

export const compact = (value: number) =>
  value < 10_000 ? num(Math.round(value)) : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)

export const plural = (count: number, one: string, many = `${one}s`) => `${num(count)} ${count === 1 ? one : many}`

export const date = (ts: number) =>
  new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })

const steps: [number, string][] = [
  [86_400_000 * 365, "y"],
  [86_400_000 * 30, "mo"],
  [86_400_000, "d"],
  [3_600_000, "h"],
  [60_000, "m"],
]

export function ago(ts: number) {
  const gap = Date.now() - ts
  const step = steps.find((item) => Math.abs(gap) >= item[0])
  if (!step) return gap < 0 ? "in a moment" : "just now"
  const text = `${Math.floor(Math.abs(gap) / step[0])}${step[1]}`
  return gap < 0 ? `in ${text}` : `${text} ago`
}

export function span(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
  return `${Math.floor(ms / 3_600_000)}h ${Math.round((ms % 3_600_000) / 60_000)}m`
}

export const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`

/** "sensitive_path" -> "sensitive path" */
export const words = (text: string) => text.replaceAll(/[_-]+/g, " ")

/** The end of a path identifies it, so show the name first and the folder after. */
export function Path(props: { value: string }) {
  const parts = createMemo(() => props.value.replace(/[\\/]+$/, "").split(/[\\/]/))
  return (
    <span class="path" title={props.value}>
      <b>{parts().at(-1) || props.value}</b>
      <Show when={parts().length > 1}>
        <span>{parts().slice(0, -1).slice(-3).join("/")}</span>
      </Show>
    </span>
  )
}

export function Ago(props: { ts: number }) {
  return (
    <time class="ago" datetime={new Date(props.ts).toISOString()} title={date(props.ts)}>
      {ago(props.ts)}
    </time>
  )
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export function Head(props: ParentProps<{ title: string; lead?: JSX.Element }>) {
  createEffect(() => (document.title = `${props.title} - CyxCode`))
  return (
    <header class="head">
      <div>
        <h1>{props.title}</h1>
        <Show when={props.lead}>
          <p class="lead">{props.lead}</p>
        </Show>
      </div>
      <Show when={props.children}>
        <div class="acts">{props.children}</div>
      </Show>
    </header>
  )
}

export type Tab = { href: string; label: string; count?: number }

export function Tabs(props: { items: Tab[]; label: string }) {
  const loc = useLocation()
  const [bar, setBar] = createSignal({ left: 0, width: 0 })
  let root: HTMLElement | undefined

  const measure = () => {
    const item = root?.querySelector<HTMLElement>("[aria-current]")
    if (item) setBar({ left: item.offsetLeft, width: item.offsetWidth })
  }
  createEffect(() => {
    loc.pathname
    props.items.map((item) => item.count)
    queueMicrotask(measure)
  })
  onMount(() => {
    // The labels change width when the font arrives, not only when the bar is resized.
    const seen = new ResizeObserver(measure)
    for (const item of root!.querySelectorAll("a")) seen.observe(item)
    onCleanup(() => seen.disconnect())
  })

  const on = (href: string) => {
    const here = loc.pathname.replace(/^\/dashboard/, "").replace(/\/$/, "")
    const best = props.items
      .filter((item) => here === item.href || here.startsWith(`${item.href}/`))
      .toSorted((a, b) => b.href.length - a.href.length)[0]
    return best?.href === href
  }

  return (
    <nav class="tabs" aria-label={props.label} ref={root}>
      <For each={props.items}>
        {(item) => (
          <A href={item.href} aria-current={on(item.href) ? "page" : undefined}>
            {item.label}
            <Show when={item.count !== undefined}>
              <span class="count">{num(item.count!)}</span>
            </Show>
          </A>
        )}
      </For>
      <i style={{ transform: `translateX(${bar().left}px) scaleX(${bar().width})` }} />
    </nav>
  )
}

export function Panel(props: ParentProps<{ title?: string; note?: JSX.Element; side?: JSX.Element; class?: string }>) {
  return (
    <section class={`panel ${props.class ?? ""}`}>
      <Show when={props.title}>
        <div class="cap">
          <div>
            <h2>{props.title}</h2>
            <Show when={props.note}>
              <p>{props.note}</p>
            </Show>
          </div>
          {props.side}
        </div>
      </Show>
      {props.children}
    </section>
  )
}

export function Empty(props: ParentProps<{ title: string }>) {
  return (
    <div class="empty">
      <b>{props.title}</b>
      <Show when={props.children}>
        <p>{props.children}</p>
      </Show>
    </div>
  )
}

/** Details beside the list. A native dialog, so Escape, focus and screen readers already work. */
export function Drawer(props: ParentProps<{ title: JSX.Element; close: () => void; foot?: JSX.Element }>) {
  const id = createUniqueId()
  let root: HTMLDialogElement | undefined
  onMount(() => root!.showModal())

  const leave = () => {
    root!.classList.add("out")
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    window.setTimeout(() => props.close(), still ? 0 : 180)
  }

  return (
    <dialog
      ref={root}
      class="drawer"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        leave()
      }}
      onClick={(event) => event.target === root && leave()}
    >
      <div class="sheet">
        <div class="cap">
          <h2 id={id}>{props.title}</h2>
          <button class="btn icon" aria-label="Close" onClick={leave}>
            <Icon name="close" />
          </button>
        </div>
        <div class="body">{props.children}</div>
        <Show when={props.foot}>
          <div class="foot">{props.foot}</div>
        </Show>
      </div>
    </dialog>
  )
}

export function Facts(props: { rows: [string, JSX.Element | undefined][] }) {
  return (
    <dl class="facts">
      <For each={props.rows.filter((row) => row[1] !== undefined && row[1] !== "")}>
        {(row) => (
          <div>
            <dt>{row[0]}</dt>
            <dd>{row[1]}</dd>
          </div>
        )}
      </For>
    </dl>
  )
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

export function Search(props: { label: string; value?: string; input: (text: string) => void }) {
  let timer = 0
  onCleanup(() => window.clearTimeout(timer))
  return (
    <label class="search">
      <Icon name="search" />
      <input
        type="search"
        placeholder={props.label}
        aria-label={props.label}
        value={props.value ?? ""}
        onInput={(event) => {
          const text = event.currentTarget.value.trim()
          window.clearTimeout(timer)
          timer = window.setTimeout(() => props.input(text), 200)
        }}
      />
    </label>
  )
}

export function Pick<T extends string>(props: {
  label: string
  value: T
  items: readonly (readonly [T, string])[]
  pick: (value: T) => void
  disabled?: boolean
}) {
  return (
    <select
      aria-label={props.label}
      disabled={props.disabled}
      value={props.value}
      onChange={(event) => props.pick(event.currentTarget.value as T)}
    >
      <For each={props.items}>
        {(item) => (
          <option value={item[0]} selected={item[0] === props.value}>
            {item[1]}
          </option>
        )}
      </For>
    </select>
  )
}

export function Segment<T extends string>(props: {
  label: string
  value: T
  items: readonly (readonly [T, string])[]
  pick: (value: T) => void
}) {
  return (
    <div class="segment" role="group" aria-label={props.label}>
      <For each={props.items}>
        {(item) => (
          <button aria-pressed={props.value === item[0]} onClick={() => props.pick(item[0])}>
            {item[1]}
          </button>
        )}
      </For>
    </div>
  )
}

/** Asks once more in place, instead of a browser pop-up. */
export function Sure(props: ParentProps<{ ask: string; go: () => void; disabled?: boolean }>) {
  const [open, setOpen] = createSignal(false)
  let timer = 0
  onCleanup(() => window.clearTimeout(timer))
  return (
    <button
      class="btn danger"
      disabled={props.disabled}
      onBlur={() => setOpen(false)}
      onClick={() => {
        if (open()) {
          setOpen(false)
          props.go()
          return
        }
        setOpen(true)
        window.clearTimeout(timer)
        timer = window.setTimeout(() => setOpen(false), 5000)
      }}
    >
      {open() ? props.ask : props.children}
    </button>
  )
}

const [toasts, setToasts] = createSignal<{ id: number; text: string; bad: boolean }[]>([])
let next = 0

export function tell(text: string, bad = false) {
  const id = ++next
  setToasts((list) => [...list, { id, text, bad }])
  window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), bad ? 9000 : 4000)
}

/** Runs a change and reports how it went. */
export async function act<T>(call: Promise<ApiResponse<T>>, done?: string) {
  const res = await call
  if (res.error) tell(res.error, true)
  if (!res.error && done) tell(done)
  return res.data
}

export function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      <For each={toasts()}>{(item) => <div classList={{ toast: true, bad: item.bad }}>{item.text}</div>}</For>
    </div>
  )
}

export function save(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

// ---------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------

export const levels = ["critical", "high", "medium", "low", "info"] as const
export type Level = (typeof levels)[number]

/** Severity as filled steps and a word, so colour is never the only sign. */
const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1)

export function Severity(props: { level: Level; bare?: boolean }) {
  return (
    <span class={`level ${props.level}`} title={props.bare ? upper(props.level) : undefined}>
      <svg viewBox="0 0 16 12" aria-hidden="true">
        <For each={[0, 1, 2, 3]}>
          {(i) => <rect x={i * 4} y={9 - i * 3} width="3" height={3 + i * 3} rx="1" class={i < 4 - levels.indexOf(props.level) ? "on" : ""} />}
        </For>
      </svg>
      <Show when={!props.bare} fallback={<span class="hide">{upper(props.level)}</span>}>
        {upper(props.level)}
      </Show>
    </span>
  )
}

export function Badge(props: ParentProps<{ tone?: "good" | "warn" | "bad" | "info" }>) {
  return <span class={`badge ${props.tone ?? ""}`}>{props.children}</span>
}

const icons = {
  home: "M4 11.5 12 5l8 6.5M6.5 10v9h11v-9",
  watch: "M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12ZM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2Z",
  book: "M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5m0-13v13m0 0A1.5 1.5 0 0 0 6.5 20H19v-3",
  shield: "m12 3.5 7 2.7v5.3c0 4.3-2.9 7.5-7 9-4.1-1.5-7-4.7-7-9V6.2l7-2.7Z",
  gauge: "M5 19v-6m4.7 6V5m4.6 14v-9M19 19V8",
  close: "m6 6 12 12M18 6 6 18",
  search: "M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5 4 4",
  file: "M7 3.5h7l4 4v13H7zM14 3.5v4h4",
  edit: "m5 19 .8-4L16 4.8l3.2 3.2L9 18.2z",
  shell: "m5 8 4 4-4 4m7 0h7",
  net: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM3.5 12h17M12 3.5c2.5 2.5 3.5 5.3 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.3-3.5-8.5s1-6 3.5-8.5Z",
  chat: "M4.5 5.5h15v10.5H11l-4 3.5V16H4.5z",
  key: "M9 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm3.5-3.5H20m-3 0v3",
  memory: "M7 4.5h10v15l-5-3.5-5 3.5z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  back: "m14 6-6 6 6 6",
  expand: "M4.5 9V4.5H9M19.5 9V4.5H15M4.5 15v4.5H9m10.5-4.5v4.5H15",
} as const

export type IconName = keyof typeof icons

export function Icon(props: { name: IconName }) {
  return (
    <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[props.name]} />
    </svg>
  )
}

/** Horizontal bars with the name and value written out. */
export function Bars(props: { rows: { name: string; value: number; label?: JSX.Element; text?: string; tone?: string }[]; empty: string }) {
  const top = createMemo(() => Math.max(1, ...props.rows.map((row) => row.value)))
  return (
    <Show when={props.rows.some((row) => row.value > 0)} fallback={<p class="none">{props.empty}</p>}>
      <ul class="bars">
        <For each={props.rows}>
          {(row, i) => (
            <li title={`${row.name}: ${row.text ?? num(row.value)}`}>
              <span class="name">{row.label ?? row.name}</span>
              <span class="value">{row.text ?? num(row.value)}</span>
              <span class="track">
                <i class={row.tone ?? ""} style={{ width: `${row.value ? Math.max(1, (row.value / top()) * 100) : 0}%`, "--i": i() }} />
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}

/** Counts up to the value the first time it appears. */
export function Count(props: { value: number; show?: (value: number) => string }) {
  const [now, setNow] = createSignal(0)
  createEffect(() => {
    const goal = props.value
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.visibilityState !== "visible") {
      setNow(goal)
      return
    }
    const from = untrack(now)
    const start = performance.now()
    let frame = 0
    const tick = (at: number) => {
      const part = Math.min(1, (at - start) / 600)
      setNow(part === 1 ? goal : from + (goal - from) * (1 - (1 - part) ** 3))
      if (part < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    onCleanup(() => cancelAnimationFrame(frame))
  })
  return <>{(props.show ?? ((value: number) => num(Math.round(value))))(now())}</>
}

export function Stat(props: { label: string; value: number; show?: (value: number) => string; note?: JSX.Element }) {
  return (
    <div class="stat">
      <span>{props.label}</span>
      <b>
        <Count value={props.value} show={props.show} />
      </b>
      <Show when={props.note}>
        <small>{props.note}</small>
      </Show>
    </div>
  )
}

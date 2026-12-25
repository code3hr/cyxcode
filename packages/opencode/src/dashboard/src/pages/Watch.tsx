import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js"
import { useParams } from "@solidjs/router"
import { watchApi, type WatchEvent } from "../api/client"
import { Ago, date, Drawer, Empty, Facts, Head, Icon, Load, num, Panel, Pick, Search, size, Tabs, useQuery, words } from "../ui"
import { alarms, groups, kinds, Kind, Target, packets, source, Verdict, verdicts, type Group, type Packet } from "../watch"
import Rules from "./Rules"

export default function Watch() {
  const params = useParams()
  return (
    <div class="page">
      <Head title="Watch" lead="Every file, command, web request and memory the agent touches in this project, and the rules that limit it." />
      <Tabs
        label="Watch"
        items={[
          { href: "/watch", label: "Activity" },
          { href: "/watch/alerts", label: "Alerts" },
          { href: "/watch/sent", label: "Sent to models" },
          { href: "/watch/rules", label: "Rules" },
        ]}
      />
      <Switch fallback={<Log />}>
        <Match when={params.view === "alerts"}>
          <Alerts />
        </Match>
        <Match when={params.view === "sent"}>
          <Sent />
        </Match>
        <Match when={params.view === "rules"}>
          <Rules />
        </Match>
      </Switch>
    </div>
  )
}

const step = 50

function Log() {
  const [text, setText] = createSignal("")
  const [kind, setKind] = createSignal<WatchEvent["kind"] | "all">("all")
  const [verdict, setVerdict] = createSignal<keyof typeof verdicts | "all">("all")
  const [quiet, setQuiet] = createSignal(true)
  const [show, setShow] = createSignal(step)
  const [open, setOpen] = createSignal<WatchEvent>()
  const kept = new Map<string, WatchEvent>()
  let known: Set<string> | undefined

  const log = useQuery(() => {
    const kindNow = kind()
    const verdictNow = verdict()
    return watchApi.query({
      limit: 300,
      text: text() || undefined,
      kind: kindNow === "all" ? undefined : kindNow,
      decision: verdictNow === "all" ? undefined : verdictNow,
      active: quiet(),
    })
  }, 5000)

  // Events never change, so reuse the objects already on screen and only the new rows are drawn.
  const list = createMemo(() => {
    const rows = (log.data()?.events ?? []).map((item) => kept.get(item.id) ?? item).toReversed()
    kept.clear()
    for (const item of rows) kept.set(item.id, item)
    return rows
  })
  const fresh = (item: WatchEvent) => {
    known ??= new Set(list().map((row) => row.id))
    const seen = known.has(item.id)
    known.add(item.id)
    return !seen && Date.now() - item.ts < 15_000
  }

  return (
    <>
      <div class="tools">
        <Search label="Find a file, command or address" input={setText} />
        <Pick
          label="Kind of activity"
          value={kind()}
          items={[["all", "All activity"], ...Object.entries(kinds).map(([id, item]) => [id as WatchEvent["kind"], item.label] as const)]}
          pick={setKind}
        />
        <Pick
          label="Result"
          value={verdict()}
          items={[["all", "Any result"], ...Object.entries(verdicts).map(([id, item]) => [id as keyof typeof verdicts, item.label] as const)]}
          pick={setVerdict}
        />
        <label class="tick" title="Files CyxCode reads for itself, outside any chat">
          <input type="checkbox" checked={!quiet()} onChange={(event) => setQuiet(!event.currentTarget.checked)} />
          Show background activity
        </label>
      </div>
      <Panel class="flush">
        <Load of={log} rows={8}>
          {() => (
            <Show
              when={list().length > 0}
              fallback={
                <Empty title={text() || kind() !== "all" || verdict() !== "all" ? "Nothing matches these filters" : "No chat activity yet"}>
                  {text() || kind() !== "all" || verdict() !== "all"
                    ? "Clear a filter to see more."
                    : "New activity appears here within a few seconds of the agent doing something."}
                </Empty>
              }
            >
              <ul class="rows">
                <For each={list().slice(0, show())}>
                  {(item) => (
                    <li classList={{ new: fresh(item) }}>
                      <button class="row" onClick={() => setOpen(item)}>
                        <Kind value={item.kind} />
                        <span class="main">
                          <Target item={item} />
                          <span class="sub">
                            <span>{kinds[item.kind]?.label ?? item.kind}</span>
                            <Show when={item.flags.length > 0}>
                              <span>{item.flags.slice(0, 3).map(words).join(", ")}</span>
                            </Show>
                          </span>
                        </span>
                        <span class="end">
                          <Show when={item.decision && item.decision !== "allow"}>
                            <Verdict value={item.decision!} />
                          </Show>
                          <Ago ts={item.ts} />
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <More left={list().length - show()} go={() => setShow((value) => value + step)} />
            </Show>
          )}
        </Load>
      </Panel>
      <Show when={open()}>{(item) => <Detail item={item()} close={() => setOpen(undefined)} />}</Show>
    </>
  )
}

function Detail(props: { item: WatchEvent; close: () => void }) {
  return (
    <Drawer title={kinds[props.item.kind]?.label ?? props.item.kind} close={props.close}>
      <Show when={props.item.cmd}>
        <pre>{props.item.cmd}</pre>
      </Show>
      <Facts
        rows={[
          ["Result", props.item.decision && <Verdict value={props.item.decision} />],
          ["When", date(props.item.ts)],
          ["Path", props.item.path],
          ["Host", props.item.host],
          ["Method", props.item.method],
          ["Size", props.item.bytes === undefined ? undefined : size(props.item.bytes)],
          ["Risk", props.item.risk ? `${props.item.risk} of 100` : "None"],
          ["Flags", props.item.flags.map(words).join(", ")],
          ["Session", props.item.sessionID ?? "None, CyxCode did this by itself"],
        ]}
      />
      <Show when={props.item.prompt}>
        <div>
          <h3>Prompt at the time</h3>
          <pre>{props.item.prompt}</pre>
        </div>
      </Show>
      <Show when={props.item.text && props.item.text !== props.item.prompt}>
        <div>
          <h3>Content</h3>
          <pre>{props.item.text}</pre>
        </div>
      </Show>
    </Drawer>
  )
}

function Alerts() {
  const [verdict, setVerdict] = createSignal<keyof typeof verdicts | "all">("all")
  const [text, setText] = createSignal("")
  const [open, setOpen] = createSignal<Group>()
  const [show, setShow] = createSignal(step)
  const alerts = useQuery(() => watchApi.alerts(200), 10_000)
  const list = createMemo(() =>
    groups(alerts.data()?.alerts ?? []).filter(
      (item) =>
        (verdict() === "all" || item.decision === verdict()) &&
        (!text() || [item.path, item.cmd, item.host].some((part) => part?.toLowerCase().includes(text().toLowerCase()))),
    ),
  )

  return (
    <>
      <div class="tools">
        <Search label="Find in alerts" input={setText} />
        <Pick
          label="Result"
          value={verdict()}
          items={[["all", "Any result"], ...Object.entries(verdicts).map(([id, item]) => [id as keyof typeof verdicts, item.label] as const)]}
          pick={setVerdict}
        />
      </div>
      <Panel class="flush">
        <Load of={alerts} rows={6}>
          {() => (
            <Show
              when={list().length > 0}
              fallback={
                <Empty title={text() || verdict() !== "all" ? "No alert matches" : "No alerts"}>
                  An alert appears when a rule stops something or a sensitive file is opened.
                </Empty>
              }
            >
              <ul class="rows">
                <For each={list().slice(0, show())}>
                  {(item) => (
                    <li>
                      <button class="row" onClick={() => setOpen(item)}>
                        <Icon name="watch" />
                        <span class="main">
                          <Target item={item} />
                          <span class="sub">
                            <span>{alarms[item.kind] ?? item.title}</span>
                            <Show when={item.times > 1}>
                              <span>{num(item.times)} times</span>
                            </Show>
                          </span>
                        </span>
                        <span class="end">
                          <Verdict value={item.decision} />
                          <Ago ts={item.last} />
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <More left={list().length - show()} go={() => setShow((value) => value + step)} />
            </Show>
          )}
        </Load>
      </Panel>
      <Show when={open()}>
        {(item) => (
          <Drawer title={alarms[item().kind] ?? item().title} close={() => setOpen(undefined)}>
            <Show when={item().cmd}>
              <pre>{item().cmd}</pre>
            </Show>
            <Facts
              rows={[
                ["Result", <Verdict value={item().decision} />],
                ["Last time", date(item().last)],
                ["Seen", item().times > 1 ? `${num(item().times)} times` : "Once"],
                ["Path", item().path],
                ["Host", item().host],
                ["Risk", `${item().risk} of 100`],
                ["Reasons", item().flags.map(words).join(", ")],
                ["Session", item().sessionID],
              ]}
            />
            <Show when={item().prompt}>
              <div>
                <h3>Prompt at the time</h3>
                <pre>{item().prompt}</pre>
              </div>
            </Show>
          </Drawer>
        )}
      </Show>
    </>
  )
}

function Sent() {
  const [open, setOpen] = createSignal<Packet>()
  const [show, setShow] = createSignal(step)
  const sent = useQuery(() => watchApi.context({ limit: 100 }), 10_000)
  const list = createMemo(() => packets(sent.data()?.events ?? []))

  return (
    <>
      <Panel
        class="flush"
        title="Context added to chats"
        note="Notes, memories and earlier messages that CyxCode put in front of a model, besides what you typed."
      >
        <Load of={sent} rows={6}>
          {() => (
            <Show
              when={list().length > 0}
              fallback={<Empty title="Nothing added yet">When CyxCode adds a note or a memory to a chat, you can read exactly what it sent here.</Empty>}
            >
              <ul class="rows">
                <For each={list().slice(0, show())}>
                  {(item) => (
                    <li>
                      <button class="row" onClick={() => setOpen(item)}>
                        <Icon name="chat" />
                        <span class="main">
                          <span class="top">{item.prompt || "No prompt recorded"}</span>
                          <span class="sub">
                            <span>{source(item.path)}</span>
                            <Show when={item.parts.length > 0}>
                              <span>{[...new Set(item.parts.map((part) => source(part.path)))].join(", ")}</span>
                            </Show>
                            <Show when={item.times > 1}>
                              <span>{num(item.times)} times</span>
                            </Show>
                          </span>
                        </span>
                        <span class="end">
                          <Show when={item.bytes !== undefined}>
                            <span class="none">{size(item.bytes!)}</span>
                          </Show>
                          <Ago ts={item.ts} />
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <More left={list().length - show()} go={() => setShow((value) => value + step)} />
            </Show>
          )}
        </Load>
      </Panel>
      <Show when={open()}>
        {(item) => (
          <Drawer title={`Sent to ${source(item().path)}`} close={() => setOpen(undefined)}>
            <Facts
              rows={[
                ["When", date(item().ts)],
                ["Sent", item().times > 1 ? `${num(item().times)} times for this prompt` : "Once"],
                ["Sources", item().parts.map((part) => `${source(part.path)}${part.bytes === undefined ? "" : ` (${size(part.bytes)})`}`).join(", ")],
                ["Size", item().bytes === undefined ? undefined : size(item().bytes!)],
                ["Session", item().sessionID],
              ]}
            />
            <Show when={item().prompt}>
              <div>
                <h3>Your prompt</h3>
                <pre>{item().prompt}</pre>
              </div>
            </Show>
            <div>
              <h3>What CyxCode added</h3>
              <Show when={item().text} fallback={<p class="none">Only the size was recorded.</p>}>
                <pre style={{ "max-height": "none" }}>{item().text}</pre>
              </Show>
            </div>
          </Drawer>
        )}
      </Show>
    </>
  )
}

function More(props: { left: number; go: () => void }) {
  return (
    <Show when={props.left > 0}>
      <button class="more" onClick={props.go}>
        Show {num(Math.min(step, props.left))} more
      </button>
    </Show>
  )
}

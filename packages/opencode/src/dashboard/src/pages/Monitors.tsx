import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useNavigate, useParams } from "@solidjs/router"
import { monitorsApi, type Monitor, type MonitorWrite } from "../api/client"
import { sseClient } from "../api/sse"
import { every, stage } from "../monitor"
import { act, Ago, Badge, date, Drawer, Empty, Facts, Icon, Load, num, Panel, Pick, plural, span, Sure, useQuery } from "../ui"

const tools = ["nmap", "nuclei", "nikto", "sslscan", "testssl", "whatweb", "ping", "dig", "whois"]

export default function Monitors() {
  const params = useParams()
  const go = useNavigate()
  const [adding, setAdding] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const all = useQuery(() => monitorsApi.list())
  for (const type of ["pentest.monitor.run_started", "pentest.monitor.run_completed", "pentest.monitor.run_failed"] as const)
    onCleanup(sseClient.on(type, () => void all.load()))
  const cur = createMemo(() => all.data()?.monitors.find((item) => item.id === params.id))

  const run = async <T,>(id: string, call: () => Promise<T>) => {
    setBusy(id)
    const out = await call()
    await all.load()
    setBusy(undefined)
    return out
  }

  return (
    <>
      <Panel
        class="flush"
        title="Monitors"
        note="Scans that repeat. They only run while CyxCode is open, and only scan what you are allowed to test."
        side={
          <button class="btn main" onClick={() => setAdding(true)}>
            Add a monitor
          </button>
        }
      >
        <Load of={all} rows={3}>
          {(data) => (
            <Show when={data().monitors.length > 0} fallback={<Empty title="No monitors">Add one to scan a host on a schedule and hear about anything new.</Empty>}>
              <ul class="rows">
                <For each={data().monitors}>
                  {(item) => (
                    <li>
                      <button class="row" onClick={() => go(`/monitors/${item.id}`, { scroll: false })}>
                        <Icon name="watch" />
                        <span class="main">
                          <span class="top">{item.name}</span>
                          <span class="sub">
                            <span>{item.tools.map((tool) => tool.tool).join(", ")}</span>
                            <span>{item.targets.join(", ")}</span>
                            <span>{every(item)}</span>
                          </span>
                        </span>
                        <span class="end">
                          <Badge tone={busy() === item.id ? "info" : stage(item).tone}>{busy() === item.id ? "Working" : stage(item).label}</Badge>
                          <Show when={item.lastRunAt} fallback={<span class="ago">Never run</span>}>
                            <Ago ts={item.lastRunAt!} />
                          </Show>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Load>
      </Panel>
      <Show when={cur()}>
        {(item) => (
          <Detail
            item={item()}
            busy={busy() === item().id}
            close={() => go("/monitors", { scroll: false })}
            now={() => run(item().id, () => act(monitorsApi.triggerRun(item().id), "Run finished"))}
            status={(status) => void run(item().id, () => act(monitorsApi.update(item().id, { status }), status === "active" ? "Monitor resumed" : "Monitor paused"))}
            remove={() =>
              void run(item().id, async () => {
                if (await act(monitorsApi.delete(item().id), "Monitor deleted")) go("/monitors", { scroll: false })
              })
            }
          />
        )}
      </Show>
      <Show when={adding()}>
        <Editor
          busy={!!busy()}
          close={() => setAdding(false)}
          save={async (form) => {
            if (await run("new", () => act(monitorsApi.create(form), "Monitor added"))) setAdding(false)
          }}
        />
      </Show>
    </>
  )
}

function Detail(props: {
  item: Monitor
  busy: boolean
  close: () => void
  now: () => Promise<unknown>
  status: (status: "active" | "paused") => void
  remove: () => void
}) {
  const runs = useQuery(() => monitorsApi.listRuns(props.item.id, 20))
  const at = () => stage(props.item)
  return (
    <Drawer
      title={props.item.name}
      close={props.close}
      foot={
        <>
          <button class="btn main" disabled={props.busy} onClick={() => void props.now().then(() => runs.load())}>
            {props.busy ? "Working..." : "Run now"}
          </button>
          <Show when={at().id === "on"}>
            <button class="btn" disabled={props.busy} onClick={() => props.status("paused")}>
              Pause
            </button>
          </Show>
          <Show when={["off", "idle", "error"].includes(at().id)}>
            <button class="btn" disabled={props.busy} onClick={() => props.status("active")}>
              Resume
            </button>
          </Show>
          <Sure ask="Delete it for good?" disabled={props.busy} go={props.remove}>
            Delete
          </Sure>
        </>
      }
    >
      <div classList={{ note: true, warn: at().tone === "warn", bad: at().tone === "bad" }}>
        {at().note}
        <Show when={at().id === "idle"}> If a run is overdue, it starts right away.</Show>
      </div>
      <Facts
        rows={[
          ["About", props.item.description],
          ["Targets", props.item.targets.join(", ")],
          ["Tools", props.item.tools.map((tool) => [tool.tool, tool.args].filter(Boolean).join(" ")).join("; ")],
          ["Schedule", every(props.item)],
          ["Runs", props.item.schedule.maxRuns ? `${num(props.item.runCount)} of ${num(props.item.schedule.maxRuns)}` : num(props.item.runCount)],
          ["Alerts", props.item.alerts.enabled ? `New findings rated ${props.item.alerts.minSeverity} or worse` : "Off"],
        ]}
      />
      <div>
        <h3>Latest runs</h3>
        <Load of={runs} rows={2}>
          {(data) => (
            <Show when={data().runs.length > 0} fallback={<p class="none">It has not run yet.</p>}>
              <ul class="rows">
                <For each={data().runs.toSorted((a, b) => b.startTime - a.startTime)}>
                  {(item) => (
                    <li style={{ padding: "10px 0" }}>
                      <div class="cap" style={{ margin: 0, padding: 0, border: 0 }}>
                        <span>
                          {date(item.startTime)}
                          <br />
                          <span class="none">
                            {item.error ?? `${plural(item.newFindingIDs.length, "new finding")}, ${num(item.resolvedFindingIDs.length)} gone`}
                            {item.endTime ? `, took ${span(item.endTime - item.startTime)}` : ""}
                          </span>
                        </span>
                        <Badge tone={item.status === "completed" ? "good" : item.status === "running" ? "info" : "bad"}>
                          {{ completed: "Finished", running: "Running", failed: "Failed", cancelled: "Cancelled" }[item.status]}
                        </Badge>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Load>
      </div>
    </Drawer>
  )
}

function Editor(props: { busy: boolean; close: () => void; save: (form: MonitorWrite) => void }) {
  const [form, setForm] = createStore({ name: "", targets: "", tool: "nmap", args: "", hours: "24" as "1" | "6" | "24" | "168", level: "low", on: true })
  const targets = () =>
    form.targets
      .split(/[\n,]/)
      .map((item) => item.trim())
      .filter(Boolean)
  return (
    <Drawer
      title="Add a monitor"
      close={props.close}
      foot={
        <button
          class="btn main"
          disabled={props.busy || !form.name.trim() || !form.tool.trim() || targets().length === 0}
          onClick={() =>
            props.save({
              name: form.name.trim(),
              targets: targets(),
              tools: [{ tool: form.tool.trim(), ...(form.args.trim() && { args: form.args.trim() }), createFindings: true }],
              schedule: { type: "interval", intervalMs: Number(form.hours) * 3_600_000 },
              alerts: { enabled: true, minSeverity: form.level, newFindingsOnly: true, channels: ["bus"] },
              status: form.on ? "active" : "paused",
            })
          }
        >
          Add monitor
        </button>
      }
    >
      <div class="form">
        <label class="field">
          <span>Name</span>
          <input value={form.name} placeholder="Home server" onInput={(event) => setForm("name", event.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Hosts to scan</span>
          <textarea rows="3" placeholder="192.168.1.10" value={form.targets} onInput={(event) => setForm("targets", event.currentTarget.value)} />
          <small>One per line. Only add systems you own or have permission to test.</small>
        </label>
        <div class="pair">
          <label class="field">
            <span>Tool</span>
            <input list="tools" value={form.tool} onInput={(event) => setForm("tool", event.currentTarget.value)} />
            <datalist id="tools">
              <For each={tools}>{(item) => <option value={item} />}</For>
            </datalist>
            <small>It must be installed on this computer.</small>
          </label>
          <label class="field">
            <span>Extra options</span>
            <input class="mono" value={form.args} onInput={(event) => setForm("args", event.currentTarget.value)} />
          </label>
        </div>
        <div class="pair">
          <label class="field">
            <span>How often</span>
            <Pick
              label="How often"
              value={form.hours}
              items={
                [
                  ["1", "Every hour"],
                  ["6", "Every 6 hours"],
                  ["24", "Every day"],
                  ["168", "Every week"],
                ] as const
              }
              pick={(value) => setForm("hours", value)}
            />
          </label>
          <label class="field">
            <span>Alert me from</span>
            <Pick
              label="Alert me from"
              value={form.level}
              items={[
                ["low", "Low"],
                ["medium", "Medium"],
                ["high", "High"],
                ["critical", "Critical"],
              ]}
              pick={(value) => setForm("level", value)}
            />
          </label>
        </div>
        <label class="tick">
          <input type="checkbox" checked={form.on} onChange={(event) => setForm("on", event.currentTarget.checked)} />
          Start the schedule now
        </label>
      </div>
    </Drawer>
  )
}

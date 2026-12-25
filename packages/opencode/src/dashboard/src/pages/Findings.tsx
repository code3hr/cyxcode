import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { A, useNavigate, useParams } from "@solidjs/router"
import { findingsApi, type Finding } from "../api/client"
import { sseClient } from "../api/sse"
import { act, Ago, Badge, date, Drawer, Empty, Facts, levels, Load, num, Panel, Pick, plural, save, Search, Severity, Sure, useQuery, type Level } from "../ui"

const states = {
  open: { label: "Open", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "bad" },
  mitigated: { label: "Fixed", tone: "good" },
  false_positive: { label: "Not a problem", tone: undefined },
} as const
type State = keyof typeof states

const services: Record<string, string> = { dependency: "Dependency", "code-pattern": "Code or config" }
const clean = (item: Finding) => item.title.replace(/ dependency vulnerability$/, "")
const folder = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
const active = (item: Finding) => item.status === "open" || item.status === "confirmed"

function report(list: Finding[]) {
  const line = (text: string) => text.replaceAll(/\s*\n\s*/g, " ")
  const parts = levels.flatMap((level) => {
    const items = list.filter((item) => item.severity === level)
    if (items.length === 0) return []
    return [
      `## ${level[0]!.toUpperCase()}${level.slice(1)} (${items.length})`,
      ...items.map((item) =>
        [
          `### ${line(clean(item))}`,
          "",
          `- Status: ${states[item.status].label}`,
          `- Where: ${item.target}${item.port ? `:${item.port}` : ""}`,
          ...(item.cve?.length ? [`- CVE: ${item.cve.join(", ")}`] : []),
          `- First seen: ${new Date(item.createdAt).toISOString().slice(0, 10)}`,
          "",
          item.description,
          ...(item.remediation ? ["", `Fix: ${line(item.remediation)}`] : []),
          ...(item.references?.length ? ["", ...item.references.map((link) => `- ${link}`)] : []),
        ].join("\n"),
      ),
    ]
  })
  return [`# Security findings`, `${plural(list.length, "finding")}, exported ${new Date().toISOString().slice(0, 10)}`, ...parts].join("\n\n") + "\n"
}

export default function Findings() {
  const params = useParams()
  const go = useNavigate()
  const [text, setText] = createSignal("")
  const [level, setLevel] = createSignal<Level | "all">("all")
  const [state, setState] = createSignal<State | "active" | "all">("active")
  const [target, setTarget] = createSignal("all")
  const [show, setShow] = createSignal(50)
  const [busy, setBusy] = createSignal(false)
  const all = useQuery(() => findingsApi.list())

  for (const type of ["pentest.scan_completed", "pentest.monitor.run_completed"] as const) onCleanup(sseClient.on(type, () => void all.load()))

  const items = () => all.data()?.findings ?? []
  const targets = createMemo(() => [...new Set(items().map((item) => item.target))])
  const scoped = createMemo(() =>
    items().filter(
      (item) =>
        (state() === "all" || (state() === "active" ? active(item) : item.status === state())) &&
        (target() === "all" || item.target === target()) &&
        (!text() || [item.title, item.description, item.evidence, ...(item.cve ?? [])].some((part) => part?.toLowerCase().includes(text().toLowerCase()))),
    ),
  )
  const list = createMemo(() =>
    scoped()
      .filter((item) => level() === "all" || item.severity === level())
      .toSorted((a, b) => levels.indexOf(a.severity) - levels.indexOf(b.severity) || clean(a).localeCompare(clean(b))),
  )
  const cur = createMemo(() => items().find((item) => item.id === params.id))
  const filtered = () => !!text() || level() !== "all" || target() !== "all" || state() !== "active"

  const mark = async (item: Finding, status: State) => {
    setBusy(true)
    if (await act(findingsApi.update(item.id, { status }), `Marked as "${states[status].label}"`)) await all.load()
    setBusy(false)
  }

  return (
    <>
      <Show when={items().length > 0}>
        <div class="segment" role="group" aria-label="Severity" style={{ "flex-wrap": "wrap", "justify-self": "start" }}>
          <button aria-pressed={level() === "all"} onClick={() => setLevel("all")}>
            All <span class="count">{num(scoped().length)}</span>
          </button>
          <For each={levels}>
            {(item) => (
              <button aria-pressed={level() === item} onClick={() => setLevel(item)}>
                <Severity level={item} /> <span class="count">{num(scoped().filter((row) => row.severity === item).length)}</span>
              </button>
            )}
          </For>
        </div>
        <div class="tools">
          <Search label="Find by name, CVE or text" input={setText} />
          <Pick
            label="Status"
            value={state()}
            items={[["active", "Still open"], ["all", "Any status"], ...Object.entries(states).map(([id, item]) => [id as State, item.label] as const)]}
            pick={setState}
          />
          <Show when={targets().length > 1}>
            <Pick label="Target" value={target()} items={[["all", "All targets"], ...targets().map((item) => [item, folder(item)] as const)]} pick={setTarget} />
          </Show>
          <button class="btn" disabled={list().length === 0} onClick={() => save("security-findings.md", "text/markdown", report(list()))}>
            Export report
          </button>
          <button class="btn" disabled={list().length === 0} onClick={() => save("security-findings.json", "application/json", JSON.stringify(list(), null, 2))}>
            Export JSON
          </button>
        </div>
      </Show>
      <Panel class="flush">
        <Load of={all} rows={8}>
          {() => (
            <Show
              when={list().length > 0}
              fallback={
                <Show
                  when={items().length > 0}
                  fallback={
                    <Empty title="No findings">
                      <A href="/scans">Scan this project</A> to check its dependencies and code.
                    </Empty>
                  }
                >
                  <Empty title={filtered() ? "Nothing matches these filters" : "Everything found is dealt with"} />
                </Show>
              }
            >
              <ul class="rows">
                <For each={list().slice(0, show())}>
                  {(item) => (
                    <li>
                      <button class="row" onClick={() => go(`/findings/${item.id}`, { scroll: false })}>
                        <Severity level={item.severity} bare />
                        <span class="main">
                          <span class="top">{clean(item)}</span>
                          <span class="sub">
                            <span>{item.severity[0]!.toUpperCase() + item.severity.slice(1)}</span>
                            <span>{services[item.service ?? ""] ?? item.service ?? "Scan"}</span>
                            <span title={item.target}>{folder(item.target)}</span>
                            <Show when={item.cve?.length}>
                              <span>{item.cve!.slice(0, 2).join(", ")}</span>
                            </Show>
                          </span>
                        </span>
                        <span class="end">
                          <Show when={item.status !== "open"}>
                            <Badge tone={states[item.status].tone}>{states[item.status].label}</Badge>
                          </Show>
                          <Ago ts={item.createdAt} />
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={list().length > show()}>
                <button class="more" onClick={() => setShow((value) => value + 50)}>
                  Show {num(Math.min(50, list().length - show()))} more
                </button>
              </Show>
            </Show>
          )}
        </Load>
      </Panel>

      <Show when={cur()}>
        {(item) => (
          <Drawer
            title={clean(item())}
            close={() => go("/findings", { scroll: false })}
            foot={
              <>
                <Pick
                  label="Status"
                  value={item().status}
                  disabled={busy()}
                  items={Object.entries(states).map(([id, value]) => [id as State, value.label] as const)}
                  pick={(value) => void mark(item(), value)}
                />
                <Show when={active(item())}>
                  <button class="btn main" disabled={busy()} onClick={() => void mark(item(), "mitigated")}>
                    Mark as fixed
                  </button>
                </Show>
                <Show when={(item().seen ?? 1) === 1}>
                  <Sure
                    ask="Delete it for good?"
                    disabled={busy()}
                    go={async () => {
                      if (await act(findingsApi.delete(item().id), "Finding deleted")) {
                        go("/findings", { scroll: false })
                        await all.load()
                      }
                    }}
                  >
                    Delete
                  </Sure>
                </Show>
              </>
            }
          >
            <p>{item().description}</p>
            <Facts
              rows={[
                ["Severity", <Severity level={item().severity} />],
                ["Where", `${item().target}${item().port ? `:${item().port}` : ""}`],
                ["CVE", item().cve?.join(", ")],
                ["First seen", date(item().createdAt)],
                ["Changed", item().updatedAt && date(item().updatedAt!)],
                ["Found by", (item().seen ?? 1) > 1 ? plural(item().seen!, "scan") : undefined],
              ]}
            />
            <Show when={item().remediation}>
              <div>
                <h3>How to fix it</h3>
                <p>{item().remediation}</p>
              </div>
            </Show>
            <Show when={item().evidence}>
              <div>
                <h3>Evidence</h3>
                <pre>{item().evidence}</pre>
              </div>
            </Show>
            <Show when={item().references?.length}>
              <div>
                <h3>Read more</h3>
                <ul class="form" style={{ gap: "4px" }}>
                  <For each={item().references!.filter((link) => /^https?:\/\//.test(link))}>
                    {(link) => (
                      <li>
                        <a href={link} target="_blank" rel="noreferrer" style={{ "overflow-wrap": "anywhere" }}>
                          {link.replace(/^https?:\/\//, "")}
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </Show>
          </Drawer>
        )}
      </Show>
    </>
  )
}

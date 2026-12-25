import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { A, useNavigate, useParams } from "@solidjs/router"
import { scansApi, vulnApi, type ScanResult, type VulnArtifactSummary } from "../api/client"
import { sseClient } from "../api/sse"
import { act, Ago, Badge, date, Drawer, Empty, Facts, Icon, Load, num, Panel, Path, plural, save, span, useQuery } from "../ui"

const types: Record<ScanResult["scanType"], string> = {
  port: "Open ports",
  service: "Services",
  vuln: "Project scan",
  web: "Web scan",
  custom: "Tool",
}

type Raw = {
  dependency?: { packageCount?: number; findingCount?: number }
  code?: { filesScanned?: number; findingCount?: number }
  gate?: { failOn: string; passed: boolean; blocked: number }
}

function parse(scan: ScanResult): Raw | undefined {
  if (scan.scanType !== "vuln" || !scan.rawOutput) return
  try {
    return JSON.parse(scan.rawOutput) as Raw
  } catch {
    return
  }
}

const found = (raw?: Raw) => (raw ? (raw.dependency?.findingCount ?? 0) + (raw.code?.findingCount ?? 0) : undefined)

const files: Record<VulnArtifactSummary["format"], string> = {
  html: "Web page",
  json: "JSON",
  sarif: "SARIF, for code hosts",
  cyclonedx: "CycloneDX parts list",
}

export default function Scans() {
  const params = useParams()
  const go = useNavigate()
  const [busy, setBusy] = createSignal(false)
  const all = useQuery(() => scansApi.list({ limit: 100 }))
  onCleanup(sseClient.on("pentest.scan_completed", () => void all.load()))
  const cur = createMemo(() => all.data()?.scans.find((item) => item.id === params.id))

  const run = async () => {
    setBusy(true)
    const out = await act(vulnApi.scan({ minSeverity: "low", failOnSeverity: "high", createFindings: true }))
    setBusy(false)
    if (!out) return
    await all.load()
    go(`/scans/${out.scan.id}`, { scroll: false })
  }

  return (
    <>
      <Panel
        title="Scan this project"
        note="Looks for known problems in the project's dependencies, and for risky code and settings. Package names and versions are checked against a public list of vulnerabilities."
        side={
          <button class="btn main" disabled={busy()} onClick={() => void run()}>
            {busy() ? "Scanning..." : "Start scan"}
          </button>
        }
      >
        <Show when={busy()}>
          <div class="skeleton" aria-label="Scanning">
            <i style={{ height: "6px", width: "100%" }} />
          </div>
        </Show>
      </Panel>
      <Panel class="flush" title="Earlier scans">
        <Load of={all} rows={5}>
          {(data) => (
            <Show when={data().scans.length > 0} fallback={<Empty title="No scans yet">Results stay on this computer.</Empty>}>
              <ul class="rows">
                <For each={data().scans}>
                  {(item) => {
                    const raw = parse(item)
                    return (
                      <li>
                        <button class="row" onClick={() => go(`/scans/${item.id}`, { scroll: false })}>
                          <Icon name="shield" />
                          <span class="main">
                            <Path value={item.target} />
                            <span class="sub">
                              <span>{types[item.scanType]}</span>
                              <Show when={item.scanType !== "vuln"}>
                                <span>{item.command.split(" ")[0]}</span>
                              </Show>
                              <Show when={item.endTime}>
                                <span>took {span(item.endTime! - item.startTime)}</span>
                              </Show>
                            </span>
                          </span>
                          <span class="end">
                            <Show when={found(raw) !== undefined}>
                              <Badge tone={found(raw) ? "warn" : "good"}>{found(raw) ? plural(found(raw)!, "finding") : "Nothing found"}</Badge>
                            </Show>
                            <Show when={!item.endTime}>
                              <Badge tone="info">Not finished</Badge>
                            </Show>
                            <Ago ts={item.startTime} />
                          </span>
                        </button>
                      </li>
                    )
                  }}
                </For>
              </ul>
            </Show>
          )}
        </Load>
      </Panel>
      <Show when={cur()}>{(item) => <Detail scan={item()} close={() => go("/scans", { scroll: false })} />}</Show>
    </>
  )
}

function Detail(props: { scan: ScanResult; close: () => void }) {
  const raw = createMemo(() => parse(props.scan))
  const list = useQuery(() => scansApi.artifacts(props.scan.id))
  const ports = createMemo(() => props.scan.hosts.flatMap((host) => host.ports.map((port) => ({ ...port, host: host.hostname ?? host.address }))))

  const take = async (id: string) => {
    const out = await act(vulnApi.artifact(id))
    if (!out) return
    const item = out.artifact
    save(item.name, item.format === "html" ? "text/html" : "application/json", item.content ?? JSON.stringify(item.sarif ?? item.document ?? item.report, null, 2))
  }

  return (
    <Drawer title={types[props.scan.scanType]} close={props.close}>
      <Show when={props.scan.summary}>
        <p>{props.scan.summary}</p>
      </Show>
      <Show when={found(raw())}>
        <p>
          <A href="/findings">Go to the findings</A>
        </p>
      </Show>
      <Facts
        rows={[
          ["Target", props.scan.target],
          ["Command", props.scan.command],
          ["Started", date(props.scan.startTime)],
          ["Took", props.scan.endTime ? span(props.scan.endTime - props.scan.startTime) : "Not finished"],
          ["Packages", raw()?.dependency?.packageCount === undefined ? undefined : num(raw()!.dependency!.packageCount!)],
          ["Files", raw()?.code?.filesScanned === undefined ? undefined : num(raw()!.code!.filesScanned!)],
          [
            "Check",
            raw()?.gate && (
              <Badge tone={raw()!.gate!.passed ? "good" : "bad"}>
                {raw()!.gate!.passed ? `Nothing rated ${raw()!.gate!.failOn} or worse` : `${num(raw()!.gate!.blocked)} rated ${raw()!.gate!.failOn} or worse`}
              </Badge>
            ),
          ],
        ]}
      />
      <Show when={ports().length > 0}>
        <div class="md">
          <h3 style={{ "margin-top": 0 }}>Ports</h3>
          <div class="wide">
            <table>
              <thead>
                <tr>
                  <th>Host</th>
                  <th>Port</th>
                  <th>State</th>
                  <th>Service</th>
                </tr>
              </thead>
              <tbody>
                <For each={ports()}>
                  {(port) => (
                    <tr>
                      <td>{port.host}</td>
                      <td>
                        {port.portid}/{port.protocol}
                      </td>
                      <td>{port.state}</td>
                      <td>{[port.service?.name, port.service?.version].filter(Boolean).join(" ")}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </div>
      </Show>
      <Show when={list.data()?.artifacts.length}>
        <div>
          <h3>Reports to download</h3>
          <div class="acts">
            <For each={list.data()!.artifacts}>
              {(item) => (
                <button class="btn small" onClick={() => void take(item.id)}>
                  {files[item.format]}
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
      <Show when={props.scan.scanType !== "vuln" && props.scan.rawOutput}>
        <div>
          <h3>Output</h3>
          <pre>{props.scan.rawOutput}</pre>
        </div>
      </Show>
    </Drawer>
  )
}

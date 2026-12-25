import { createMemo, createSignal, For, Show } from "solid-js"
import { A } from "@solidjs/router"
import { cyxApi, monitorsApi, statsApi, watchApi } from "../api/client"
import { stage } from "../monitor"
import { Ago, Badge, Bars, compact, Empty, Head, Icon, Load, num, Panel, plural, Segment, Stat, useQuery, type IconName } from "../ui"
import { Activity, alarms, during, groups, periods, Target, Verdict, type Period } from "../watch"

const spans: Record<Period, number> = { "1h": 3.6e6, "1d": 8.64e7, "7d": 6.048e8, "30d": 2.592e9, all: Infinity }

export default function Overview() {
  const [period, setPeriod] = createSignal<Period>("7d")
  const report = useQuery(() => watchApi.report(period()))
  const alerts = useQuery(() => watchApi.alerts(200))
  const stats = useQuery(() => statsApi.overview())
  const monitors = useQuery(() => monitorsApi.list())
  const usage = useQuery(() => cyxApi.usage(period()))

  const lead = () => {
    const out = report.data()?.report
    if (!out) return "Reading what CyxCode recorded."
    const time = during[out.period.name]
    if (out.active === 0) return `Nothing recorded in ${time}.`
    return `In ${time}, CyxCode recorded ${plural(out.active, "action")}. ${out.risky ? num(out.risky) : "None"} ${out.risky === 1 ? "was" : "were"} flagged, with ${out.alerts ? plural(out.alerts, "alert") : "no alerts"}.`
  }

  const recent = createMemo(() =>
    groups((alerts.data()?.alerts ?? []).filter((item) => item.ts > Date.now() - spans[period()])).slice(0, 5),
  )

  const todo = createMemo(() => {
    const out: { icon: IconName; text: string; more: string; href: string }[] = []
    const open = stats.data()?.findings.openCriticalHigh ?? 0
    if (open)
      out.push({
        icon: "shield",
        text: `${plural(open, "serious finding")} still open`,
        more: "Rated critical or high in security scans, across all your projects",
        href: "/findings",
      })
    for (const item of monitors.data()?.monitors ?? []) {
      const at = stage(item)
      if (at.id === "idle" || at.id === "error")
        out.push({ icon: "shield", text: `Monitor "${item.name}": ${at.label.toLowerCase()}`, more: at.note, href: `/monitors/${item.id}` })
    }
    return out
  })

  return (
    <div class="page">
      <Head title="Overview" lead={lead()}>
        <Segment label="Period" value={period()} items={periods} pick={setPeriod} />
      </Head>

      <Show when={todo().length > 0}>
        <Panel class="flush" title="Needs your attention">
          <ul class="rows">
            <For each={todo()}>
              {(item) => (
                <li>
                  <A class="row" href={item.href}>
                    <Icon name={item.icon} />
                    <span class="main">
                      <span class="top">{item.text}</span>
                      <span class="sub">{item.more}</span>
                    </span>
                    <span class="end">
                      <Badge tone="warn">Review</Badge>
                    </span>
                  </A>
                </li>
              )}
            </For>
          </ul>
        </Panel>
      </Show>

      <Panel
        title="Activity"
        note="Files, commands, web requests and memory, without CyxCode's own housekeeping."
        side={
          <div class="legend">
            <span class="flag">Flagged</span>
            <span>Not flagged</span>
          </div>
        }
      >
        <Load of={report}>
          {(data) => (
            <Show
              when={data().report.active > 0}
              fallback={<Empty title={`Nothing in ${during[data().report.period.name]}`}>Choose a longer period, or start a chat.</Empty>}
            >
              <Activity report={data().report} />
            </Show>
          )}
        </Load>
      </Panel>

      <div class="grid">
        <Panel class="flush" title="Latest alerts" side={<A href="/watch/alerts">All alerts</A>}>
          <Load of={alerts}>
            {() => (
              <Show when={recent().length > 0} fallback={<Empty title="No alerts in this period" />}>
                <ul class="rows">
                  <For each={recent()}>
                    {(item) => (
                      <li>
                        <A class="row" href="/watch/alerts">
                          <Icon name="watch" />
                          <span class="main">
                            <Target item={item} />
                            <span class="sub">
                              {alarms[item.kind]}
                              <Show when={item.times > 1}>
                                <span>{num(item.times)} times</span>
                              </Show>
                            </span>
                          </span>
                          <span class="end">
                            <Verdict value={item.decision} />
                            <Ago ts={item.last} />
                          </span>
                        </A>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            )}
          </Load>
        </Panel>

        <Panel title="Model use" side={<A href="/usage">Details</A>}>
          <Load of={usage}>
            {(data) => {
              const all = () => data().usage
              return (
                <Show when={all().totalSessions > 0} fallback={<Empty title="No chats in this period" />}>
                  <div class="page">
                  <div class="stats">
                    <Stat label="Sessions" value={all().totalSessions} />
                    <Stat
                      label="Tokens"
                      value={all().totalTokens.input + all().totalTokens.output + all().totalTokens.reasoning}
                      show={compact}
                      note="Without cached input"
                    />
                    <Stat label="Cost" value={all().totalCost} show={(value) => `$${value.toFixed(2)}`} />
                  </div>
                  <Bars
                    empty="No model was used in this period."
                    rows={Object.entries(all().modelUsage)
                      .map(([name, item]) => ({ name, value: item.messages, text: plural(item.messages, "reply", "replies") }))
                      .toSorted((a, b) => b.value - a.value)
                      .slice(0, 4)}
                  />
                  </div>
                </Show>
              )
            }}
          </Load>
        </Panel>
      </div>
    </div>
  )
}

import { createSignal, Show } from "solid-js"
import { cyxApi } from "../api/client"
import { Bars, compact, Empty, Head, Load, num, Panel, plural, Segment, Stat, useQuery } from "../ui"
import { during, periods, type Period } from "../watch"

const money = (value: number) => `$${value.toFixed(2)}`

export default function Usage() {
  const [period, setPeriod] = createSignal<Period>("30d")
  const usage = useQuery(() => cyxApi.usage(period()))
  const report = useQuery(() => cyxApi.report(period()))

  return (
    <div class="page">
      <Head title="Usage" lead="What this project's chats cost, and what CyxCode saved by recognising errors.">
        <Segment label="Period" value={period()} items={periods} pick={setPeriod} />
      </Head>

      <Load of={usage}>
        {(data) => {
          const all = () => data().usage
          return (
            <Show
              when={all().totalSessions > 0}
              fallback={
                <Panel>
                  <Empty title={`No chats in ${during[period()]}`}>Choose a longer period, or start a chat in this project.</Empty>
                </Panel>
              }
            >
              <Panel>
                <div class="stats">
                  <Stat label="Cost" value={all().totalCost} show={money} note="At the provider's prices" />
                  <Stat label="Sessions" value={all().totalSessions} note={plural(all().totalMessages, "message")} />
                  <Stat label="Sent to models" value={all().totalTokens.input} show={compact} note="Tokens, without cached ones" />
                  <Stat label="Written by models" value={all().totalTokens.output + all().totalTokens.reasoning} show={compact} note="Tokens, with reasoning" />
                  <Stat label="Read from cache" value={all().totalTokens.cache.read} show={compact} note="Tokens, usually cheaper" />
                </div>
              </Panel>
              <div class="grid">
                <Panel title="Models" note="Replies, tokens and cost for each model.">
                  <Bars
                    empty="No model replied in this period."
                    rows={Object.entries(all().modelUsage)
                      .map(([name, item]) => ({
                        name,
                        value: item.messages,
                        text: `${plural(item.messages, "reply", "replies")}, ${compact(item.tokens.input + item.tokens.output)} tokens, ${money(item.cost)}`,
                      }))
                      .toSorted((a, b) => b.value - a.value)
                      .slice(0, 10)}
                  />
                </Panel>
                <Panel title="Tools" note="How often the agent used each tool.">
                  <Bars
                    empty="No tool was used in this period."
                    rows={Object.entries(all().toolUsage)
                      .map(([name, value]) => ({ name, value }))
                      .toSorted((a, b) => b.value - a.value)
                      .slice(0, 10)}
                  />
                </Panel>
              </div>
            </Show>
          )
        }}
      </Load>

      <Panel title="Errors CyxCode already knew" note="When a command fails in a way CyxCode knows, it supplies the fix, so the model does not spend tokens working it out.">
        <Load of={report} rows={2}>
          {(data) => {
            const out = () => data().report
            return (
              <Show
                when={out().patterns.matches + out().patterns.misses > 0}
                fallback={<Empty title={`No failed commands in ${during[period()]}`}>Matches appear here as soon as CyxCode recognises an error.</Empty>}
              >
                <div class="page">
                  <div class="stats">
                    <Stat label="Tokens saved" value={out().tokens.saved} show={compact} note="Estimate" />
                    <Stat label="Errors recognised" value={out().patterns.matches} note={`${num(out().patterns.misses)} not recognised`} />
                    <Stat label="Recognised" value={out().patterns.hitRate * 100} show={(value) => `${Math.round(value)}%`} />
                    <Stat label="Patterns learned" value={out().patterns.learned} />
                  </div>
                  <Bars
                    empty=""
                    rows={out().patterns.top.map((item) => ({
                      name: item.id,
                      value: item.tokensSaved,
                      text: `${plural(item.matches, "match", "matches")}, ${compact(item.tokensSaved)} tokens`,
                    }))}
                  />
                </div>
              </Show>
            )
          }}
        </Load>
      </Panel>
    </div>
  )
}

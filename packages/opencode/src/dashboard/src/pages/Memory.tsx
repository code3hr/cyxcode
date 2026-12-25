import { createMemo, createSignal, For, Show } from "solid-js"
import { useSearchParams } from "@solidjs/router"
import { memoryApi, type MemoryEntry, type MemoryPreset } from "../api/client"
import { Markdown } from "../markdown"
import { act, Badge, Empty, Facts, Icon, Load, num, Panel, Pick, plural, save, Search, Sure, tell, useQuery } from "../ui"

type Privacy = NonNullable<MemoryEntry["privacy"]>

const privacy: Record<Privacy, { label: string; note: string; tone?: "good" | "warn" | "bad" }> = {
  public: { label: "Public", note: "Any chat may use it.", tone: "good" },
  private: { label: "Private", note: "Chats in this project may use it." },
  sensitive: { label: "Sensitive", note: "Encrypted on this computer. CyxCode asks before a chat uses it.", tone: "warn" },
  never_send: { label: "Never sent", note: "Encrypted on this computer and never given to a model.", tone: "bad" },
}

export default function Memory() {
  const [search, setSearch] = useSearchParams<{ id?: string }>()
  const [term, setTerm] = createSignal("")
  const [preset, setPreset] = createSignal<MemoryPreset["id"]>("balanced")
  const [busy, setBusy] = createSignal(false)
  const list = useQuery(() => memoryApi.list({ search: term() || undefined, limit: 100 }))
  const presets = useQuery(() => memoryApi.presets())
  const items = () => list.data()?.entries ?? []
  const id = createMemo(() => search.id || items()[0]?.id || "")

  const run = async <T,>(call: () => Promise<T>) => {
    setBusy(true)
    const out = await call()
    await list.load()
    setBusy(false)
    return out
  }

  return (
    <>
      <div class="split" classList={{ open: !!search.id }}>
        <Panel class="flush list">
          <Search label="Find a memory" input={setTerm} />
          <div class="slot">
            <Load of={list} rows={5}>
              {() => (
                <Show
                  when={items().length > 0}
                  fallback={<Empty title={term() ? "No memory matches" : "Nothing remembered yet"}>{term() ? "" : "Ask CyxCode in a chat to remember something about this project."}</Empty>}
                >
                  <ul class="rows">
                    <For each={items()}>
                      {(item) => (
                        <li>
                          <button class="row" aria-current={item.id === id() ? "true" : undefined} onClick={() => setSearch({ id: item.id })}>
                            <span class="main">
                              <span>{item.summary || item.id}</span>
                              <span class="sub">{privacy[item.privacy ?? "private"].label}</span>
                            </span>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              )}
            </Load>
          </div>
        </Panel>
        <Panel class="read">
          <Show when={id()} fallback={<Empty title="Nothing to show" />}>
            <Page id={id()} busy={busy()} run={run} back={() => setSearch({ id: undefined })} />
          </Show>
        </Panel>
      </div>

      <Panel title="Set privacy for all memories" note={presets.data()?.presets.find((item) => item.id === preset())?.description.replaceAll("never_send", "never sent")}>
        <div class="acts">
          <Pick
            label="Privacy preset"
            value={preset()}
            items={(presets.data()?.presets ?? []).map((item) => [item.id, item.name] as const)}
            pick={setPreset}
          />
          <Sure
            ask={`Change ${plural(items().length, "memory", "memories")}?`}
            disabled={busy() || items().length === 0}
            go={() =>
              void run(async () => {
                const out = await act(memoryApi.applyPreset(preset()))
                if (out) tell(`${plural(out.updated, "memory", "memories")} changed`)
              })
            }
          >
            Apply to all
          </Sure>
        </div>
      </Panel>
    </>
  )
}

function Page(props: { id: string; busy: boolean; run: <T>(call: () => Promise<T>) => Promise<T>; back: () => void }) {
  const doc = useQuery(() => memoryApi.get(props.id))
  return (
    <>
      <button class="btn small back" onClick={props.back}>
        <Icon name="back" /> All memories
      </button>
      <Load of={doc} rows={6}>
        {(data) => {
          const item = () => data().entry
          const level = (): Privacy => item().privacy ?? "private"
          return (
            <article class="page">
              <div class="cap" style={{ margin: 0 }}>
                <h2>{item().summary || item().id}</h2>
                <Badge tone={privacy[level()].tone}>{privacy[level()].label}</Badge>
              </div>
              <Facts
                rows={[
                  ["Tags", item().tags.join(", ")],
                  ["Saved", item().created],
                  ["Used", `${num(item().accessCount)} times, last on ${item().accessed}`],
                  ["File", item().file],
                ]}
              />
              <Markdown text={data().content} />
              <div class="field">
                <span>Privacy</span>
                <div class="acts">
                  <Pick
                    label="Privacy"
                    value={level()}
                    disabled={props.busy}
                    items={Object.entries(privacy).map(([key, value]) => [key as Privacy, value.label] as const)}
                    pick={(next) =>
                      void props.run(async () => {
                        const out = await act(memoryApi.update(item().id, { privacy: next }))
                        if (!out) return doc.load()
                        const real = out.entry.privacy ?? "private"
                        tell(real === next ? "Privacy changed" : `Kept as "${privacy[real].label}", because it mentions a password, key or token`,
                        )
                        await doc.load()
                      })
                    }
                  />
                  <button
                    class="btn"
                    onClick={async () => {
                      const out = await act(memoryApi.export(item().id))
                      if (out) save(out.entry.file, "text/markdown", out.content)
                    }}
                  >
                    Download
                  </button>
                  <Sure
                    ask="Forget it for good?"
                    disabled={props.busy}
                    go={() =>
                      void props.run(async () => {
                        if (await act(memoryApi.delete(item().id), "Memory deleted")) props.back()
                      })
                    }
                  >
                    Delete
                  </Sure>
                </div>
                <small>{privacy[level()].note}</small>
              </div>
            </article>
          )
        }}
      </Load>
    </>
  )
}

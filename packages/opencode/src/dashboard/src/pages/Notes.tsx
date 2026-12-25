import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { A, useSearchParams } from "@solidjs/router"
import { wikiApi, type WikiPage } from "../api/client"
import { Markdown } from "../markdown"
import { act, Ago, Drawer, Empty, Icon, Load, num, Panel, plural, Search, Sure, tell, useQuery } from "../ui"

const body = (text: string) =>
  text
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .replace(/^\s*#\s+.+\r?\n?/, "")
    .trim()

export default function Notes() {
  const [search, setSearch] = useSearchParams<{ id?: string }>()
  const [term, setTerm] = createSignal("")
  const [edit, setEdit] = createSignal<{ page?: WikiPage; text: string }>()
  const [busy, setBusy] = createSignal(false)
  const list = useQuery(() => wikiApi.list({ search: term() || undefined, limit: 100 }))
  const pages = () => list.data()?.pages ?? []
  const id = createMemo(() => search.id || pages()[0]?.id || "")
  // A note keeps its id when it is edited, so saving has to ask for the text again.
  const [saved, setSaved] = createSignal(0)

  // A project opened for the first time has not been read yet.
  const [read, setRead] = createSignal(false)
  createEffect(() => {
    if (read() || term() || list.busy() || list.data()?.total !== 0) return
    setRead(true)
    void wikiApi.rebuild().then(list.load)
  })

  const open = async (next?: string) => {
    setSaved((value) => value + 1)
    await list.load()
    setSearch({ id: next })
  }

  const store = async (form: { title: string; body: string; tags: string[] }) => {
    setBusy(true)
    const page = edit()?.page
    const out = await act(page ? wikiApi.update(page.id, form) : wikiApi.create(form), "Note saved")
    setBusy(false)
    if (!out) return
    setEdit(undefined)
    await open(out.page.id)
  }

  const remove = async (page: WikiPage) => {
    if (await act(wikiApi.delete(page.id), "Note deleted")) await open(undefined)
  }

  const scan = async () => {
    setBusy(true)
    const out = await act(wikiApi.rebuild())
    setBusy(false)
    if (!out) return
    tell(`Read ${plural(out.pages, "page")} again`)
    setSaved((value) => value + 1)
    await list.load()
  }

  return (
    <>
      <div class="tools">
        <button class="btn main" onClick={() => setEdit({ text: "" })}>
          New note
        </button>
        <button class="btn" disabled={busy()} onClick={() => void scan()}>
          Read files again
        </button>
      </div>
      <div class="split" classList={{ open: !!search.id }}>
        <Panel class="flush list">
          <Search label="Find a page" input={setTerm} />
          <div class="slot">
            <Load of={list} rows={8}>
              {() => (
                <Show when={pages().length > 0} fallback={<Empty title={term() ? "No page matches" : "No pages yet"}>{term() ? "" : "Write a note, or add Markdown files to the project."}</Empty>}>
                  <ul class="rows">
                    <For each={pages()}>
                      {(page) => (
                        <li>
                          <button class="row" aria-current={page.id === id() ? "true" : undefined} onClick={() => setSearch({ id: page.id })}>
                            <span class="main">
                              <span class="top">{page.title}</span>
                              <span class="sub">
                                <span class="top">{page.kind === "wiki" ? "Note" : page.path}</span>
                              </span>
                            </span>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                  <Show when={(list.data()?.total ?? 0) > pages().length}>
                    <p class="none" style={{ padding: "14px 18px" }}>
                      {num(list.data()!.total - pages().length)} more. Search to find them.
                    </p>
                  </Show>
                </Show>
              )}
            </Load>
          </div>
        </Panel>
        <Panel class="read">
          <Show when={id()} fallback={<Empty title="Nothing selected" />}>
            <Page
              id={id()}
              saved={saved()}
              busy={busy()}
              back={() => setSearch({ id: undefined })}
              edit={(page, text) => setEdit({ page, text })}
              remove={remove}
              names={new Map(pages().map((page) => [page.id, page.title]))}
            />
          </Show>
        </Panel>
      </div>
      <Show when={edit()}>{(item) => <Editor page={item().page} text={item().text} busy={busy()} close={() => setEdit(undefined)} save={store} />}</Show>
    </>
  )
}

function Page(props: {
  id: string
  saved: number
  busy: boolean
  names: Map<string, string>
  back: () => void
  edit: (page: WikiPage, text: string) => void
  remove: (page: WikiPage) => void
}) {
  const doc = useQuery(() => {
    props.saved
    return wikiApi.get(props.id)
  })
  let top: HTMLDivElement | undefined
  createEffect(on(() => props.id, () => window.scrollY > 300 && top?.scrollIntoView({ block: "start" }), { defer: true }))

  return (
    <div ref={top}>
      <button class="btn small back" onClick={props.back}>
        <Icon name="back" /> All pages
      </button>
      <Load of={doc} rows={8}>
        {(data) => {
          const page = () => data().page
          const text = createMemo(() => body(data().content))
          return (
            <article>
              <div class="cap">
                <div>
                  <h2>{page().title}</h2>
                  <p>
                    {page().kind === "wiki" ? "Note" : page().path}, changed <Ago ts={page().modified} />
                  </p>
                </div>
                <Show when={page().kind === "wiki"}>
                  <div class="acts">
                    <button class="btn small" onClick={() => props.edit(page(), text())}>
                      Edit
                    </button>
                    <Sure ask="Delete it for good?" disabled={props.busy} go={() => props.remove(page())}>
                      Delete
                    </Sure>
                  </div>
                </Show>
              </div>
              <Show when={text()} fallback={<p class="none">This page is empty.</p>}>
                <Markdown text={text()} />
              </Show>
              <Show when={page().links.length + page().backlinks.length > 0}>
                <div style={{ "margin-top": "32px" }}>
                  <h3 style={{ "margin-bottom": "10px", "font-size": "15px" }}>Linked pages</h3>
                  <div class="acts">
                    <For each={[...new Set([...page().links, ...page().backlinks])]}>
                      {(link) => (
                        <A class="btn small" href={`/notes?id=${encodeURIComponent(link)}`}>
                          {props.names.get(link) ?? link}
                        </A>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </article>
          )
        }}
      </Load>
    </div>
  )
}

function Editor(props: {
  page?: WikiPage
  text: string
  busy: boolean
  close: () => void
  save: (form: { title: string; body: string; tags: string[] }) => void
}) {
  const [form, setForm] = createStore({ title: props.page?.title ?? "", body: props.text, tags: props.page?.tags.join(", ") ?? "" })
  return (
    <Drawer
      title={props.page ? "Edit note" : "New note"}
      close={props.close}
      foot={
        <button
          class="btn main"
          disabled={props.busy || !form.title.trim()}
          onClick={() =>
            props.save({
              title: form.title.trim(),
              body: form.body,
              tags: form.tags
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            })
          }
        >
          Save note
        </button>
      }
    >
      <div class="form">
        <label class="field">
          <span>Title</span>
          <input value={form.title} onInput={(event) => setForm("title", event.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Text</span>
          <textarea rows="16" value={form.body} onInput={(event) => setForm("body", event.currentTarget.value)} />
          <small>Markdown works. Link to another page with [[its name]].</small>
        </label>
        <label class="field">
          <span>Tags</span>
          <input value={form.tags} placeholder="setup, database" onInput={(event) => setForm("tags", event.currentTarget.value)} />
        </label>
      </div>
    </Drawer>
  )
}

import cytoscape from "cytoscape"
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { A, useSearchParams } from "@solidjs/router"
import { graphApi, type GraphData, type GraphNode } from "../api/client"
import { Empty, Icon, Load, num, plural, Search, Segment, useQuery } from "../ui"

type Kind = GraphNode["kind"]

const max = 180

/** Three hues that stay apart for colour-blind readers, and a shape for each kind. */
const looks: Record<Kind, { label: string; color: string; shape: string; mark: string }> = {
  wiki: { label: "Notes and docs", color: "--kind-note", shape: "ellipse", mark: "M7 1a6 6 0 1 0 0 12A6 6 0 0 0 7 1Z" },
  code: { label: "Code files", color: "--kind-code", shape: "round-rectangle", mark: "M2 2h10v10H2z" },
  symbol: { label: "Functions and classes", color: "--kind-code", shape: "diamond", mark: "m7 0 7 7-7 7-7-7z" },
  memory: { label: "Memories", color: "--kind-memory", shape: "hexagon", mark: "M3.5 1h7L14 7l-3.5 6h-7L0 7z" },
  learned: { label: "Learned patterns", color: "--kind-memory", shape: "triangle", mark: "m7 1 7 12H0z" },
  concept: { label: "Topics", color: "--kind-topic", shape: "ellipse", mark: "M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" },
  cyxwatch: { label: "Watch events", color: "--kind-event", shape: "octagon", mark: "M4 0h6l4 4v6l-4 4H4l-4-4V4z" },
}
const kinds = Object.keys(looks) as Kind[]

const has = (node: GraphNode, text: string) =>
  [node.title, node.path, node.summary, ...(node.tags ?? [])].some((item) => item?.toLowerCase().includes(text))

/** The selected node and what surrounds it, or the best connected nodes of the whole project. */
function pickNodes(data: GraphData, act: string, off: Set<Kind>, hops: number, text: string) {
  const nodes = new Map(data.nodes.filter((node) => !off.has(node.kind)).map((node) => [node.id, node]))
  const near = new Map<string, Set<string>>()
  for (const edge of data.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue
    near.set(edge.from, (near.get(edge.from) ?? new Set()).add(edge.to))
    near.set(edge.to, (near.get(edge.to) ?? new Set()).add(edge.from))
  }
  const rank = (a: string, b: string) => (near.get(b)?.size ?? 0) - (near.get(a)?.size ?? 0)
  const hits = text ? [...nodes.values()].filter((node) => has(node, text)).map((node) => node.id) : []
  const root = nodes.has(act) ? act : (hits.toSorted(rank)[0] ?? [...nodes.keys()].toSorted(rank)[0] ?? "")

  const out = new Set(root ? [root] : [])
  if (hops === 0) for (const id of [...hits, ...[...nodes.keys()].toSorted(rank)].slice(0, max)) out.add(id)
  let edge = [...out]
  for (let i = 0; i < hops && out.size < max; i++) {
    edge = edge.flatMap((id) => [...(near.get(id) ?? [])].toSorted(rank)).filter((id) => !out.has(id))
    for (const id of edge) {
      if (out.size >= max) break
      out.add(id)
    }
  }
  return {
    root,
    hits: new Set(hits),
    degree: (id: string) => near.get(id)?.size ?? 0,
    nodes: [...out].map((id) => nodes.get(id)!),
    edges: data.edges.filter((item) => out.has(item.from) && out.has(item.to)),
  }
}

export default function Graph() {
  const [search, setSearch] = useSearchParams<{ id?: string }>()
  const [term, setTerm] = createSignal("")
  const [off, setOff] = createSignal(new Set<Kind>(["symbol", "cyxwatch"]))
  const [hops, setHops] = createSignal<"1" | "2" | "3" | "0">("2")
  const graph = useQuery(() =>
    graphApi.get({ id: search.id, q: term() || undefined, hop: Number(hops()) || 2, limit: max, symbols: !off().has("symbol") }),
  )
  const view = createMemo(() => {
    const data = graph.data()
    return data ? pickNodes(data, search.id ?? "", off(), Number(hops()), term().toLowerCase()) : undefined
  })
  const hits = createMemo(() => (term() ? (graph.data()?.nodes ?? []).filter((node) => !off().has(node.kind) && has(node, term().toLowerCase())).slice(0, 12) : []))
  const go = (id: string) => setSearch({ id })

  return (
    <>
      <div class="tools">
        <Search label="Find a page, file, memory or topic" input={setTerm} />
        <Segment
          label="How much to show"
          value={hops()}
          items={
            [
              ["1", "Close"],
              ["2", "Nearby"],
              ["3", "Wide"],
              ["0", "Everything"],
            ] as const
          }
          pick={setHops}
        />
      </div>
      <Show when={hits().length > 0}>
        <div class="chips">
          <For each={hits()}>{(node) => <button onClick={() => go(node.id)}>{node.title}</button>}</For>
        </div>
      </Show>
      <div class="tools">
        <For each={kinds}>
          {(kind) => (
            <label class="tick">
              <input
                type="checkbox"
                checked={!off().has(kind)}
                onChange={() =>
                  setOff((list) => {
                    const next = new Set(list)
                    if (!next.delete(kind)) next.add(kind)
                    return next
                  })
                }
              />
              {looks[kind].label}
            </label>
          )}
        </For>
      </div>
      <Load of={graph} rows={10}>
        {(data) => (
          <Show when={(view()?.nodes.length ?? 0) > 0} fallback={<Empty title="Nothing to draw">Turn a kind back on, or clear the search.</Empty>}>
            <Canvas view={view()!} data={data()} go={go} />
          </Show>
        )}
      </Load>
    </>
  )
}

function Canvas(props: { view: ReturnType<typeof pickNodes>; data: GraphData; go: (id: string) => void }) {
  let root: HTMLDivElement | undefined
  let box: HTMLDivElement | undefined
  let cy: cytoscape.Core | undefined
  const cur = createMemo(() => props.view.nodes.find((node) => node.id === props.view.root))
  const near = createMemo(() => {
    const ids = props.data.edges.flatMap((edge) => (edge.from === cur()?.id ? [edge.to] : edge.to === cur()?.id ? [edge.from] : []))
    const all = new Map(props.view.nodes.map((node) => [node.id, node]))
    return [...new Set(ids)].flatMap((id) => all.get(id) ?? [])
  })
  const shown = createMemo(() => kinds.filter((kind) => props.view.nodes.some((node) => node.kind === kind)))
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches

  const href = (node: GraphNode) =>
    node.kind === "wiki"
      ? `/notes?id=${encodeURIComponent(node.id)}`
      : node.kind === "memory"
        ? `/memory?id=${encodeURIComponent(node.id)}`
        : node.kind === "cyxwatch"
          ? "/watch"
          : undefined

  onMount(() => {
    // The drawing cannot read CSS variables, so it asks for their present value.
    // The box itself is not on the page yet, hence the short-lived element.
    const tone = (name: string) => {
      const probe = document.body.appendChild(document.createElement("i"))
      probe.style.color = `var(${name})`
      const value = getComputedStyle(probe).color
      probe.remove()
      return value
    }
    const css = () => [
      {
        selector: "node",
        style: {
          "background-color": tone("--kind-topic"),
          shape: "data(shape)",
          width: "data(size)",
          height: "data(size)",
          "border-width": 2,
          "border-color": tone("--bg-1"),
          label: "",
          color: tone("--muted"),
          "font-family": "Inter, sans-serif",
          "font-size": 13,
          "min-zoomed-font-size": 8,
          "text-valign": "bottom",
          "text-margin-y": 5,
          "text-outline-color": tone("--bg-1"),
          "text-outline-width": 2.5,
          "transition-property": "opacity, border-color",
          "transition-duration": 180,
        },
      },
      ...kinds.map((kind) => ({ selector: `node[kind = "${kind}"]`, style: { "background-color": tone(looks[kind].color) } })),
      { selector: "node.named", style: { label: "data(label)", "z-index": 5, "text-background-color": tone("--bg-1"), "text-background-opacity": 0.75, "text-background-padding": "3px", "text-background-shape": "roundrectangle" } },
      { selector: "node.act", style: { "border-color": tone("--accent"), "border-width": 4, color: tone("--text"), "font-size": 16, "min-zoomed-font-size": 0, "z-index": 9 } },
      { selector: "node.hit", style: { "border-color": tone("--text"), color: tone("--text") } },
      {
        selector: "edge",
        style: { width: 1, "line-color": tone("--quiet"), "curve-style": "straight", opacity: 0.65, "transition-property": "opacity, line-color", "transition-duration": 180 },
      },
      { selector: "edge.act", style: { "line-color": tone("--accent"), width: 1.6, opacity: 1 } },
      { selector: ".dim", style: { opacity: 0.14 } },
    ] as unknown as cytoscape.StylesheetJson

    cy = cytoscape({ container: box!, style: css(), minZoom: 0.15, maxZoom: 3, boxSelectionEnabled: false })
    cy.on("tap", "node", (event) => props.go(event.target.id()))
    cy.on("mouseover", "node", (event) => {
      box!.style.cursor = "pointer"
      cy!.elements().difference(event.target.closedNeighborhood()).addClass("dim")
      event.target.closedNeighborhood().nodes().filter((node: cytoscape.NodeSingular, i: number) => i < 14 || node.same(event.target)).addClass("named near")
    })
    cy.on("mouseout", "node", () => {
      box!.style.cursor = ""
      cy!.elements().removeClass("dim")
      cy!.nodes(".near").not(".keep").removeClass("named")
      cy!.nodes(".near").removeClass("near")
    })
    const seen = new ResizeObserver(() => {
      cy?.resize()
      cy?.fit(undefined, 50)
    })
    seen.observe(box!)
    const dark = window.matchMedia("(prefers-color-scheme: dark)")
    const paint = () => void cy?.style(css())
    dark.addEventListener("change", paint)
    onCleanup(() => {
      dark.removeEventListener("change", paint)
      seen.disconnect()
      cy?.destroy()
      cy = undefined
    })
  })

  createEffect(
    on(
      () => props.view,
      (view) => {
        // An effect runs after the elements exist but before `onMount` above on the first pass.
        queueMicrotask(() => {
          if (!cy) return
          cy.elements().remove()
          // Every name at once is unreadable, so the best connected ones speak and the rest answer on hover.
          const named = new Set(view.nodes.toSorted((a, b) => view.degree(b.id) - view.degree(a.id)).slice(0, view.nodes.length > 24 ? 9 : 24).map((node) => node.id))
          cy.add([
            ...view.nodes.map((node) => ({
              group: "nodes" as const,
              data: {
                id: node.id,
                label: node.title.length > 26 ? `${node.title.slice(0, 25)}...` : node.title,
                kind: node.kind,
                shape: looks[node.kind].shape,
                size: node.id === view.root ? 38 : Math.min(30, 13 + Math.sqrt(view.degree(node.id)) * 3),
              },
              classes: [
                node.id === view.root ? "act" : "",
                view.hits.has(node.id) ? "hit" : "",
                node.id === view.root || view.hits.has(node.id) || named.has(node.id) ? "named keep" : "",
              ].join(" "),
            })),
            ...view.edges.map((edge, i) => ({
              group: "edges" as const,
              data: { id: `edge-${i}`, source: edge.from, target: edge.to },
              classes: edge.from === view.root || edge.to === view.root ? "act" : "",
            })),
          ])
          const layout = cy.layout({
            name: "cose",
            animate: still ? false : "end",
            animationDuration: 550,
            animationEasing: "ease-out-cubic",
            randomize: true,
            padding: 50,
            nodeRepulsion: () => 60_000,
            idealEdgeLength: () => 130,
            nodeOverlap: 24,
            componentSpacing: 90,
            gravity: 0.25,
            numIter: view.nodes.length > 100 ? 300 : 600,
          } as unknown as cytoscape.LayoutOptions)
          // The box can change size while the nodes are still moving.
          layout.one("layoutstop", () => cy?.animate({ fit: { eles: cy.elements(), padding: 50 }, duration: still ? 0 : 250 }))
          layout.run()
        })
      },
    ),
  )

  return (
    <div class="graph" ref={root}>
      <div class="canvas" ref={box} role="img" aria-label={`${plural(props.view.nodes.length, "item")} around ${cur()?.title}. The same links are listed beside the drawing.`} />
      <Show when={cur()}>
        {(node) => (
          <div class="card">
            <h3 style={{ "font-size": "16px", "overflow-wrap": "anywhere" }}>{node().title}</h3>
            <span class="none">
              {looks[node().kind].label}, {plural(near().length, "link")}
            </span>
            <Show when={node().summary}>
              <p>{node().summary!.replaceAll(/[#*`>]+\s?/g, "")}</p>
            </Show>
            <Show when={href(node())}>
              <p style={{ display: "block" }}>
                <A href={href(node())!}>Open it</A>
              </p>
            </Show>
            <div class="chips">
              <For each={near().slice(0, 8)}>{(item) => <button onClick={() => props.go(item.id)}>{item.title}</button>}</For>
            </div>
            <Show when={near().length > 8}>
              <span class="none">and {num(near().length - 8)} more</span>
            </Show>
          </div>
        )}
      </Show>
      <div class="hover">
        <button class="btn small" onClick={() => cy?.animate({ fit: { eles: cy.elements(), padding: 50 }, duration: still ? 0 : 350 })}>
          Fit
        </button>
        <button
          class="btn small icon"
          aria-label="Full screen"
          onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : root!.requestFullscreen())}
        >
          <Icon name="expand" />
        </button>
      </div>
      <div class="legend">
        <For each={shown()}>
          {(kind) => (
            <span>
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <path d={looks[kind].mark} fill={`var(${looks[kind].color})`} />
              </svg>
              {looks[kind].label}
            </span>
          )}
        </For>
      </div>
    </div>
  )
}

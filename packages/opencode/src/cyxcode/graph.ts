import fs from "fs/promises"
import path from "path"
import type { MessageV2 } from "@/session/message-v2"
import { Codegraph } from "./codegraph"
import { LearnedPatterns } from "./learned"
import { Memory } from "./memory"
import { MemoryPrivacy } from "./memory/privacy"
import { Wiki } from "./wiki"
import { CyxPaths } from "./paths"
import { listFacts } from "./recall/facts"
import { CyxWatch, type WatchAlert, type WatchEntry } from "./watch"

export type GraphKind = "wiki" | "code" | "symbol" | "memory" | "learned" | "concept" | "cyxwatch"

export type GraphNode = {
  id: string
  kind: GraphKind
  title: string
  path?: string
  summary?: string
  tags?: string[]
  meta?: Record<string, unknown>
}

export type GraphEdge = {
  from: string
  to: string
  type: string
}

export type GraphData = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  stats: {
    wiki: number
    code: number
    memory: number
    learned: number
    facts: number
    cyxwatch: number
  }
}

export type GraphOpts = {
  symbols?: boolean
}

export type FocusOpts = {
  id?: string
  q?: string
  hop?: number
  limit?: number
}

/** Names that lead to a node. `sure` holds ids, paths and titles. `loose` holds file names, which are dropped when two nodes share one. */
type Alias = { sure: Map<string, string>; loose: Map<string, string | undefined>; nodes: Map<string, GraphNode> }
type Rank = { node: GraphNode; score: number; sure: boolean }
type Link = {
  edge: GraphEdge
  node: GraphNode
}

type Item = {
  id: string
  title: string
  path?: string
  summary?: string
  tags?: string[]
  kind: GraphKind
  meta?: Record<string, unknown>
}

type Cache = {
  at: number
  data?: GraphData
  task?: Promise<GraphData>
}

const ttl = 30_000
/** How often an open project looks for changed code files. */
const pause = 120_000
/** Graphs by project: one server can have several open. */
const cache = new Map<string, Cache>()
const looked = new Map<string, number>()

function norm(text: string): string {
  return text
    .replaceAll("\\", "/")
    .replace(/^\.\/+/, "")
    .replace(/\.md$/i, "")
    .trim()
    .toLowerCase()
}

function base(text: string): string {
  return path.basename(text, path.extname(text)).toLowerCase()
}

function add(alias: Alias, item: Item, out: GraphNode[]): GraphNode {
  const had = alias.nodes.get(item.id)
  if (had) return had
  const node: GraphNode = {
    id: item.id,
    kind: item.kind,
    title: item.title,
    path: item.path,
    summary: item.summary,
    tags: item.tags,
    meta: item.meta,
  }

  out.push(node)
  alias.nodes.set(node.id, node)
  if (node.kind === "cyxwatch") return node
  for (const value of [node.id, node.path, node.title]) {
    const name = value && norm(value)
    // A function called "test" is not what a note tagged "test" is about.
    if (!name || (value === node.title && (node.kind === "symbol" || node.kind === "code"))) continue
    if (!alias.sure.has(name)) alias.sure.set(name, node.id)
  }
  if (node.path && node.kind !== "symbol") {
    const file = norm(path.basename(node.path))
    for (const name of new Set([file, base(file)])) {
      if (!alias.loose.has(name)) alias.loose.set(name, node.id)
      else if (alias.loose.get(name) !== node.id) alias.loose.set(name, undefined)
    }
  }
  return node
}

/** The node a text names, or nothing when it could be several. */
function by(alias: Alias, text: string): string | undefined {
  const name = norm(text)
  if (!name) return undefined
  return alias.sure.get(name) ?? alias.sure.get(name.replace(/^\//, "")) ?? (name.includes("/") ? undefined : alias.loose.get(name))
}

/** What a tag stands for: a note or document with that name, otherwise a topic. */
function topic(alias: Alias, text: string, nodes: GraphNode[]): string {
  const hit = alias.sure.get(norm(text))
  if (hit && alias.nodes.get(hit)?.kind === "wiki") return hit
  return addConcept(text, alias, nodes)
}

function aliasify(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

function digest(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function concept(text: string): Item {
  const id = `concept:${aliasify(text) || "unknown"}`
  return {
    id,
    kind: "concept",
    title: text,
    summary: text,
  }
}

function join(nodes: Item[], alias: Alias, out: GraphNode[]) {
  for (const item of nodes) add(alias, item, out)
}

function refs(text: string): string[] {
  const out = new Set<string>()
  for (const match of text.matchAll(/`([^`]+)`/g)) {
    const raw = match[1]?.trim()
    if (!raw) continue
    out.add(raw)
  }
  for (const match of text.matchAll(/\b[\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|md)\b/g)) {
    const raw = match[0]?.trim()
    if (!raw) continue
    out.add(raw)
  }
  return [...out]
}

function extract(msgs: MessageV2.WithParts[]): string[] {
  const out = new Set<string>()
  const stop = new Set([
    "the", "and", "for", "are", "but", "not", "you", "all", "can", "has", "her",
    "was", "one", "our", "out", "this", "that", "with", "have", "from", "they", "been",
    "said", "each", "which", "their", "will", "other", "about", "many", "then", "them",
    "let", "run", "use", "try", "also", "just", "how", "its", "may", "new", "now", "old",
    "see", "way", "who", "did", "get", "got", "had", "him", "his", "she", "too", "any",
  ])

  for (const msg of msgs.slice(-5)) {
    for (const part of msg.parts) {
      if (part.type === "text" && !part.synthetic) {
        for (const word of part.text.split(/[\s,;:(){}[\]'"]+/)) {
          const clean = word.trim().replace(/[.!?]+$/, "")
          if (clean.length <= 2 || clean.length >= 50) continue
          if (!/^[a-zA-Z]/.test(clean)) continue
          if (stop.has(clean.toLowerCase())) continue
          out.add(clean)
        }
      }

      if (part.type !== "tool" || part.state.status !== "completed") continue
      const input = part.state.input
      if (input?.filePath ?? input?.file_path) {
        const fp = String(input.filePath ?? input.file_path)
        out.add(path.basename(fp))
      }
      if (input?.pattern) out.add(String(input.pattern))
      if (input?.command) {
        for (const bit of String(input.command).split(/\s+/).slice(0, 3)) {
          const clean = bit.toLowerCase().trim()
          if (clean.length > 2) out.add(clean)
        }
      }
    }
  }

  return [...out].filter(Boolean)
}

/** Words of a name or sentence: "openSession" and "open-session" are the same two. */
function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((item) => (item.length > 4 ? item.replace(/(?<!s)s$/, "") : item))
    .filter((item) => item.length > 2)
}

type Terms = Map<string, Map<string, number>>
type Near = Map<string, Link[]>
const extra = new WeakMap<GraphData, { terms?: Terms; near?: Near }>()

function lazy<K extends "terms" | "near">(data: GraphData, name: K, make: () => NonNullable<{ terms?: Terms; near?: Near }[K]>) {
  const item = extra.get(data) ?? {}
  extra.set(data, item)
  return (item[name] ??= make()) as NonNullable<{ terms?: Terms; near?: Near }[K]>
}

/** For each word, the nodes it appears in and how much that says about them. */
function terms(data: GraphData): Terms {
  return lazy(data, "terms", () => {
    const out: Terms = new Map()
    for (const node of data.nodes) {
      // Matching all of a short name says more than one word out of a long one.
      const put = (text: string | undefined, value: number) => {
        const list = new Set(words(text ?? ""))
        for (const word of list) {
          const hits = out.get(word) ?? new Map<string, number>()
          hits.set(node.id, Math.max(hits.get(node.id) ?? 0, value / Math.sqrt(list.size)))
          out.set(word, hits)
        }
      }
      put(node.title, 5)
      // A function counts for its file, below, instead of repeating the file's path.
      if (node.kind !== "symbol") put(node.path, 5)
      if (node.kind !== "code") put(node.tags?.join(" "), 4)
      if (node.kind !== "learned" && node.kind !== "symbol") put(node.summary, 4)
    }
    return out
  })
}

const tests = /(?:^|\/)(?:tests?|__tests__|e2e|specs?)\/|(?:^|\/)test_|[._](?:test|spec)\.\w+$/i

/** Nodes for these words. A rare word says a lot; words that are everywhere count only when three of them meet in one place. */
function rank(data: GraphData, keys: string[]): Rank[] {
  const all = terms(data)
  const nodes = new Map(data.nodes.map((node) => [node.id, node]))
  const common = Math.max(20, data.nodes.length / 100)
  // Someone who writes "auth.ts" or "openSession" means that name. Plain words have to agree with each other.
  const named = new Set(keys.filter((key) => /[a-z][A-Z]|\w[._/\\-]\w/.test(key)).flatMap(words))
  const asked = keys.some((key) => /test|spec/i.test(key))
  const total = new Map<string, { score: number; words: Set<string>; rare: boolean }>()
  for (const word of new Set(keys.flatMap(words))) {
    const list = all.get(word)
    if (!list) continue
    const rare = Math.log(1 + data.nodes.length / list.size)
    for (const [id, value] of list) {
      const item = total.get(id) ?? { score: 0, words: new Set<string>(), rare: false }
      item.score += value * rare
      item.words.add(word)
      item.rare ||= list.size <= common
      total.set(id, item)
    }
  }
  return [...total]
    .map(([id, item]) => {
      const node = nodes.get(id)!
      const file = node.kind === "symbol" ? total.get(String(node.meta?.fileId)) : undefined
      const seen = new Set([...item.words, ...(file?.words ?? [])])
      const enough = item.rare || file?.rare ? 2 : 3
      // The code comes before its tests, unless tests are what the question is about.
      const part = !asked && tests.test(node.path ?? "") ? 0.6 : 1
      return { node, score: (item.score + (file?.score ?? 0) / 2) * part, sure: seen.size >= enough || [...seen].some((word) => named.has(word)) }
    })
    .sort((a, b) => b.score - a.score || a.node.kind.localeCompare(b.node.kind) || a.node.title.localeCompare(b.node.title))
}

/** Nodes that contain the text as typed, for the search box: half a word is enough there. */
function find(nodes: GraphNode[], text: string): string[] {
  const has = (value?: string) => !!value?.toLowerCase().includes(text)
  return nodes
    .map((node) => ({
      node,
      score: (has(node.title) ? 5 : 0) + (has(node.path) ? 4 : 0) + (has(node.summary) ? 3 : 0) + (node.tags?.some(has) ? 2 : 0),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.node.title.localeCompare(b.node.title))
    .map((item) => item.node.id)
}

function uniq(edges: GraphEdge[]) {
  const seen = new Set<string>()
  return edges.filter((edge) => {
    const id = `${edge.from}|${edge.to}|${edge.type}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

function label(text: string, max = 96): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, max - 3)}...`
}

function title(entry: WatchEntry) {
  if (entry.path) return label(entry.path)
  if (entry.cmd) return label(entry.cmd)
  if (entry.host) return entry.host
  if (entry.prompt) return label(entry.prompt)
  return entry.kind
}

function target(raw: string, alias: Alias, nodes: GraphNode[], kind: string) {
  if (kind === "path") {
    // Events hold full paths; the graph knows files by their place in the project.
    const inside = path.relative(CyxPaths.projectRoot(), raw)
    const hit = path.isAbsolute(raw) ? alias.sure.get(norm(inside)) : by(alias, raw)
    if (hit) return hit
  }
  return add(
    alias,
    {
      id: `cyxwatch:${kind}:${digest(raw)}`,
      kind: "cyxwatch",
      title: kind === "path" ? path.basename(raw) || label(raw) : label(raw),
      path: kind === "path" ? raw : undefined,
      summary: raw,
      tags: [kind],
      meta: { kind },
    },
    nodes,
  ).id
}

function watch(events: WatchEntry[], alerts: WatchAlert[], alias: Alias, nodes: GraphNode[], edges: GraphEdge[]) {
  const put = (item: Item) => add(alias, item, nodes).id

  for (const entry of events) {
    const id = put({
      id: `cyxwatch:event:${entry.id}`,
      kind: "cyxwatch",
      title: entry.kind,
      summary: title(entry),
      tags: [entry.kind, entry.decision ?? "allow", ...entry.flags],
      meta: {
        eventID: entry.id,
        ts: entry.ts,
        risk: entry.risk,
        decision: entry.decision,
        bytes: entry.bytes,
        method: entry.method,
      },
    })

    if (entry.sessionID) {
      const ses = put({
        id: `cyxwatch:session:${entry.sessionID}`,
        kind: "cyxwatch",
        title: `Session ${entry.sessionID}`,
        summary: entry.prompt,
        tags: ["session"],
        meta: { sessionID: entry.sessionID },
      })
      edges.push({ from: id, to: ses, type: "in_session" })
    }

    if (entry.messageID) {
      const msg = put({
        id: `cyxwatch:prompt:${entry.messageID}`,
        kind: "cyxwatch",
        title: "Prompt turn",
        summary: entry.prompt ?? entry.text,
        tags: ["prompt"],
        meta: {
          sessionID: entry.sessionID,
          messageID: entry.messageID,
        },
      })
      edges.push({ from: id, to: msg, type: "from_prompt" })
      if (entry.sessionID) edges.push({ from: msg, to: `cyxwatch:session:${entry.sessionID}`, type: "in_session" })
    }

    if (entry.path && !entry.kind.startsWith("network.")) {
      edges.push({ from: id, to: target(entry.path, alias, nodes, "path"), type: "touches" })
    }

    if (entry.cmd) {
      edges.push({ from: id, to: target(entry.cmd, alias, nodes, "command"), type: "runs" })
    }

    if (entry.host) {
      edges.push({ from: id, to: target(entry.host, alias, nodes, "host"), type: "contacts" })
    }
  }

  for (const note of alerts) {
    const id = put({
      id: `cyxwatch:alert:${note.id}`,
      kind: "cyxwatch",
      title: note.title,
      summary: note.summary,
      tags: [note.kind, note.decision, ...note.flags],
      meta: {
        alertID: note.id,
        eventID: note.eventID,
        ts: note.ts,
        risk: note.risk,
        decision: note.decision,
      },
    })
    edges.push({ from: id, to: `cyxwatch:event:${note.eventID}`, type: "raised_from" })
    if (note.sessionID) edges.push({ from: id, to: `cyxwatch:session:${note.sessionID}`, type: "in_session" })
    if (note.messageID) edges.push({ from: id, to: `cyxwatch:prompt:${note.messageID}`, type: "from_prompt" })
    if (note.path) edges.push({ from: id, to: target(note.path, alias, nodes, "path"), type: "touches" })
    if (note.cmd) edges.push({ from: id, to: target(note.cmd, alias, nodes, "command"), type: "runs" })
    if (note.host) edges.push({ from: id, to: target(note.host, alias, nodes, "host"), type: "contacts" })
  }
}

function links(data: GraphData, id: string): Link[] {
  const near = lazy(data, "near", () => {
    const nodes = new Map(data.nodes.map((node) => [node.id, node]))
    const out: Near = new Map()
    for (const edge of data.edges) {
      for (const [at, to] of [
        [edge.from, edge.to],
        [edge.to, edge.from],
      ] as const) {
        const node = nodes.get(to)
        if (node) out.set(at, [...(out.get(at) ?? []), { edge, node }])
      }
    }
    return out
  })
  return near.get(id) ?? []
}

function held(privacy: unknown) {
  return privacy === "sensitive" || privacy === "never_send"
}

/** What a model may see: no events or bare topics, and only notes whose owner did not hold them back. */
function open(node: GraphNode) {
  if (node.kind === "cyxwatch" || node.kind === "concept") return false
  if (node.kind !== "wiki" && node.kind !== "memory") return true
  return !held(MemoryPrivacy.classify({ ...node, privacy: node.meta?.privacy }))
}

export namespace Graph {
  export async function build(opts: GraphOpts = {}): Promise<GraphData> {
    const root = CyxPaths.projectDir()
    const key = `${root}|${opts.symbols === false ? "nosymbols" : "symbols"}`
    const now = Date.now()
    if (now - (looked.get(root) ?? 0) > pause) {
      looked.set(root, now)
      // The graph is answered from what is known now; changed files show up in the next one.
      void Codegraph.refresh().then((stats) => {
        if (stats?.changed) forget(root)
      })
    }
    const hit = cache.get(key)
    if (hit?.data && now - hit.at < ttl) return hit.data
    if (hit?.task) return hit.task

    const task = buildFresh(opts).then(
      (data) => {
        // Forgotten while it was being built: hand it out once, but do not keep it.
        if (cache.get(key)?.task === task) cache.set(key, { at: Date.now(), data })
        return data
      },
      (err) => {
        if (cache.get(key)?.task === task) cache.delete(key)
        throw err
      },
    )
    for (const [old, item] of cache) if (!item.task && now - item.at > ttl) cache.delete(old)
    cache.set(key, { at: now, task })
    return task
  }

  /** Build the project's graph again when it is next asked for. */
  export function forget(root = CyxPaths.projectDir()) {
    for (const key of cache.keys()) if (key.startsWith(`${root}|`)) cache.delete(key)
  }

  async function buildFresh(opts: GraphOpts = {}): Promise<GraphData> {
    const [wi, ci, mi, li, fa, ev, wa] = await Promise.all([
      Wiki.readIndex(),
      Codegraph.readIndex(),
      Memory.readIndex(),
      LearnedPatterns.read(),
      Promise.resolve(listFacts()),
      CyxWatch.recent(120),
      CyxWatch.alerts(120),
    ])

    const alias: Alias = { sure: new Map(), loose: new Map(), nodes: new Map() }
    const files = new Map(ci.files.map((file) => [file.id, file]))
    const nodes: GraphNode[] = []
    const edges: GraphEdge[] = []

    join(
      wi.pages.map((page) => ({
        id: page.id,
        kind: "wiki" as const,
        title: page.title,
        path: page.path,
        summary: page.summary,
        tags: [...new Set([...(page.topics ?? []), ...page.tags])],
        meta: {
          links: page.links.length,
          backlinks: page.backlinks.length,
          privacy: held(page.asked) ? page.asked : page.privacy,
        },
      })),
      alias,
      nodes,
    )

    join(
      ci.files.map((file) => ({
        id: file.id,
        kind: "code" as const,
        title: file.title,
        path: file.path,
        summary: file.exports.length > 0 ? `Exports ${file.exports.join(", ")}` : undefined,
        tags: file.symbols.slice(0, 8),
        meta: {
          imports: file.imports.length,
          uses: file.uses.length,
          symbols: file.symbols.length,
        },
      })),
      alias,
      nodes,
    )

    if (opts.symbols ?? true) {
      join(
        ci.symbols.map((sym) => ({
          id: sym.id,
          kind: "symbol" as const,
          title: sym.name,
          path: files.get(sym.fileId)?.path,
          summary: sym.kind,
          meta: {
            fileId: sym.fileId,
            exported: sym.exported,
          },
        })),
        alias,
        nodes,
      )
    }

    join(
      mi.entries.map((item) => ({
        id: item.id,
        kind: "memory" as const,
        title: item.summary.slice(0, 80) || item.id,
        summary: item.summary,
        tags: item.tags,
        meta: {
          file: item.file,
          privacy: item.privacy,
          accessed: item.accessed,
          accessCount: item.accessCount,
        },
      })),
      alias,
      nodes,
    )

    join(
      li.approved.map((item) => {
        const p = (item as { generatedPattern?: { id: string; regex: string; category?: string; description?: string } }).generatedPattern ?? item
        return {
          id: p.id,
          kind: "learned" as const,
          title: p.description || p.id,
          summary: p.regex,
          tags: [p.category || "learned"],
          meta: {
            category: p.category || "learned",
          },
        }
      }),
      alias,
      nodes,
    )

    for (const page of wi.pages) {
      for (const to of page.links) {
        const hit = by(alias, to)
        if (hit) edges.push({ from: page.id, to: hit, type: "wikilink" })
      }
    }

    for (const file of ci.files) {
      for (const to of file.imports) edges.push({ from: file.id, to, type: "import" })
      for (const to of file.uses) edges.push({ from: file.id, to, type: "uses" })
    }

    if (opts.symbols ?? true) {
      for (const sym of ci.symbols) {
        edges.push({ from: sym.fileId, to: sym.id, type: "declares" })
      }
    }

    // A topic ties things together, so a tag that only one note carries is left out.
    const carried = new Map<string, number>()
    for (const tag of [...wi.pages.flatMap((page) => page.topics ?? []), ...mi.entries.flatMap((item) => item.tags)])
      carried.set(norm(tag), (carried.get(norm(tag)) ?? 0) + 1)
    for (const page of wi.pages) {
      for (const tag of page.topics ?? [])
        if (alias.sure.has(norm(tag)) || carried.get(norm(tag))! > 1) edges.push({ from: page.id, to: topic(alias, tag, nodes), type: "tag" })
    }

    for (const item of mi.entries) {
      for (const tag of item.tags) {
        edges.push({ from: item.id, to: topic(alias, tag, nodes), type: "tag" })
      }
    }

    for (const item of li.approved) {
      const p = (item as { generatedPattern?: { id: string; regex: string; category?: string; description?: string } }).generatedPattern ?? item
      if (p.category) {
        const id = addConcept(p.category, alias, nodes)
        edges.push({ from: p.id, to: id, type: "category" })
      }
    }

    for (const fact of fa) {
      const a = by(alias, fact.subject) ?? addConcept(fact.subject, alias, nodes)
      const b = by(alias, fact.object) ?? addConcept(fact.object, alias, nodes)
      edges.push({ from: a, to: b, type: fact.predicate })
    }

    watch(ev, wa, alias, nodes, edges)

    const ref = await Promise.all(wi.pages.map(async (page) => {
      const text = await fs.readFile(Wiki.file(page), "utf-8").catch(() => "")
      if (!text) return []
      const seen = new Set<string>()
      const out: GraphEdge[] = []

      for (const raw of refs(text)) {
        const hit = by(alias, raw)
        if (!hit || hit === page.id || seen.has(hit) || !["wiki", "code", "symbol"].includes(alias.nodes.get(hit)!.kind)) continue
        seen.add(hit)
        out.push({ from: page.id, to: hit, type: "references" })
      }
      return out
    }))
    edges.push(...ref.flat())

    return {
      nodes,
      edges: uniq(edges.filter((edge) => edge.from !== edge.to && alias.nodes.has(edge.from) && alias.nodes.has(edge.to))),
      stats: {
        wiki: wi.pages.length,
        code: ci.files.length,
        memory: mi.entries.length,
        learned: li.approved.length,
        facts: fa.length,
        cyxwatch: ev.length + wa.length,
      },
    }
  }

  export function focus(data: GraphData, opts: FocusOpts): GraphData {
    const limit = Math.max(20, Math.min(opts.limit ?? 180, 500))
    const hop = Math.max(1, Math.min(opts.hop ?? 2, 4))
    const ref = new Map(data.nodes.map((node) => [node.id, node]))
    const q = opts.q?.trim().toLowerCase() ?? ""
    const hits = q ? find(data.nodes, q) : []
    const adj = new Map<string, Set<string>>()
    const degree = new Map<string, number>()
    for (const edge of data.edges) {
      if (!ref.has(edge.from) || !ref.has(edge.to)) continue
      const a = adj.get(edge.from) ?? new Set<string>()
      a.add(edge.to)
      adj.set(edge.from, a)
      degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1)

      const b = adj.get(edge.to) ?? new Set<string>()
      b.add(edge.from)
      adj.set(edge.to, b)
      degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1)
    }

    // With nothing asked for, begin at the best connected note: it shows the most of the project.
    const top = (list: GraphNode[]) => list.toSorted((a, b) => (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0))[0]?.id
    const act =
      opts.id && ref.has(opts.id) ? opts.id : (hits[0] ?? top(data.nodes.filter((node) => node.kind === "wiki")) ?? top(data.nodes) ?? "")
    if (!act) return { ...data, nodes: [], edges: [] }

    const dist = new Map<string, number>([[act, 0]])
    const queue = [act]
    for (let i = 0; i < queue.length; i++) {
      if (dist.size >= limit * 3) break
      const id = queue[i]!
      const step = dist.get(id) ?? 0
      if (step >= hop) continue
      for (const next of adj.get(id) ?? []) {
        if (dist.has(next)) continue
        dist.set(next, step + 1)
        queue.push(next)
        if (dist.size >= limit * 3) break
      }
    }

    for (const id of hits.slice(0, limit)) {
      if (ref.has(id) && !dist.has(id)) dist.set(id, hop + 1)
    }

    const keep = new Set(
      Array.from(dist.keys())
        .sort((a, b) => {
          if (a === act) return -1
          if (b === act) return 1
          return (dist.get(a) ?? 0) - (dist.get(b) ?? 0) || (degree.get(b) ?? 0) - (degree.get(a) ?? 0)
        })
        .slice(0, limit),
    )

    return {
      ...data,
      nodes: data.nodes.filter((node) => keep.has(node.id)),
      edges: data.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)),
    }
  }

  export function query(data: GraphData, keys: string[]): GraphNode[] {
    if (keys.length === 0) return []
    return rank(data, keys).map((item) => item.node)
  }

  export async function relevant(msgs: MessageV2.WithParts[]): Promise<string[]> {
    const keys = extract(msgs)
    if (keys.length === 0) return []

    const data = await build()
    if (data.nodes.length === 0) return []

    const files = new Set<string>()
    const nodes = rank(data, keys)
      .filter((item) => {
        if (!item.sure || !open(item.node)) return false
        // One place per file, so four functions of one file do not crowd out the rest.
        const file = item.node.path ?? item.node.id
        return files.has(file) ? false : !!files.add(file)
      })
      .slice(0, 4)
    if (nodes.length === 0) return []

    const out: string[] = []

    for (const item of nodes) {
      const edge = links(data, item.node.id)
        .filter((link) => open(link.node))
        .slice(0, 6)
      const rel = edge.map((item) => {
        const label = item.node.title || item.node.id
        return `${item.edge.type}: ${label}`
      })

      out.push(
        [
          `<graph-node id="${item.node.id}" kind="${item.node.kind}" title="${item.node.title}">`,
          item.node.path ? `Path: ${item.node.path}` : "",
          item.node.summary ? `Summary: ${item.node.summary}` : "",
          item.node.tags?.length ? `Tags: ${item.node.tags.join(", ")}` : "",
          rel.length ? `Related: ${rel.join(", ")}` : "",
          `</graph-node>`,
        ]
          .filter(Boolean)
          .join("\n"),
      )
    }

    return out
  }
}

function addConcept(text: string, alias: Alias, nodes: GraphNode[]): string {
  return add(alias, concept(text), nodes).id
}

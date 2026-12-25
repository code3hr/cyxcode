/**
 * The project's code files, what they declare and which of them use each other.
 *
 * `refresh` reads only the files that changed since the last time, so it can run whenever a project opens.
 * Imports are resolved against the list of known files instead of asking the disk for every candidate.
 */
import fs from "fs/promises"
import path from "path"
import { parse as jsonc } from "jsonc-parser"
import { Ripgrep } from "@/file/ripgrep"
import { Hash } from "@/util/hash"
import { Log } from "@/util/log"
import { CodeLang, type Local, type Part } from "./codelang"
import { CyxPaths } from "./paths"

const log = Log.create({ service: "cyxcode-codegraph" })
const ext = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"]
const all = [...ext, ...CodeLang.ext]
const dir = new Set(["node_modules", "dist", "build", "coverage", "target", "vendor", "third_party", "site-packages", "venv", "__pycache__"])
/** Larger files are generated: bundles, snapshots, data. */
const MAX = 1024 * 1024

export type CodeKind = "file" | "symbol"

export type CodeFile = {
  id: string
  path: string
  kind: "file"
  title: string
  hash: string
  imports: string[]
  uses: string[]
  exports: string[]
  symbols: string[]
  modified: number
  size?: number
}

export type CodeSymbol = {
  id: string
  fileId: string
  name: string
  kind: string
  exported: boolean
}

export type CodeNode = {
  id: string
  path: string
  kind: CodeKind
  title: string
}

export type CodeEdge = {
  from: string
  to: string
  type: "import" | "declares" | "uses"
}

export type CodeGraph = {
  nodes: CodeNode[]
  edges: CodeEdge[]
}

export type CodeIndex = {
  version: 2
  files: CodeFile[]
  symbols: CodeSymbol[]
  /** What each file imports as written, by path: another file's change can alter where it leads. */
  parts?: Record<string, Part[]>
}

export type CodeStats = { files: number; symbols: number; imports: number; edges: number; errors: number; changed: number }

type Item = { path: string; modified: number; size: number; hash: string; parts: Part[]; locals: Local[]; exports: string[] }

// Bun can load this module twice under --conditions=browser.
const state = globalThis as { __cyxcode_codegraph_runs?: Map<string, Promise<CodeStats>> }
const runs = (state.__cyxcode_codegraph_runs ??= new Map<string, Promise<CodeStats>>())

function root(): string {
  return CyxPaths.projectRoot()
}

function base(): string {
  return CyxPaths.codegraphDir()
}

const posix = (file: string) => file.replaceAll("\\", "/")
const bare = (file: string) => file.replace(/\.[^./]+$/, "")

function title(file: string): string {
  const stem = path.posix.basename(bare(file))
  return stem.replace(/[-_]+/g, " ").trim() || stem
}

function code(file: string): boolean {
  if (!all.includes(path.extname(file).toLowerCase())) return false
  return !posix(file)
    .split("/")
    .some((part) => dir.has(part) || (part.startsWith(".") && part.length > 1))
}

const word = "([A-Za-z_$][\\w$]*)"
const before = "(export\\s+(?:default\\s+)?)?(?:declare\\s+)?"
/** What a file declares at its own level or exports from a namespace. Variables inside functions are not structure. */
const rules = [
  ["function", `(?:async\\s+)?function\\s*\\*?\\s*${word}`],
  ["class", `(?:abstract\\s+)?class\\s+${word}`],
  ["interface", `interface\\s+${word}`],
  ["type", `type\\s+${word}(?=\\s*[<=])`],
  ["enum", `(?:const\\s+)?enum\\s+${word}`],
  ["namespace", `namespace\\s+${word}`],
  ["function", `(?:const|let|var)\\s+${word}\\s*=\\s*(?:async\\s*)?(?:function\\b|\\(|[\\w$]+\\s*=>)`],
  ["const", `(?:const|let|var)\\s+(?!enum\\b)${word}`],
].map(([kind, rule]) => ({ kind: kind!, rx: new RegExp(`^([ \\t]*)${before}${rule}`, "gm") }))

function top(text: string): Local[] {
  const out = new Map<string, Local>()
  for (const rule of rules) {
    for (const hit of text.matchAll(rule.rx)) {
      const exported = !!hit[2]
      if (!exported && (hit[1] || rule.kind === "const")) continue
      const prev = out.get(hit[3]!)
      out.set(hit[3]!, { name: hit[3]!, kind: prev?.kind ?? rule.kind, exported: exported || !!prev?.exported })
    }
  }
  return [...out.values()]
}

function asks(text: string): Part[] {
  const out: Part[] = []
  // The text between the keyword and "from" can only be names, so an unrelated `export` does not run on to a later import.
  for (const hit of text.matchAll(/^[ \t]*(?:import|export)\s+(?:type\s+)?([\w$*{},\s]+?)\s*\bfrom\s*['"]([^'"]+)['"]/gm)) {
    const head = hit[1]!
    const open = head.indexOf("{")
    const lead = (open < 0 ? head : head.slice(0, open)).replace(/,\s*$/, "").trim()
    out.push({
      source: hit[2]!,
      names:
        open < 0
          ? []
          : head
              .slice(open + 1, head.lastIndexOf("}"))
              .split(",")
              .map((bit) => bit.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!)
              .filter(Boolean),
      def: !!lead && !lead.startsWith("*"),
    })
  }
  for (const hit of text.matchAll(/^[ \t]*import\s*['"]([^'"]+)['"]|\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/gm))
    out.push({ source: hit[1] ?? hit[2]!, names: [], def: false })
  return out
}

function exported(text: string, local: Local[]): string[] {
  const listed = [...text.matchAll(/^[ \t]*export\s+(?:type\s+)?\{([^}]*)\}/gm)]
    .flatMap((hit) => hit[1]!.split(","))
    .map((bit) => bit.trim().replace(/^type\s+/, "").split(/\s+as\s+/).at(-1)!)
    .filter(Boolean)
  return [
    ...new Set([
      ...local.filter((item) => item.exported).map((item) => item.name),
      ...listed,
      ...(/^[ \t]*export\s+default\b/m.test(text) ? ["default"] : []),
    ]),
  ]
}

async function load(at: string): Promise<CodeIndex> {
  const none: CodeIndex = { version: 2, files: [], symbols: [] }
  const text = await fs.readFile(path.join(at, "index.json"), "utf-8").catch(() => "")
  if (!text) return none
  try {
    const data = JSON.parse(text)
    // Version 1 counted every local variable. It is replaced by the next refresh.
    return data.version === 2 ? data : none
  } catch {
    return none
  }
}

async function walk(root: string, at: string, out: string[]): Promise<void> {
  for (const item of await fs.readdir(path.join(root, at), { withFileTypes: true }).catch(() => [])) {
    const next = at ? `${at}/${item.name}` : item.name
    if (item.isDirectory() && !dir.has(item.name) && !item.name.startsWith(".")) await walk(root, next, out)
    if (item.isFile() && code(next)) out.push(next)
  }
}

/** Code files, without what git ignores and what the owner keeps confidential: names from here reach the model. */
async function scan(root: string): Promise<string[]> {
  const found = await Array.fromAsync(Ripgrep.files({ cwd: root, hidden: false, glob: all.map((item) => `*${item}`) })).catch(async () => {
    const out: string[] = []
    await walk(root, "", out)
    return out
  })
  const { Confidential } = await import("./watch/confidential")
  const held = await Confidential.hidden()
  return found
    .map(posix)
    .filter((file) => code(file) && !held.test(file))
    .toSorted()
}

/** Runs `fn` over the list, a few at a time: opening thousands of files at once stalls the rest of the app. */
async function pool<A, B>(list: A[], fn: (item: A) => Promise<B>): Promise<B[]> {
  const out: B[] = []
  for (let i = 0; i < list.length; i += 32) out.push(...(await Promise.all(list.slice(i, i + 32).map(fn))))
  return out
}

/** Finds the file an import leads to among the known files. */
async function resolver(root: string, known: Set<string>) {
  const tried = new Map<string, Promise<Array<[string, string]>>>()
  const probe = (at: string) => {
    const file = path.posix.normalize(at)
    // TypeScript sources are imported under the name they get when compiled.
    const stems = [file, file.replace(/\.([mc]?)jsx?$/, ".$1ts"), file.replace(/\.jsx?$/, ".tsx")]
    return [...stems, ...ext.flatMap((item) => [file + item, `${file}/index${item}`])].find((item) => known.has(item))
  }
  /** The `paths` of a tsconfig, as [prefix, folder] pairs. */
  const paths = (at: string) => {
    const hit = tried.get(at)
    if (hit) return hit
    const next = fs.readFile(path.join(root, at, "tsconfig.json"), "utf-8").then(
      (text) => {
        const opts = jsonc(text)?.compilerOptions
        return Object.entries<unknown>(opts?.paths ?? {}).flatMap(([key, to]) =>
          Array.isArray(to) && typeof to[0] === "string"
            ? [[key.replace(/\*$/, ""), path.posix.join(at, opts.baseUrl ?? ".", to[0].replace(/\*$/, ""))] as [string, string]]
            : [],
        )
      },
      () => [],
    )
    tried.set(at, next)
    return next
  }

  const lead = async (spec: string, file: string) => {
    const from = path.posix.dirname(file)
    if (spec.startsWith(".")) return probe(path.posix.join(from, spec))
    if (spec.startsWith("/")) return probe(spec.slice(1))
    for (let at = from; ; at = path.posix.dirname(at)) {
      for (const [key, to] of await paths(at)) {
        const hit = spec.startsWith(key) ? probe(path.posix.join(to, spec.slice(key.length))) : undefined
        if (hit) return hit
      }
      const hit = spec.startsWith("@/") ? probe(path.posix.join(at, "src", spec.slice(2))) : undefined
      if (hit) return hit
      if (at === ".") return undefined
    }
  }
  const other = CodeLang.resolver(known)

  return async (part: Part, file: string) => {
    if (CodeLang.of(file) !== "script") return other(part, file)
    const to = await lead(part.source, file)
    return to ? [{ to, names: part.def ? [...part.names, "default"] : part.names }] : []
  }
}

/** `root` and `at` are fixed at the start: the current project can change while this runs. */
async function update(root: string, at: string, force: boolean): Promise<CodeStats> {
  const prev = await load(at)
  const old = new Map(prev.files.map((file) => [file.path, file]))
  const syms = Map.groupBy(prev.symbols, (item) => item.fileId)
  const files = await scan(root)
  let errors = 0
  let changed = 0

  const items = (
    await pool(files, async (file): Promise<Item | undefined> => {
      const full = path.join(root, file)
      const stat = await fs.stat(full).catch(() => undefined)
      const was = old.get(file)
      if (stat && !force && was?.modified === stat.mtimeMs && was.size === stat.size && prev.parts?.[file])
        return {
          path: file,
          modified: was.modified,
          size: stat.size,
          hash: was.hash,
          parts: prev.parts[file],
          locals: syms.get(was.id)?.filter((item) => item.kind !== "symbol") ?? [],
          exports: was.exports,
        }
      if (stat && stat.size > MAX) return undefined
      const text = stat && (await fs.readFile(full, "utf-8").catch(() => undefined))
      if (text === undefined) {
        errors++
        return undefined
      }
      changed++
      const script = CodeLang.of(file) === "script"
      const { locals, parts } = script ? { locals: top(text), parts: asks(text) } : CodeLang.read(file, text)
      return {
        path: file,
        modified: stat!.mtimeMs,
        size: stat!.size,
        hash: Hash.fast(text),
        parts,
        locals,
        exports: script ? exported(text, locals) : locals.filter((item) => item.exported).map((item) => item.name),
      }
    })
  ).filter((item) => item !== undefined)

  if (!force && prev.parts && changed === 0 && items.length === prev.files.length)
    return {
      files: prev.files.length,
      symbols: prev.symbols.length,
      imports: prev.files.reduce((sum, file) => sum + file.imports.length, 0),
      edges: prev.files.reduce((sum, file) => sum + file.imports.length + file.uses.length, 0),
      errors,
      changed,
    }

  // `a.ts` is known as `a`, unless `a.js` exists too.
  const names = Map.groupBy(items, (item) => bare(item.path))
  const ids = new Map(items.map((item) => [item.path, names.get(bare(item.path))!.length > 1 ? item.path : bare(item.path)]))
  const exps = new Map(items.map((item) => [ids.get(item.path)!, new Set(item.exports)]))
  const find = await resolver(root, new Set(ids.keys()))
  const symbols = new Map<string, CodeSymbol>()
  const mark = (fileId: string, name: string, kind: string, exported: boolean) => {
    const id = `${fileId}#${name}`
    if (!symbols.has(id)) symbols.set(id, { id, fileId, name, kind, exported })
    return id
  }
  for (const item of items) {
    const id = ids.get(item.path)!
    for (const local of item.locals) mark(id, local.name, local.kind, exps.get(id)!.has(local.name))
    if (exps.get(id)!.has("default")) mark(id, "default", "symbol", true)
  }

  const list = await Promise.all(
    items.map(async (item): Promise<CodeFile> => {
      const id = ids.get(item.path)!
      const imports = new Set<string>()
      const uses = new Set<string>()
      for (const part of item.parts) {
        for (const hit of await find(part, item.path)) {
          const to = ids.get(hit.to)
          if (!to || to === id) continue
          imports.add(to)
          for (const name of hit.names) if (name === "default" || exps.get(to)!.has(name)) uses.add(mark(to, name, "symbol", true))
        }
      }
      return {
        id,
        path: item.path,
        kind: "file",
        // tensor.h and tensor.cpp are two things with one name.
        title: id === item.path ? path.posix.basename(item.path) : title(item.path),
        hash: item.hash,
        imports: [...imports],
        uses: [...uses],
        exports: item.exports,
        symbols: item.locals.map((local) => local.name),
        modified: item.modified,
        size: item.size,
      }
    }),
  )

  const data: CodeIndex = {
    version: 2,
    files: list.toSorted((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path)),
    symbols: [...symbols.values()].toSorted((a, b) => a.fileId.localeCompare(b.fileId) || a.name.localeCompare(b.name)),
    parts: Object.fromEntries(items.map((item) => [item.path, item.parts])),
  }
  await fs.mkdir(at, { recursive: true })
  // Generated, so it stays out of the project's changes.
  await fs.writeFile(path.join(at, ".gitignore"), "*\n")
  // A reader never sees a half-written index.
  const file = path.join(at, "index.json")
  const temp = `${file}.${process.pid}.tmp`
  await fs.writeFile(temp, JSON.stringify(data))
  await fs.rename(temp, file)

  const imports = list.reduce((sum, item) => sum + item.imports.length, 0)
  return { files: list.length, symbols: symbols.size, imports, edges: imports + list.reduce((sum, item) => sum + item.uses.length, 0), errors, changed }
}

/** One update per project at a time. */
function start(force: boolean) {
  const at = base()
  const run = runs.get(at)
  if (run) return run
  const next = update(root(), at, force).finally(() => runs.delete(at))
  runs.set(at, next)
  return next
}

function score(file: CodeFile, key: string): number {
  const low = key.toLowerCase()
  let out = 0
  const hit = (text: string) => text.toLowerCase().includes(low)
  if (hit(file.id)) out += 5
  if (hit(file.path)) out += 5
  if (hit(file.title)) out += 3
  for (const item of file.symbols) if (item.toLowerCase().includes(low)) out += 6
  for (const item of file.imports) if (item.toLowerCase().includes(low)) out += 1
  for (const item of file.uses) if (item.toLowerCase().includes(low)) out += 1
  return out
}

function density(file: CodeFile): number {
  return file.imports.length * 3 + file.uses.length * 2 + file.symbols.length
}

export namespace Codegraph {
  export async function readIndex(): Promise<CodeIndex> {
    return load(base())
  }

  export function basePath(): string {
    return base()
  }

  export function graph(idx: CodeIndex): CodeGraph {
    const nodes: CodeNode[] = []
    const edges: CodeEdge[] = []

    for (const file of idx.files) {
      nodes.push({ id: file.id, path: file.path, kind: "file", title: file.title })
      for (const to of file.imports) edges.push({ from: file.id, to, type: "import" })
      for (const to of file.uses) edges.push({ from: file.id, to, type: "uses" })
    }

    const files = new Map(idx.files.map((file) => [file.id, file]))
    for (const sym of idx.symbols) {
      nodes.push({ id: sym.id, path: files.get(sym.fileId)?.path ?? sym.fileId, kind: "symbol", title: sym.name })
      edges.push({ from: sym.fileId, to: sym.id, type: "declares" })
    }

    return { nodes, edges }
  }

  export function query(keys: string[], files: CodeFile[]): CodeFile[] {
    if (keys.length === 0) return []
    return files
      .map((item) => ({ item, score: keys.reduce((n, key) => n + score(item, key), 0) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.item.modified - a.item.modified)
      .map((item) => item.item)
  }

  export function hotspots(files: CodeFile[], limit = 5): CodeFile[] {
    return [...files]
      .sort((a, b) => density(b) - density(a) || b.modified - a.modified)
      .slice(0, limit)
  }

  /** Reads every file again. */
  export async function rebuild(): Promise<CodeStats> {
    return start(true)
  }

  /** Reads what changed. A project without saved state is left alone, so nothing appears in it unasked. */
  export async function refresh(): Promise<CodeStats | undefined> {
    if (!(await fs.stat(CyxPaths.projectDir()).catch(() => undefined))) return undefined
    return start(false).catch((err) => {
      log.warn("could not refresh the code index", { error: err })
      return undefined
    })
  }

  export async function get(id: string): Promise<CodeFile | undefined> {
    const idx = await readIndex()
    return idx.files.find((item) => item.id === id || item.path === id || path.basename(item.path, path.extname(item.path)) === id)
  }

  export async function page(id: string): Promise<{ file: CodeFile; content: string } | undefined> {
    const file = await get(id)
    if (!file) return undefined
    const content = await fs.readFile(path.join(root(), file.path), "utf-8").catch(() => "")
    return { file, content }
  }
}

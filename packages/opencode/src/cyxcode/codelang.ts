/** Reads C, C++ and Python for the code index: what a file declares and which files it asks for. */
import path from "path"

export type Part = { source: string; names: string[]; def: boolean }
export type Local = { name: string; kind: string; exported: boolean }
type Read = { locals: Local[]; parts: Part[] }

const c = [".c", ".cc", ".cpp", ".cxx", ".cu", ".h", ".hh", ".hpp", ".hxx", ".cuh", ".inl", ".ipp"]
const head = new Set([".h", ".hh", ".hpp", ".hxx", ".cuh", ".inl", ".ipp"])
const py = [".py", ".pyi"]
const posix = path.posix

export namespace CodeLang {
  export const ext = [...c, ...py]

  export function of(file: string) {
    const end = path.extname(file).toLowerCase()
    if (c.includes(end)) return "c"
    if (py.includes(end)) return "python"
    return "script"
  }

  export function read(file: string, text: string): Read {
    return of(file) === "c" ? native(text, head.has(path.extname(file).toLowerCase())) : python(text)
  }

  /** Finds the project files a part of `file` leads to, each with the names taken from it. */
  export function resolver(known: Set<string>) {
    const names = Map.groupBy(known, (file) => posix.basename(file))
    const has = (...list: string[]) => list.map((file) => posix.normalize(file)).find((file) => known.has(file))
    const up = (file: string) => {
      const out = [posix.dirname(file)]
      while (out.at(-1) !== ".") out.push(posix.dirname(out.at(-1)!))
      return out
    }

    /** Include folders are set in the build, so a header is looked for around the file and then by the end of its path. */
    const include = (source: string, file: string) => {
      const spec = source.replace(/^<|>$/g, "")
      const angle = source.startsWith("<")
      // <string.h> is the system's, even when the project has a string.h.
      if (angle && !spec.includes("/")) return undefined
      const near = angle ? undefined : has(posix.join(posix.dirname(file), spec))
      if (near) return near
      const list = (names.get(posix.basename(spec)) ?? []).filter((item) => item === spec || item.endsWith(`/${spec}`))
      if (list.length < 2) return list[0]
      const at = file.split("/")
      const shared = (item: string) => {
        const bits = item.split("/")
        const i = bits.findIndex((bit, i) => bit !== at[i])
        return i < 0 ? bits.length : i
      }
      const best = Math.max(...list.map(shared))
      const top = list.filter((item) => shared(item) === best)
      return top.length === 1 ? top[0] : undefined
    }

    const module = (source: string, file: string) => {
      const dots = /^\.*/.exec(source)![0].length
      const spec = source.slice(dots).replaceAll(".", "/")
      const probe = (at: string) =>
        has(...(spec ? py.map((end) => posix.join(at, spec + end)) : []), ...py.map((end) => posix.join(at, spec, `__init__${end}`)))
      const dirs = up(file)
      if (dots) return dirs[dots - 1] === undefined ? undefined : probe(dirs[dots - 1]!)
      // A folder with an __init__.py is part of a package; imports start above it.
      for (const at of dirs.filter((at) => !has(posix.join(at, "__init__.py")))) {
        const hit = probe(at) ?? probe(posix.join(at, "src"))
        if (hit) return hit
      }
      return undefined
    }

    return (part: Part, file: string): Array<{ to: string; names: string[] }> => {
      if (of(file) === "c") {
        const to = include(part.source, file)
        return to ? [{ to, names: [] }] : []
      }
      // `from pkg import name` takes either a file of the package or something the package declares.
      const subs = part.names.map((name) => ({ name, to: module(part.source.replace(/([^.])$/, "$1.") + name, file) }))
      const rest = subs.filter((item) => !item.to).map((item) => item.name)
      const to = part.names.length && !rest.length ? undefined : module(part.source, file)
      return [...subs.flatMap((item) => (item.to ? [{ to: item.to, names: [] }] : [])), ...(to ? [{ to, names: rest }] : [])]
    }
  }
}

/** Leaves the code: comments and preprocessor lines go, strings become empty, and of `#if … #else …` only the first half stays. */
function plain(text: string) {
  const code = text.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\bR"([^()\\\s]{0,16})\([\s\S]*?\)\1"|"(?:\\[\s\S]|[^"\\\n])*"|(?<![0-9a-fA-F])'(?:\\[^\n']{1,9}|\\'|[^'\\\n]{1,4})'/g,
    (hit) => (hit[0] === "/" ? " " : '""'),
  )
  const skip: boolean[] = []
  let more = false
  return code
    .split("\n")
    .filter((line) => {
      const was = more
      const word = was ? undefined : /^\s*#\s*(\w*)/.exec(line)?.[1]
      more = (was || word !== undefined) && /\\\s*$/.test(line)
      if (word?.startsWith("if")) skip.push(false)
      if (word === "else" || word?.startsWith("elif")) skip[skip.length - 1] = true
      if (word === "endif") skip.pop()
      return !was && word === undefined && !skip.includes(true)
    })
    .join("\n")
}

/** A declaration without `template <…>`, attributes and lines that hold only a macro in front. */
function trim(text: string): string {
  const out = text.replace(/\[\[[^\]]*\]\]/g, " ").replace(/^(?:\s*[A-Z][A-Z0-9_]+(?:\([^)\n]*\))?[ \t]*\r?\n(?!\s*\w+\s*\())+/, "").trimStart()
  const open = /^template\s*</.exec(out)
  if (!open) return out.trim()
  let depth = 1
  let i = open[0].length
  for (; i < out.length && depth; i++) depth += out[i] === "<" ? 1 : out[i] === ">" ? -1 : 0
  return trim(out.slice(i))
}

// An export macro such as CYXWIZ_API can stand between the keyword and the name.
const kind = /^(?:typedef\s+)?(enum(?:\s+(?:class|struct))?|class|struct|union)\s+(?:(?:[A-Z][A-Z0-9_]*(?:\s*\([^)]*\))?|alignas\s*\([^)]*\)|__\w+(?:\s*\([^)]*\))?)\s+)*([A-Za-z_][\w:]*)\s*(<[^(]*>)?\s*(?:final\s*)?(?::(?!:)|$)/
const call = /^([^(=]*?)((?:[A-Za-z_]\w*(?:<[^()]*>)?::)*[A-Za-z_]\w*)\s*\(/
const flow = new Set(["if", "for", "while", "switch", "return", "catch", "else", "do", "sizeof", "decltype", "static_assert", "defined", "operator"])

function native(text: string, header: boolean): Read {
  const locals = new Map<string, Local>()
  const put = (name: string, kind: string, exported: boolean) => {
    if (!locals.has(name)) locals.set(name, { name, kind, exported })
  }
  const code = plain(text)
  // What is open right now: namespaces are looked into, everything else is skipped to its end.
  const spaces: boolean[] = []
  let depth = 0
  let round = 0
  let from = 0
  let named = false

  const func = (text: string, body: boolean) => {
    const hit = call.exec(text)
    if (!hit || flow.has(hit[2]!) || /\boperator\b|\btypedef\b|^\s*(?:using|friend)\b/.test(hit[1]!) || /~\s*$/.test(hit[1]!)) return
    const bare = !hit[1]!.trim()
    // TEST(Suite, name) { … } and REGISTER(x); are macros, not functions. Only a constructor has no type in front.
    if (bare && (!body || !hit[2]!.includes("::"))) return
    put(hit[2]!.replace(/<[^()]*>/g, ""), "function", !/\bstatic\b/.test(hit[1]!) && !spaces.includes(true))
  }

  for (const hit of code.matchAll(/[{}();]/g)) {
    const mark = hit[0]
    if (depth) {
      if (mark === "{") depth++
      if (mark === "}" && !--depth && !round) from = hit.index + 1
      continue
    }
    if (mark === "(") round++
    if (mark === ")") round = Math.max(0, round - 1)
    if (mark === "{" && round) depth++
    if (mark === "(" || mark === ")" || round) continue

    const raw = code.slice(from, hit.index)
    from = hit.index + 1
    if (mark === "}") {
      spaces.pop()
      continue
    }
    const line = trim(raw)
    if (mark === "{") {
      if (/^(?:inline\s+)?namespace\b|^extern\s*""\s*$/.test(line)) {
        spaces.push(/namespace\s*$/.test(line))
        continue
      }
      depth = 1
      named = /^typedef\b/.test(line)
      const type = kind.exec(line)
      if (type) put(type[2]!, type[1]!.startsWith("enum") ? "enum" : "class", !spaces.includes(true))
      // `, b{y}` continues the list of a constructor.
      if (!type && !line.startsWith(",")) func(line, true)
      continue
    }
    const alias = /^using\s+([A-Za-z_]\w*)\s*=/.exec(line) ?? /^typedef\b.*?\b([A-Za-z_]\w*)$/s.exec(line) ?? (named ? /^([A-Za-z_]\w*)/.exec(line) : null)
    named = false
    if (alias) put(alias[1]!, "type", !spaces.includes(true))
    if (!alias && header) func(line, false)
  }

  const parts = [...text.matchAll(/^[ \t]*#[ \t]*include[ \t]*(?:"([^"\n]+)"|(<[^>\n]+>))/gm)].map((hit) => ({
    source: (hit[1] ?? hit[2]!).replaceAll("\\", "/"),
    names: [],
    def: false,
  }))
  return { locals: [...locals.values()], parts }
}

function python(text: string): Read {
  const code = text.replace(/("""|''')[\s\S]*?\1|(["'])(?:\\[\s\S]|(?!\2)[^\\\n])*\2|#[^\n]*/g, (hit) => (hit[0] === "#" ? "" : '""'))
  const locals = new Map<string, Local>()
  const put = (name: string, kind: string) => locals.set(name, { name, kind, exported: !name.startsWith("_") })
  for (const hit of code.matchAll(/^([A-Z][A-Z0-9_]+)\s*(?::[^=\n]+)?=(?!=)/gm)) put(hit[1]!, "const")
  for (const hit of code.matchAll(/^(?:async[ \t]+)?(def|class)[ \t]+(\w+)/gm)) put(hit[2]!, hit[1] === "def" ? "function" : "class")

  const parts: Part[] = []
  for (const hit of code.matchAll(/^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]*(?:\(([^)]*)\)|([^\n;]+(?:\\\r?\n[^\n;]+)*))/gm))
    parts.push({
      source: hit[1]!,
      names: (hit[2] ?? hit[3]!)
        .replace(/\\\r?\n/g, " ")
        .split(",")
        .map((bit) => bit.trim().split(/\s+as\s+/)[0]!)
        .filter((name) => /^\w+$/.test(name)),
      def: false,
    })
  for (const hit of code.matchAll(/^[ \t]*import[ \t]+([^\n;]+)/gm))
    for (const bit of hit[1]!.split(",")) {
      const source = bit.trim().split(/\s+as\s+/)[0]!
      if (/^[\w.]+$/.test(source)) parts.push({ source, names: [], def: false })
    }
  return { locals: [...locals.values()], parts }
}

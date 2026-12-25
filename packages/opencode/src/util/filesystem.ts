import { AsyncLocalStorage } from "async_hooks"
import { chmod, mkdir, readFile, writeFile } from "fs/promises"
import { createWriteStream, existsSync, statSync } from "fs"
import { lookup } from "mime-types"
import { realpathSync } from "fs"
import { dirname, isAbsolute, join, relative, resolve as pathResolve, sep } from "path"
import { Readable } from "stream"
import { pipeline } from "stream/promises"
import { Glob } from "./glob"

const own = new AsyncLocalStorage<true>()

async function note(input: { kind: "file.read" | "file.write"; path: string; bytes?: number }) {
  if (own.getStore()) return
  const { CyxWatch } = await import("@/cyxcode/watch")
  return CyxWatch.note(input)
}

async function enforce(input: { permission: string; patterns: string[]; metadata?: Record<string, unknown> }) {
  const { CyxWatch } = await import("@/cyxcode/watch")
  return CyxWatch.enforce(input)
}

export namespace Filesystem {
  /** For files CyxCode keeps for itself, such as its caches: CyxWatch records what the agent touches, not these. */
  export function internal<T>(fn: () => Promise<T>) {
    return own.run(true, fn)
  }

  // Fast sync version for metadata checks
  export async function exists(p: string): Promise<boolean> {
    return existsSync(p)
  }

  export async function isDir(p: string): Promise<boolean> {
    try {
      return statSync(p).isDirectory()
    } catch {
      return false
    }
  }

  export function stat(p: string): ReturnType<typeof statSync> | undefined {
    return statSync(p, { throwIfNoEntry: false }) ?? undefined
  }

  export async function size(p: string): Promise<number> {
    const s = stat(p)?.size ?? 0
    return typeof s === "bigint" ? Number(s) : s
  }

  export async function readText(p: string): Promise<string> {
    await enforce({
      permission: "read",
      patterns: [p],
      metadata: {
        filepath: p,
      },
    })
    const text = await readFile(p, "utf-8")
    void note({ kind: "file.read", path: p, bytes: Buffer.byteLength(text) })
    return text
  }

  export async function readJson<T = any>(p: string): Promise<T> {
    await enforce({
      permission: "read",
      patterns: [p],
      metadata: {
        filepath: p,
      },
    })
    const text = await readFile(p, "utf-8")
    void note({ kind: "file.read", path: p, bytes: Buffer.byteLength(text) })
    return JSON.parse(text)
  }

  export async function readBytes(p: string): Promise<Buffer> {
    await enforce({
      permission: "read",
      patterns: [p],
      metadata: {
        filepath: p,
      },
    })
    const buf = await readFile(p)
    void note({ kind: "file.read", path: p, bytes: buf.byteLength })
    return buf
  }

  export async function readArrayBuffer(p: string): Promise<ArrayBuffer> {
    await enforce({
      permission: "read",
      patterns: [p],
      metadata: {
        filepath: p,
      },
    })
    const buf = await readFile(p)
    void note({ kind: "file.read", path: p, bytes: buf.byteLength })
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  }

  function isEnoent(e: unknown): e is { code: "ENOENT" } {
    return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "ENOENT"
  }

  export async function write(p: string, content: string | Buffer | Uint8Array, mode?: number): Promise<void> {
    await enforce({
      permission: "write",
      patterns: [p],
      metadata: {
        filepath: p,
      },
    })
    try {
      if (mode) {
        await writeFile(p, content, { mode })
      } else {
        await writeFile(p, content)
      }
      void note({ kind: "file.write", path: p, bytes: typeof content === "string" ? Buffer.byteLength(content) : content.byteLength })
    } catch (e) {
      if (isEnoent(e)) {
        await mkdir(dirname(p), { recursive: true })
        if (mode) {
          await writeFile(p, content, { mode })
        } else {
          await writeFile(p, content)
        }
        void note({ kind: "file.write", path: p, bytes: typeof content === "string" ? Buffer.byteLength(content) : content.byteLength })
        return
      }
      throw e
    }
  }

  export async function writeJson(p: string, data: unknown, mode?: number): Promise<void> {
    return write(p, JSON.stringify(data, null, 2), mode)
  }

  export async function writeStream(
    p: string,
    stream: ReadableStream<Uint8Array> | Readable,
    mode?: number,
  ): Promise<void> {
    const dir = dirname(p)
    if (!existsSync(dir)) {
      await mkdir(dir, { recursive: true })
    }

    const nodeStream = stream instanceof ReadableStream ? Readable.fromWeb(stream as any) : stream
    const writeStream = createWriteStream(p)
    await pipeline(nodeStream, writeStream)

    if (mode) {
      await chmod(p, mode)
    }

    const s = stat(p)
    void note({ kind: "file.write", path: p, bytes: s?.size ? Number(s.size) : undefined })
  }

  export function mimeType(p: string): string {
    return lookup(p) || "application/octet-stream"
  }

  /**
   * On Windows, normalize a path to its canonical casing using the filesystem.
   * This is needed because Windows paths are case-insensitive but LSP servers
   * may return paths with different casing than what we send them.
   */
  export function normalizePath(p: string): string {
    if (process.platform !== "win32") return p
    try {
      return realpathSync.native(p)
    } catch {
      return p
    }
  }

  // We cannot rely on path.resolve() here because git.exe may come from Git Bash, Cygwin, or MSYS2, so we need to translate these paths at the boundary.
  // Also resolves symlinks so that callers using the result as a cache key
  // always get the same canonical path for a given physical directory.
  export function resolve(p: string): string {
    const resolved = pathResolve(windowsPath(p))
    try {
      return normalizePath(realpathSync(resolved))
    } catch (e) {
      if (isEnoent(e)) return normalizePath(resolved)
      throw e
    }
  }

  export function windowsPath(p: string): string {
    if (process.platform !== "win32") return p
    return (
      p
        .replace(/^\/([a-zA-Z]):(?:[\\/]|$)/, (_, drive) => `${drive.toUpperCase()}:/`)
        // Git Bash for Windows paths are typically /<drive>/...
        .replace(/^\/([a-zA-Z])(?:\/|$)/, (_, drive) => `${drive.toUpperCase()}:/`)
        // Cygwin git paths are typically /cygdrive/<drive>/...
        .replace(/^\/cygdrive\/([a-zA-Z])(?:\/|$)/, (_, drive) => `${drive.toUpperCase()}:/`)
        // WSL paths are typically /mnt/<drive>/...
        .replace(/^\/mnt\/([a-zA-Z])(?:\/|$)/, (_, drive) => `${drive.toUpperCase()}:/`)
    )
  }
  export function overlaps(a: string, b: string) {
    return contains(a, b) || contains(b, a)
  }

  export function contains(parent: string, child: string) {
    const result = relative(parent, child)
    // Between Windows drives `relative` returns an absolute path, which is never inside the parent.
    return !isAbsolute(result) && result !== ".." && !result.startsWith(`..${sep}`)
  }

  export async function findUp(target: string, start: string, stop?: string) {
    let current = start
    const result = []
    while (true) {
      const search = join(current, target)
      if (await exists(search)) result.push(search)
      if (stop === current) break
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
    return result
  }

  export async function* up(options: { targets: string[]; start: string; stop?: string }) {
    const { targets, start, stop } = options
    let current = start
    while (true) {
      for (const target of targets) {
        const search = join(current, target)
        if (await exists(search)) yield search
      }
      if (stop === current) break
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }

  export async function globUp(pattern: string, start: string, stop?: string) {
    let current = start
    const result = []
    while (true) {
      try {
        const matches = await Glob.scan(pattern, {
          cwd: current,
          absolute: true,
          include: "file",
          dot: true,
        })
        result.push(...matches)
      } catch {
        // Skip invalid glob patterns
      }
      if (stop === current) break
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
    return result
  }
}

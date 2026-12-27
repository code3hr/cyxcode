import whichPkg from "which"
import fs from "fs"
import path from "path"
import { Global } from "../global"

const seen = new Map<string, { time: number; names?: string[] }>()

/** The file names in a folder, kept for a second. Nothing if the folder cannot be read. */
function names(dir: string) {
  const old = seen.get(dir)
  if (old && Date.now() - old.time < 1000) return old.names
  const list = (() => {
    try {
      return fs.readdirSync(dir).map((name) => name.toLowerCase())
    } catch (err) {
      return err instanceof Error && "code" in err && err.code === "ENOENT" ? [] : undefined
    }
  })()
  seen.set(dir, { time: Date.now(), names: list })
  return list
}

/**
 * Windows tries every file ending in every folder of PATH, which took seconds for a list of programs.
 * Reading each folder once tells which ones can hold the program at all.
 */
function likely(cmd: string, full: string) {
  if (process.platform !== "win32" || /[\\/]/.test(cmd)) return full
  const name = cmd.toLowerCase()
  return full
    .split(path.delimiter)
    .filter((dir) => {
      // CyxCode installs programs here and looks for them right after.
      if (dir === Global.Path.bin) return true
      const list = names(dir.replace(/^"(.*)"$/, "$1") || ".")
      return !list || list.some((item) => item.startsWith(name))
    })
    .join(path.delimiter)
}

export function which(cmd: string, env?: NodeJS.ProcessEnv) {
  const base = env?.PATH ?? env?.Path ?? process.env.PATH ?? process.env.Path ?? ""
  const full = base ? base + path.delimiter + Global.Path.bin : Global.Path.bin
  const result = whichPkg.sync(cmd, {
    nothrow: true,
    path: likely(cmd, full),
    pathExt: env?.PATHEXT ?? env?.PathExt ?? process.env.PATHEXT ?? process.env.PathExt,
  })
  return typeof result === "string" ? result : null
}

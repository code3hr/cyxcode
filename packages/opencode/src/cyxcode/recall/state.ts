import path from "path"
import type { Database } from "bun:sqlite"
import { context } from "../../project/context"
import { State } from "../../project/state"
import type { ReindexStats } from "./types"

type Entry = {
  ref?: Database
  file?: string
  ready: boolean
  enabled: boolean
  closed: boolean
  subs: Array<() => void>
  run?: Promise<ReindexStats>
}

const entries = new Set<Entry>()

function release(entry: Entry) {
  entry.ref?.close()
  entry.ref = undefined
  entry.file = undefined
}

/** Recall state owned by the caller's project, or by the working directory outside a project. */
const get = State.create(
  () => context.get()?.directory ?? path.resolve(process.cwd()),
  () => {
    const entry: Entry = { ready: false, enabled: false, closed: false, subs: [] }
    entries.add(entry)
    return entry
  },
  async (entry) => {
    // Work still waiting on an embedding checks this flag instead of reopening the database.
    entry.closed = true
    entry.subs.splice(0).forEach((off) => off())
    release(entry)
    entries.delete(entry)
  },
)

export const RecallState = {
  get,
  release,
  /** Close every open handle. Live projects reopen their own database on next use. */
  close: () => entries.forEach(release),
  reset: () =>
    entries.forEach((entry) => {
      entry.subs.splice(0).forEach((off) => off())
      entry.ready = false
      entry.enabled = false
    }),
}

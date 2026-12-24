import { afterEach, beforeEach, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { Bus } from "../../../src/bus"
import { initCyxCode } from "../../../src/cyxcode"
import { CyxEvents } from "../../../src/cyxcode/audit"
import { Recall } from "../../../src/cyxcode/recall"
import { db, selectVectors, upsertVector } from "../../../src/cyxcode/recall/db"
import { RecallState } from "../../../src/cyxcode/recall/state"
import { Instance } from "../../../src/project/instance"
import { tmpdir } from "../../fixture/fixture"

const g = globalThis as typeof globalThis & {
  __cyxcode_recall_embedder_stub?: (texts: string[]) => Float32Array[] | Promise<Float32Array[]>
  __cyxcode_recall_embedder: { disabled: boolean }
}
const unit = () => Float32Array.from({ length: 384 }, (_, index) => (index === 0 ? 1 : 0))
const prior = g.__cyxcode_recall_embedder_stub

beforeEach(() => {
  // An earlier test file may have failed to load the real model, which turns recall off.
  g.__cyxcode_recall_embedder.disabled = false
  g.__cyxcode_recall_embedder_stub = (texts) => texts.map(unit)
})

afterEach(async () => {
  await Instance.disposeAll()
  g.__cyxcode_recall_embedder_stub = prior
})

const seed = (id: string) =>
  upsertVector({ source: "memory", sourceId: id, text: `${id} private note`, embedding: unit() })

const until = async (check: () => boolean) => {
  const end = Date.now() + 5_000
  while (!check() && Date.now() < end) await Bun.sleep(20)
  expect(check()).toBe(true)
}

test("recall does not return another project's memory", async () => {
  await using first = await tmpdir({ git: true })
  await using second = await tmpdir({ git: true })
  await Instance.provide({
    directory: first.path,
    fn: async () => {
      await Recall.initRecall()
      seed("first")
    },
  })
  await Instance.provide({
    directory: second.path,
    fn: async () => {
      await Recall.initRecall()
      expect(await Recall.similar("note")).toEqual([])
      seed("second")
      expect((await Recall.similar("note")).map((hit) => hit.sourceId)).toEqual(["second"])
    },
  })
  await Instance.provide({
    directory: first.path,
    fn: async () => {
      expect((await Recall.similar("note")).map((hit) => hit.sourceId)).toEqual(["first"])
      expect(db().filename).toBe(path.join(first.path, ".opencode", "recall.db"))
    },
  })
})

test("every project indexes its own live events", async () => {
  await using first = await tmpdir({ git: true })
  await using second = await tmpdir({ git: true })
  for (const [dir, id] of [
    [first.path, "first"],
    [second.path, "second"],
  ]) {
    await Instance.provide({
      directory: dir,
      fn: async () => {
        await Recall.initRecall()
        await Recall.initRecall()
        seed(id)
        await Bus.publish(CyxEvents.MemoryLoaded, { memoryId: id, tags: [], chars: 1 })
        expect(selectVectors().map((row) => [row.sourceId, row.accessCount])).toEqual([[id, 1]])
      },
    })
  }
})

test("startup before a project opens does not stop that project's services", async () => {
  await using dir = await tmpdir({ git: true })
  initCyxCode()
  await Instance.provide({
    directory: dir.path,
    fn: async () => {
      initCyxCode()
      await until(() => RecallState.get().subs.length > 0)
      seed("note")
      await Bus.publish(CyxEvents.MemoryLoaded, { memoryId: "note", tags: [], chars: 1 })
      expect(selectVectors()[0]?.accessCount).toBe(1)
    },
  })
})

test("closing a project stops its pending indexing and leaves others open", async () => {
  await using first = await tmpdir({ git: true })
  await using second = await tmpdir({ git: true })
  const gate = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  await Instance.provide({
    directory: second.path,
    fn: async () => {
      await Recall.initRecall()
      seed("second")
    },
  })
  await Instance.provide({
    directory: first.path,
    fn: async () => {
      await Recall.initRecall()
      const handle = db()
      await Bun.write(path.join(first.path, ".opencode", "wiki", "page.md"), "# Page\n\nLate page.\n")
      g.__cyxcode_recall_embedder_stub = async (texts) => {
        asked.resolve()
        await gate.promise
        return texts.map(unit)
      }
      const run = Recall.reindex()
      await asked.promise
      await Instance.dispose()
      gate.resolve()
      expect((await run).wikiIndexed).toBe(0)
      expect(() => handle.prepare("SELECT 1").get()).toThrow()
      expect(selectVectors()).toEqual([])
      await Instance.dispose()
    },
  })
  await Instance.provide({
    directory: second.path,
    fn: () => expect(selectVectors().map((row) => row.sourceId)).toEqual(["second"]),
  })
})

test("opening a project without saved state leaves no files behind", async () => {
  await using dir = await tmpdir({ git: true })
  await Instance.provide({
    directory: dir.path,
    fn: async () => {
      initCyxCode()
      await until(() => RecallState.get().subs.length > 0)
      await Instance.dispose()
    },
  })
  expect(fs.existsSync(path.join(dir.path, ".opencode"))).toBe(false)
})

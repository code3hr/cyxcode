import { expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Instance } from "../../src/project/instance"
import { initialize } from "../../src/cyxcode/patterns"
import { LearnedPatterns } from "../../src/cyxcode/learned"
import { CyxPaths } from "../../src/cyxcode/paths"
import { Lock } from "../../src/util/lock"
import { tmpdir } from "../fixture/fixture"

test("separate processes do not overwrite each other's changes", async () => {
  await using tmp = await tmpdir()
  const file = path.join(tmp.path, "count.json")
  await Bun.write(file, "[]")
  const code = `
    import { Lock } from ${JSON.stringify(path.join(import.meta.dir, "../../src/util/lock.ts"))}
    for (let i = 0; i < 25; i++) {
      await using lock = await Lock.file(${JSON.stringify(file)})
      const data = await Bun.file(${JSON.stringify(file)}).json()
      data.push(process.pid)
      await Bun.write(${JSON.stringify(file)}, JSON.stringify(data))
    }`
  await Bun.write(path.join(tmp.path, "worker.ts"), code)
  const runs = Array.from({ length: 4 }, () =>
    Bun.spawn([process.execPath, "worker.ts"], { cwd: tmp.path, stderr: "pipe" }),
  )
  for (const run of runs) expect([await run.exited, await new Response(run.stderr).text()]).toEqual([0, ""])
  const data: number[] = await Bun.file(file).json()
  expect(data).toHaveLength(100)
  expect(new Set(data).size).toBe(4)
  expect((await fs.readdir(tmp.path)).filter((name) => name.includes(".lock"))).toEqual([])
}, 30_000)

test("a lock left behind by a crash does not block forever", async () => {
  await using tmp = await tmpdir()
  const file = path.join(tmp.path, "a.json")
  await Bun.write(`${file}.lock`, "gone")
  await fs.utimes(`${file}.lock`, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
  const start = performance.now()
  {
    await using lock = await Lock.file(file)
    expect(performance.now() - start).toBeLessThan(2000)
  }
  expect(await fs.readdir(tmp.path)).toEqual([])
})

test("an approved pattern works without a restart", async () => {
  await using tmp = await tmpdir({ git: true, init: (dir) => fs.mkdir(path.join(dir, ".cyxcode")) })
  await Instance.provide({
    directory: tmp.path,
    fn: async () => {
      CyxPaths.invalidateCache()
      const ask = async () => {
        const router = initialize()
        await router.ready
        return router.diagnose("Error: gadget 'express' is absent", "cmd")?.id
      }
      expect(await ask()).toBeUndefined()
      await LearnedPatterns.addPending({
        errorOutput: "Error: gadget 'express' is absent",
        aiFixText: "Run `tool add express` to fix it.",
        failedCommand: "cmd",
        exitCode: 1,
      })
      const [item] = await LearnedPatterns.listPending()
      expect(await ask()).toBeUndefined()
      await LearnedPatterns.approve(item.id)
      expect(await ask()).toBe(item.id)
      await LearnedPatterns.update((data) => {
        data.approved = []
      })
      expect(await ask()).toBeUndefined()
      await Instance.dispose()
    },
  })
  CyxPaths.invalidateCache()
})

import { afterEach, expect, test } from "bun:test"
import path from "node:path"
import { Dream } from "../../src/cyxcode/dream"
import { Commits, StateVersioning } from "../../src/cyxcode/versioning"
import { Corrections } from "../../src/cyxcode/versioning/corrections"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import type { MessageV2 } from "../../src/session/message-v2"
import { MessageID, PartID } from "../../src/session/schema"
import { tmpdir } from "../fixture/fixture"

afterEach(() => Instance.disposeAll())

async function ask(goal: string) {
  const session = await Session.create({})
  const id = MessageID.ascending()
  await Session.updateMessage({
    id,
    sessionID: session.id,
    role: "user",
    time: { created: Date.now() },
    agent: "test",
    model: { providerID: "test", modelID: "test" },
  } as MessageV2.Info)
  await Session.updatePart({ id: PartID.ascending(), sessionID: session.id, messageID: id, type: "text", text: goal })
  return session.id
}

test("activity in one project does not cancel another project's state commit", async () => {
  await using first = await tmpdir({ git: true })
  await using second = await tmpdir({ git: true })
  for (const [dir, goal] of [
    [first.path, "first goal"],
    [second.path, "second goal"],
  ]) {
    await Instance.provide({ directory: dir, fn: async () => StateVersioning.activity(await ask(goal)) })
  }
  // Closing a project commits activity that is still waiting on its timer.
  await Instance.disposeAll()
  for (const [dir, goal] of [
    [first.path, "first goal"],
    [second.path, "second goal"],
  ]) {
    await Instance.provide({
      directory: dir,
      fn: async () => expect((await Commits.latest())?.state.goal).toBe(goal),
    })
  }
})

test("corrections are promoted into their own project's instructions", async () => {
  await using first = await tmpdir({ git: true })
  await using second = await tmpdir({ git: true })
  const cwd = process.cwd()
  for (const dir of [first.path, second.path]) await Bun.write(path.join(dir, "AGENTS.md"), "# Rules\n")
  process.chdir(first.path)
  try {
    await Instance.provide({
      directory: second.path,
      fn: async () => {
        for (let count = 0; count < 3; count++) await Corrections.add("always use the second project rule")
        await Dream.run()
      },
    })
  } finally {
    process.chdir(cwd)
  }
  expect(await Bun.file(path.join(first.path, "AGENTS.md")).text()).toBe("# Rules\n")
  expect(await Bun.file(path.join(second.path, "AGENTS.md")).text()).toContain("always use the second project rule")
})

import { afterEach, describe, expect, test } from "bun:test"
import path from "path"
import { Command } from "../../src/command"
import { CyxCommands } from "../../src/cyxcode/commands-builtin"
import { Instance } from "../../src/project/instance"
import { tmpdir } from "../fixture/fixture"

const load = async (files: Record<string, string>) => {
  await using tmp = await tmpdir({
    git: true,
    init: async (dir) => {
      for (const [name, text] of Object.entries(files)) await Bun.write(path.join(dir, name), text)
    },
  })
  return await Instance.provide({
    directory: tmp.path,
    fn: async () => Object.fromEntries((await Command.list()).map((item) => [item.name, item])),
  })
}

// What `cyxcode init` copied into projects until v3.4.0.
const old = [
  "---",
  "description: Quick error diagnosis using a lightweight model",
  "model: anthropic/claude-3-5-haiku-latest",
  "subtask: true",
  "---",
  "",
  "Look at the most recent bash tool output that failed.",
  "State the problem and fix in 2-3 lines max.",
  "Show the corrected command if applicable.",
  "",
].join("\n")

afterEach(() => Instance.disposeAll())

describe("built-in commands", () => {
  test("work with whichever model the user has", async () => {
    const commands = await load({})
    expect(CyxCommands.map((item) => commands[item.name]).filter((item) => !item || item.model)).toEqual([])
  })

  test("replace unchanged copies of older versions", async () => {
    const fresh = (await load({})).diagnose
    expect(await load({ ".cyxcode/command/diagnose.md": old })).toMatchObject({ diagnose: { source: "cyxcode", description: fresh.description } })
    expect((await load({ ".cyxcode/command/diagnose.md": old.replaceAll("\n", "\r\n") })).diagnose.model).toBeUndefined()
  })

  test("give way to what the user changed", async () => {
    const text = await load({ ".cyxcode/command/diagnose.md": old.replace("2-3 lines", "1 line") })
    expect(text.diagnose).toMatchObject({ source: "command", model: "anthropic/claude-3-5-haiku-latest" })
    const model = await load({ ".cyxcode/command/diagnose.md": old.replace("anthropic/claude-3-5-haiku-latest", "lmstudio/mine") })
    expect(model.diagnose).toMatchObject({ source: "command", model: "lmstudio/mine" })
  })

  test("the project's .cyxcode folder wins over an older .opencode folder", async () => {
    const both = await load({ ".opencode/command/greet.md": "old", ".cyxcode/command/greet.md": "new" })
    expect(await both.greet.template).toBe("new")
  })

  test("do not depend on the CyxCode repository", () => {
    const names = CyxCommands.filter((item) => /code3hr|anomalyco|packages\/opencode|model: /.test(item.template))
    expect(names.map((item) => item.name)).toEqual([])
  })
})

import { $ } from "bun"
import { expect, test } from "bun:test"
import path from "path"
import { ignore } from "../../src/cyxcode/ignore"
import { tmpdir } from "../fixture/fixture"

test("generated files stay out of git, learned patterns do not", async () => {
  await using tmp = await tmpdir({ git: true })
  const dir = path.join(tmp.path, ".opencode")
  for (const name of ["recall.db", "recall.db-wal", "cyxcode-stats.json", "cyxcode-stats.json.lock", "wiki/index.json"])
    await Bun.write(path.join(dir, name), "x")
  await Bun.write(path.join(dir, "cyxcode-learned.json"), "x")
  ignore(dir)
  const out = await $`git status --porcelain --untracked-files=all`.cwd(tmp.path).text()
  expect(out.trim()).toBe("?? .opencode/cyxcode-learned.json")
})

test("updates the earlier generated file and leaves the user's file alone", async () => {
  await using tmp = await tmpdir()
  const file = path.join(tmp.path, ".gitignore")
  await Bun.write(file, ["node_modules", "package.json", "bun.lock", ".gitignore"].join("\n"))
  ignore(tmp.path)
  expect(await Bun.file(file).text()).toContain("recall.db*")
  await Bun.write(file, "mine\n")
  ignore(tmp.path)
  expect(await Bun.file(file).text()).toBe("mine\n")
})

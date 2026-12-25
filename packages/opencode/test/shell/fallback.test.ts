import { expect, test } from "bun:test"
import path from "path"
import { which } from "../../src/util/which"

const root = path.join(which("git") ?? "", "..", "..").replace(/[\\/]mingw64$/, "")

test.skipIf(process.platform !== "win32").each(["cmd", "mingw64/bin"])("git in %s leads to Git Bash", async (dir) => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !["path", "shell", "cyxcode_git_bash_path"].includes(key.toLowerCase())),
  )
  const code = `import { Shell } from "./src/shell/shell"; console.log(Shell.acceptable())`
  const proc = Bun.spawn([process.execPath, "-e", code], {
    cwd: path.join(import.meta.dir, "../.."),
    env: { ...env, PATH: path.join(root, dir) },
    stdout: "pipe",
  })
  expect((await new Response(proc.stdout).text()).trim()).toBe(path.join(root, "bin", "bash.exe"))
})

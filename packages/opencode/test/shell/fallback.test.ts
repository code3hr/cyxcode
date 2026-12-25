import { expect, test } from "bun:test"
import path from "path"
import { tmpdir } from "../fixture/fixture"

// Where git.exe is depends on the version of Git for Windows and on what started CyxCode.
test.skipIf(process.platform !== "win32").each(["cmd", "mingw64/bin", "ucrt64/bin"])(
  "git in %s leads to Git Bash",
  async (dir) => {
    await using tmp = await tmpdir()
    await Bun.write(path.join(tmp.path, dir, "git.exe"), "x")
    await Bun.write(path.join(tmp.path, "bin/bash.exe"), "x")
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !["path", "shell", "cyxcode_git_bash_path"].includes(key.toLowerCase())),
    )
    const code = `import { Shell } from "./src/shell/shell"; console.log(Shell.acceptable())`
    const proc = Bun.spawn([process.execPath, "-e", code], {
      cwd: path.join(import.meta.dir, "../.."),
      env: { ...env, PATH: path.join(tmp.path, dir) },
      stdout: "pipe",
    })
    expect((await new Response(proc.stdout).text()).trim()).toBe(path.join(tmp.path, "bin", "bash.exe"))
  },
)
